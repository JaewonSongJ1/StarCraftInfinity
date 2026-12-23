// StarCraft Infinity — Section 5: Client Authentication & Cloud Profile Manager
// Supports real Supabase Google OAuth (redirect flow with #access_token capture)
// AND local multi-user test login when Supabase env vars are not configured.
//
// Token refresh (T112): a Supabase sign-in hands back an access token (valid about an hour), a
// refresh token and the expiry. A little before the expiry, or when the server turns the access token
// down, the refresh token is traded at Supabase Auth (POST {supabaseUrl}/auth/v1/token?grant_type=
// refresh_token, with the publishable key the server's /api/auth/config gives) for a new pair, so the
// player stays signed in as the same account. Only when Supabase refuses the refresh token does the
// page become a guest and say the sign-in has expired. Tabs take turns (a lock), and a tab that finds
// a newer token from another tab uses it instead of refreshing again: Supabase rotates refresh tokens
// and treats an old one used twice as a stolen session. No token value is ever logged.
//
// Sign-out (T115): this browser forgets the session at once (other tabs follow through the storage
// event), then Supabase is told to end it (POST /auth/v1/logout?scope=local), so a refresh token that
// was copied somewhere stops working too. That call waits a few seconds at most; if it fails, the
// sign-out on this browser stands anyway.
//
// Server unavailable (T114): when /api/auth/me cannot answer (network, 5xx such as 503
// auth_unavailable), the page keeps what it knew and asks again in 30 seconds. A token whose owner is
// not known yet is marked authPending, so nothing that belongs to the account (the saved AI key) is
// treated as a guest's and dropped.

(function () {
  const TOKEN_KEY = "sc_infinity_auth_token_v1";
  const REFRESH_KEY = "sc_infinity_auth_refresh_v1";
  const EXPIRES_KEY = "sc_infinity_auth_expires_v1"; // seconds since 1970, as Supabase gives expires_at
  const LEASE_KEY = "sc_infinity_auth_refresh_lease_v1"; // only where navigator.locks is missing
  const REFRESH_AHEAD_S = 120; // refresh this long before the access token runs out
  const RETRY_AFTER_NETWORK_MS = 30000;
  const LOGOUT_WAIT_MS = 3000; // sign-out waits at most this long for the servers to hear about it
  const listeners = new Set();
  const expiredListeners = new Set();
  // The publishable (anon) key, from /api/auth/config. Never a secret key.
  let supabaseAnonKey = "";
  let refreshTimer = null;
  let refreshInFlight = null;
  let meRetryTimer = null;
  const tabId = Math.random().toString(36).slice(2) + Date.now().toString(36);

  const state = {
    initialized: false,
    onlineMode: false,
    // Where onlineMode came from: "config" (server answered /api/auth/config), "hostname"
    // (config failed, guessed from the address) or "" (not known yet).
    modeSource: "",
    supabaseEnabled: false,
    supabaseUrl: "",
    devAuthEnabled: true,
    storageProvider: "local_file",
    authenticated: false,
    // A token is held but the server could not say yet whose it is (T114): not a guest.
    authPending: false,
    user: null,
    token: ""
  };

  function notify() {
    const snap = getState();
    listeners.forEach(fn => {
      try { fn(snap); } catch {}
    });
  }

  function loadToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
  }

  function nowS() { return Math.floor(Date.now() / 1000); }

  function readLocal(key) {
    try { return localStorage.getItem(key) || ""; } catch { return ""; }
  }

  // The "exp" claim of a JWT access token (seconds), or 0. Only the expiry is read.
  function jwtExp(tok) {
    try {
      const part = String(tok || "").split(".")[1];
      if (!part) return 0;
      const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
      const json = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
      return Number(json && json.exp) || 0;
    } catch {
      return 0;
    }
  }

  // Keeps the access token, its refresh token and expiry together. The access token is written last,
  // so another tab that hears about it (storage event) reads a matching refresh token.
  // The "sub" claim (the Supabase account id) of a JWT access token, or "". Read without checking the
  // signature: only ever used to decide that two tokens need NOT wait for the server to say whose they
  // are (T117), never to treat anyone as signed in. The server checks every token it is sent.
  function jwtSub(tok) {
    try {
      const part = String(tok || "").split(".")[1];
      if (!part) return "";
      const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
      const json = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
      return json && typeof json.sub === "string" ? json.sub : "";
    } catch {
      return "";
    }
  }

  // Both tokens name the same Supabase account (a refresh in another tab). Test tokens have no sub.
  function sameAccountToken(a, b) {
    const sa = jwtSub(a);
    return !!sa && sa === jwtSub(b);
  }

  function saveSession(access, refresh, expiresAt) {
    try {
      if (!access) {
        localStorage.removeItem(REFRESH_KEY);
        localStorage.removeItem(EXPIRES_KEY);
        localStorage.removeItem(TOKEN_KEY);
        return;
      }
      if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
      else localStorage.removeItem(REFRESH_KEY);
      if (expiresAt) localStorage.setItem(EXPIRES_KEY, String(Math.floor(expiresAt)));
      else localStorage.removeItem(EXPIRES_KEY);
      localStorage.setItem(TOKEN_KEY, access);
    } catch {}
  }

  function saveToken(tok) {
    saveSession(tok, "", 0);
  }

  function hasRefreshToken() {
    return !!readLocal(REFRESH_KEY);
  }

  // When the access token in use runs out (seconds), or 0 when not known.
  function currentExpiry() {
    if (!state.token) return 0;
    if (readLocal(TOKEN_KEY) === state.token) {
      const stored = Number(readLocal(EXPIRES_KEY)) || 0;
      if (stored) return stored;
    }
    return jwtExp(state.token);
  }

  function expiryFromReply(data, access) {
    const at = Number(data && data.expires_at);
    if (at > 0) return at;
    const inS = Number(data && data.expires_in);
    if (inS > 0) return nowS() + inS;
    return jwtExp(access);
  }

  function captureOAuthHashToken() {
    try {
      const hash = window.location.hash || "";
      if (!hash.includes("access_token=")) return "";
      const params = new URLSearchParams(hash.replace(/^#/, ""));
      const tok = params.get("access_token") || "";
      if (tok) {
        saveSession(tok, params.get("refresh_token") || "", expiryFromReply({
          expires_at: params.get("expires_at"),
          expires_in: params.get("expires_in")
        }, tok));
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }
      return tok;
    } catch {
      return "";
    }
  }

  // Random per-browser guest id. Online, the server keeps each guest's campaign separate by it
  // (local mode ignores it and keeps the single "local" save).
  const GUEST_ID_KEY = "sci_guest_id";
  function getGuestId() {
    try {
      let id = localStorage.getItem(GUEST_ID_KEY) || "";
      if (!/^[a-f0-9]{32}$/.test(id)) {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
        localStorage.setItem(GUEST_ID_KEY, id);
      }
      return id;
    } catch {
      return "";
    }
  }

  function getAuthHeaders() {
    if (state.token) return { Authorization: `Bearer ${state.token}` };
    const gid = getGuestId();
    return gid ? { "X-Guest-Id": gid } : {};
  }

  function getState() {
    return { ...state, user: state.user ? { ...state.user } : null };
  }

  // --- Refresh ---

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  // One tab at a time. navigator.locks where the browser has it; otherwise a short lease in
  // localStorage that a tab waits out (up to a few seconds) before going ahead anyway.
  async function withRefreshLock(fn) {
    try {
      if (navigator.locks && typeof navigator.locks.request === "function") {
        return await navigator.locks.request("sc-infinity-auth-refresh", fn);
      }
    } catch {}
    for (let i = 0; i < 6; i++) {
      let lease = null;
      try { lease = JSON.parse(readLocal(LEASE_KEY) || "null"); } catch {}
      if (!lease || lease.tab === tabId || !(lease.until > Date.now())) break;
      await sleep(700);
    }
    try { localStorage.setItem(LEASE_KEY, JSON.stringify({ tab: tabId, until: Date.now() + 10000 })); } catch {}
    try {
      return await fn();
    } finally {
      try {
        const lease = JSON.parse(readLocal(LEASE_KEY) || "null");
        if (lease && lease.tab === tabId) localStorage.removeItem(LEASE_KEY);
      } catch {}
    }
  }

  // Trades the refresh token for a new pair. "ok" (state.token is the new one), "invalid" (Supabase
  // refused it: the session is over), "network" (try again later; nothing changed) or "none" (no
  // refresh token, or no Supabase) or "gone" (the stored sign-in changed under it: signed out, another
  // account, another tab's pair. Nothing is kept; the caller runs followStoredToken()).
  function refreshSession() {
    if (!refreshInFlight) {
      refreshInFlight = runRefresh().finally(() => { refreshInFlight = null; });
    }
    return refreshInFlight;
  }

  async function runRefresh() {
    if (!state.supabaseUrl || !supabaseAnonKey) return "none";
    const startToken = state.token;
    return withRefreshLock(async () => {
      // Another tab may have refreshed while this one waited: use its token. Only quietly when it is
      // the same account; anything else is followed like a sign-in change (T117).
      const stored = readLocal(TOKEN_KEY);
      if (stored !== startToken) {
        if (!stored || !sameAccountToken(stored, startToken)) return "gone";
        const storedExp = Number(readLocal(EXPIRES_KEY)) || jwtExp(stored);
        if (storedExp - nowS() > REFRESH_AHEAD_S / 2) {
          state.token = stored;
          return "ok";
        }
      }
      const refresh = readLocal(REFRESH_KEY);
      if (!refresh) return "none";
      let res;
      try {
        res = await fetch(`${state.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
          body: JSON.stringify({ refresh_token: refresh })
        });
      } catch {
        return "network";
      }
      let data = null;
      try { data = await res.json(); } catch {}
      // The stored sign-in changed while the call was out: signed out here or in another tab, another
      // account signed in there, or another tab rotated the pair. Whatever came back is not stored over
      // it (T115, T117); the caller follows what is stored now.
      if (readLocal(TOKEN_KEY) !== stored) return "gone";
      if (res.ok && data && typeof data.access_token === "string" && data.access_token) {
        saveSession(data.access_token, data.refresh_token || refresh, expiryFromReply(data, data.access_token));
        state.token = data.access_token;
        return "ok";
      }
      if (res.status >= 500 || res.status === 429 || res.status === 408) return "network";
      return "invalid";
    });
  }

  // The session cannot be kept: become a guest and tell whoever listens (the page shows a notice).
  function expireSession() {
    const hadSession = !!state.token || state.authenticated;
    clearRefreshTimer();
    clearMeRetry();
    state.token = "";
    state.authenticated = false;
    state.authPending = false;
    state.user = null;
    saveSession("", "", 0);
    notify();
    if (hadSession) expiredListeners.forEach(fn => { try { fn(getState()); } catch {} });
  }

  function clearRefreshTimer() {
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  }

  // Sets the timer for the next refresh, from the token's expiry.
  function scheduleRefresh(delayMs) {
    clearRefreshTimer();
    if (!state.token || !hasRefreshToken() || !state.supabaseUrl || !supabaseAnonKey) return;
    let ms = delayMs;
    if (ms === undefined) {
      const exp = currentExpiry();
      if (!exp) return;
      ms = (exp - REFRESH_AHEAD_S - nowS()) * 1000;
    }
    ms = Math.min(Math.max(ms, 5000), 2147483000);
    refreshTimer = setTimeout(onRefreshTimer, ms);
  }

  async function onRefreshTimer() {
    refreshTimer = null;
    const outcome = await refreshSession();
    if (outcome === "ok") scheduleRefresh();
    else if (outcome === "network") scheduleRefresh(RETRY_AFTER_NETWORK_MS);
    else if (outcome === "invalid") expireSession();
    else if (outcome === "gone") followStoredToken();
  }

  // Refreshes now if the token runs out within the refresh margin. Resolves when done; the outcome
  // is "fresh" (nothing to do or refreshed), "expired" (the session ended) or "network".
  async function ensureFresh() {
    if (!state.token || !hasRefreshToken()) return "fresh";
    const exp = currentExpiry();
    if (exp && exp - nowS() > REFRESH_AHEAD_S) return "fresh";
    const outcome = await refreshSession();
    if (outcome === "gone") await followStoredToken();
    if (outcome === "ok" || outcome === "none" || outcome === "gone") { scheduleRefresh(); return "fresh"; }
    if (outcome === "invalid") { expireSession(); return "expired"; }
    scheduleRefresh(RETRY_AFTER_NETWORK_MS);
    return "network";
  }

  // The server turned the access token down (401 login_required): refresh once and ask again who
  // this is. true when the same session goes on.
  async function recoverSession() {
    if (!state.token || !hasRefreshToken()) return false;
    const outcome = await refreshSession();
    if (outcome === "ok") {
      scheduleRefresh();
      await refreshMe({ noRefresh: true });
      return state.authenticated;
    }
    if (outcome === "gone") {
      await followStoredToken();
      return state.authenticated && !state.authPending;
    }
    if (outcome === "invalid") expireSession();
    else if (outcome === "network") scheduleRefresh(RETRY_AFTER_NETWORK_MS);
    return false;
  }

  // Asks the server who holds the token. A token it turns down is refreshed once first; only if that
  // fails does the page become a guest (with the expired notice). A network failure leaves the state
  // as it was: a short outage should not sign the player out or drop their key, and the server still
  // checks the token on every request it serves (T112 item 2).
  async function refreshMe(opts = {}) {
    if (window.location.protocol === "file:") return getState();
    const askedWith = state.token;
    let res = null;
    let data = null;
    try {
      res = await fetch("/api/auth/me", { headers: getAuthHeaders() });
      try { data = await res.json(); } catch {}
    } catch {}
    // The sign-in changed while the answer was on its way (signed out, another tab's token): the
    // answer is about a token no longer held, so it changes nothing (T117).
    if (state.token !== askedWith) return getState();
    if (!res || !res.ok || !data || !data.ok) {
      // No clear answer (offline, 503 auth_unavailable, ...): keep what is known, ask again soon.
      if (state.token) {
        if (!state.authenticated) state.authPending = true;
        scheduleMeRetry();
      }
      notify();
      return getState();
    }
    clearMeRetry();
    state.authPending = false;
    state.storageProvider = data.storageProvider || state.storageProvider;
    if (data.authenticated && data.user) {
      state.authenticated = true;
      state.user = data.user;
    } else if (state.token && !opts.noRefresh && hasRefreshToken()) {
      const outcome = await refreshSession();
      if (outcome === "ok") {
        scheduleRefresh();
        return refreshMe({ noRefresh: true });
      }
      if (outcome === "gone") return followStoredToken();
      if (outcome === "network") {
        scheduleRefresh(RETRY_AFTER_NETWORK_MS);
      } else {
        expireSession();
        return getState();
      }
    } else if (state.token) {
      expireSession();
      return getState();
    } else {
      state.authenticated = false;
      state.user = null;
    }
    notify();
    return getState();
  }

  function clearMeRetry() {
    if (meRetryTimer) { clearTimeout(meRetryTimer); meRetryTimer = null; }
  }

  // Asks the server again after it could not answer. If that settles who this is (a page that
  // started while the server was away), the page reloads that account's data like a sign-in change.
  function scheduleMeRetry() {
    if (meRetryTimer) return;
    meRetryTimer = setTimeout(async () => {
      meRetryTimer = null;
      if (!state.token) return;
      const before = userKey(state);
      const snap = await refreshMe();
      if (userKey(snap) !== before) externalListeners.forEach(fn => { try { fn(snap); } catch {} });
    }, RETRY_AFTER_NETWORK_MS);
  }

  function isLocalHostname() {
    const h = window.location.hostname;
    return h === "localhost" || h === "127.0.0.1";
  }

  let initPromise = null;

  function init() {
    if (!initPromise) initPromise = runInit();
    return initPromise;
  }

  // Resolves when init() has finished (or right away if it was never started).
  function whenReady() {
    return initPromise || Promise.resolve(getState());
  }

  async function runInit() {
    if (window.location.protocol === "file:") {
      state.initialized = true;
      notify();
      return getState();
    }
    const hashTok = captureOAuthHashToken();
    state.token = hashTok || loadToken();

    try {
      const cfgRes = await fetch("/api/auth/config");
      const cfg = await cfgRes.json();
      if (cfgRes.ok && cfg.ok) {
        state.onlineMode = !!cfg.onlineMode || !isLocalHostname();
        state.modeSource = "config";
        state.supabaseEnabled = !!cfg.supabaseEnabled;
        state.supabaseUrl = String(cfg.supabaseUrl || "").replace(/\/+$/, "");
        supabaseAnonKey = typeof cfg.supabaseAnonKey === "string" ? cfg.supabaseAnonKey : "";
        state.devAuthEnabled = !!cfg.devAuthEnabled;
        state.storageProvider = cfg.storageProvider || "local_file";
      }
    } catch {}
    if (state.modeSource !== "config" && !isLocalHostname()) {
      // Config failed, but only the local build is opened on localhost: anything else is the online service.
      state.onlineMode = true;
      state.modeSource = "hostname";
    }

    // A token that ran out while the page was closed is refreshed before the server is asked.
    await ensureFresh();
    await refreshMe();
    scheduleRefresh();
    state.initialized = true;
    notify();
    return getState();
  }

  function loginWithGoogle() {
    if (!state.supabaseEnabled || !state.supabaseUrl) {
      return { ok: false, error: "Supabase Google OAuth 환경 변수가 아직 설정되지 않았습니다." };
    }
    const redirectTo = encodeURIComponent(window.location.origin + window.location.pathname);
    window.location.href = `${state.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${redirectTo}`;
    return { ok: true };
  }

  async function loginDev(displayName) {
    try {
      const res = await fetch("/api/auth/dev-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: String(displayName || "").trim() || "Commander" })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || "로그인에 실패했습니다." };
      }
      clearRefreshTimer();
      clearMeRetry();
      state.token = data.token;
      state.authenticated = true;
      state.authPending = false;
      state.user = data.user;
      saveToken(data.token); // a test token: no refresh token or expiry
      notify();
      return { ok: true, user: data.user };
    } catch {
      return { ok: false, error: "서버에 연결할 수 없습니다." };
    }
  }

  // Signs out: this browser first (at once, and other tabs through the storage event), then the
  // servers are told, waiting LOGOUT_WAIT_MS at most. Resolves { ok: true, revoked } where revoked
  // says whether Supabase confirmed the session's end ("ok"), could not be reached or refused
  // ("failed"), took too long ("timeout"), or there was no Supabase session ("none").
  async function logout() {
    const access = state.token;
    const refresh = readLocal(REFRESH_KEY);
    const exp = currentExpiry();
    const serverHeaders = getAuthHeaders();
    clearRefreshTimer();
    clearMeRetry();
    state.token = "";
    state.authenticated = false;
    state.authPending = false;
    state.user = null;
    saveSession("", "", 0);
    notify();

    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const signal = ctrl ? ctrl.signal : undefined;
    const serverCall = fetch("/api/auth/logout", { method: "POST", headers: serverHeaders, signal })
      .then(() => {}, () => {});
    const revokeCall = access && refresh && state.supabaseUrl && supabaseAnonKey
      ? revokeSupabaseSession(access, refresh, exp, signal).catch(() => "failed")
      : Promise.resolve("none");
    let timer = null;
    const timeout = new Promise(r => { timer = setTimeout(() => r("timeout"), LOGOUT_WAIT_MS); });
    const revoked = await Promise.race([Promise.all([revokeCall, serverCall]).then(([r]) => r), timeout]);
    clearTimeout(timer);
    if (ctrl) { try { ctrl.abort(); } catch {} }
    return { ok: true, revoked };
  }

  // Tells Supabase to end this browser's session (scope=local: other devices stay signed in), which
  // also voids every refresh token of it. An access token that has run out, or is turned down, is
  // swapped once for a fresh one first; that new pair is used for this call only and never stored.
  async function revokeSupabaseSession(access, refresh, exp, signal) {
    const exchange = async () => {
      const res = await fetch(`${state.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
        body: JSON.stringify({ refresh_token: refresh }),
        signal
      });
      let data = null;
      try { data = await res.json(); } catch {}
      return res.ok && data && typeof data.access_token === "string" ? data.access_token : "";
    };
    const end = tok => fetch(`${state.supabaseUrl}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${tok}` },
      signal
    });
    let tok = access;
    let swapped = false;
    if (exp && exp - nowS() < 30) {
      tok = await exchange();
      swapped = true;
      if (!tok) return "failed"; // the refresh token no longer works: nothing left to end
    }
    let res = await end(tok);
    if ((res.status === 401 || res.status === 403) && !swapped) {
      tok = await exchange();
      if (!tok) return "failed";
      res = await end(tok);
    }
    return res.ok ? "ok" : "failed";
  }

  async function syncGuestProgress(overwrite = false) {
    if (!state.authenticated) return { ok: false, error: "로그인이 필요합니다." };
    try {
      const res = await fetch("/api/auth/sync-guest", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ overwrite })
      });
      return await res.json();
    } catch {
      return { ok: false, error: "동기화 중 서버 오류가 발생했습니다." };
    }
  }

  async function fetchAiQuota() {
    try {
      const res = await fetch("/api/ai-quota", { headers: getAuthHeaders() });
      return await res.json();
    } catch {
      return null;
    }
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // Another tab of this site signed in, out, or as someone else: take its token and ask the server
  // who that is, so this tab does not go on as the old account (T110). Listeners hear about it
  // through notify(); onExternalChange listeners also run, after the new state is known.
  const externalListeners = new Set();
  function onExternalChange(fn) {
    externalListeners.add(fn);
    return () => externalListeners.delete(fn);
  }

  function userKey(st) {
    const u = st && st.authenticated ? st.user : null;
    return u ? String(u.userId || u.id || u.email || "") : "";
  }

  // The page shows "your sign-in has expired" from these (T112).
  function onSessionExpired(fn) {
    expiredListeners.add(fn);
    return () => expiredListeners.delete(fn);
  }

  // Takes whatever sign-in is stored now (another tab signed in, out, as someone else, or refreshed)
  // and asks the server who that is. The same account with a new token (its sub unchanged) goes on
  // quietly: no pending wait, so its key is still sent if the server cannot answer just then (T117
  // item 3; a key goes only with the account it was saved for, and the server checks the token).
  // Any other token waits as authPending until the server says. Only a different account (or none)
  // makes the page reload its data.
  function followStoredToken() {
    const tok = loadToken();
    if (tok === state.token) return Promise.resolve(getState());
    const before = userKey(state);
    const prev = state.token;
    state.token = tok;
    if (!tok) {
      clearRefreshTimer();
      clearMeRetry();
      state.authenticated = false;
      state.authPending = false;
      state.user = null;
    } else if (!(state.authenticated && !state.authPending && sameAccountToken(tok, prev))) {
      state.authPending = true;
    }
    return refreshMe({ noRefresh: true }).then(snap => {
      scheduleRefresh();
      if (userKey(snap) !== before) externalListeners.forEach(fn => { try { fn(snap); } catch {} });
      return snap;
    });
  }

  if (typeof window.addEventListener === "function") {
    window.addEventListener("storage", e => {
      if (!e || e.key !== TOKEN_KEY || !state.initialized) return;
      followStoredToken();
    });
  }

  // Coming back to the tab: timers may have been held back while it was hidden.
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.initialized) ensureFresh();
    });
  }

  window.AuthClient = {
    init,
    whenReady,
    refreshMe,
    getState,
    getAuthHeaders,
    loginWithGoogle,
    loginDev,
    logout,
    syncGuestProgress,
    fetchAiQuota,
    onChange,
    onExternalChange,
    onSessionExpired,
    ensureFresh,
    recoverSession
  };
})();
