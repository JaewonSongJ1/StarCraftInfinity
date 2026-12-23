// StarCraft Infinity — Section 5: Client Authentication & Cloud Profile Manager
// Supports real Supabase Google OAuth (redirect flow with #access_token capture)
// AND local multi-user test login when Supabase env vars are not configured.

(function () {
  const TOKEN_KEY = "sc_infinity_auth_token_v1";
  const listeners = new Set();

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

  function saveToken(tok) {
    try {
      if (tok) localStorage.setItem(TOKEN_KEY, tok);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  function captureOAuthHashToken() {
    try {
      const hash = window.location.hash || "";
      if (!hash.includes("access_token=")) return "";
      const params = new URLSearchParams(hash.replace(/^#/, ""));
      const tok = params.get("access_token") || "";
      if (tok) {
        saveToken(tok);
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

  async function refreshMe() {
    if (window.location.protocol === "file:") return getState();
    try {
      const res = await fetch("/api/auth/me", { headers: getAuthHeaders() });
      const data = await res.json();
      if (res.ok && data.ok) {
        state.storageProvider = data.storageProvider || state.storageProvider;
        if (data.authenticated && data.user) {
          state.authenticated = true;
          state.user = data.user;
        } else {
          state.authenticated = false;
          state.user = null;
          if (state.token) {
            state.token = "";
            saveToken("");
          }
        }
      }
    } catch {}
    notify();
    return getState();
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
        state.supabaseUrl = cfg.supabaseUrl || "";
        state.devAuthEnabled = !!cfg.devAuthEnabled;
        state.storageProvider = cfg.storageProvider || "local_file";
      }
    } catch {}
    if (state.modeSource !== "config" && !isLocalHostname()) {
      // Config failed, but only the local build is opened on localhost: anything else is the online service.
      state.onlineMode = true;
      state.modeSource = "hostname";
    }

    await refreshMe();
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
      state.token = data.token;
      state.authenticated = true;
      state.user = data.user;
      saveToken(data.token);
      notify();
      return { ok: true, user: data.user };
    } catch {
      return { ok: false, error: "서버에 연결할 수 없습니다." };
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST", headers: getAuthHeaders() });
    } catch {}
    state.token = "";
    state.authenticated = false;
    state.user = null;
    saveToken("");
    notify();
    return { ok: true };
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

  if (typeof window.addEventListener === "function") {
    window.addEventListener("storage", e => {
      if (!e || e.key !== TOKEN_KEY || !state.initialized) return;
      const tok = loadToken();
      if (tok === state.token) return;
      state.token = tok;
      if (!tok) {
        state.authenticated = false;
        state.user = null;
      }
      refreshMe().then(snap => {
        externalListeners.forEach(fn => { try { fn(snap); } catch {} });
      });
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
    onExternalChange
  };
})();
