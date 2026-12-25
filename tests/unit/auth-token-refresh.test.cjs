// Sign-in token refresh (T112):
//  - the Supabase sign-in's refresh token and expiry are kept with the access token;
//  - a little before the expiry (timer), on start-up with a token that ran out, and when the server
//    turns the token down (refreshMe, a 401), the refresh token is traded at Supabase Auth with the
//    publishable key, and the same account stays signed in (its API key is kept);
//  - only when Supabase refuses the refresh token does the page become a guest, with the "expired"
//    notice; a network failure changes nothing and tries again later;
//  - two tabs refreshing at once make one call (a lock, or a lease where locks are missing), and a tab
//    that finds a newer token from another tab uses it;
//  - no token appears in the console.
// Sign-out and an unavailable server (T115):
//  - sign-out clears this browser at once, then ends the Supabase session (scope=local) so a copied
//    refresh token dies; failures and a slow Supabase (3 s at most) do not hold the sign-out back;
//  - a refresh under way at sign-out keeps nothing;
//  - /api/auth/me answering 503 auth_unavailable (T114) or not at all keeps the state, marks a token
//    whose owner is not known yet as pending (its API key is kept but not used), and asks again.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

const SUPA = "https://proj.supabase.co";
const ANON = "sb_publishable_test";
const nowS = () => Math.floor(Date.now() / 1000);
const jwt = (exp, tag = "", sub) => `h.${Buffer.from(JSON.stringify(sub ? { exp, tag, sub } : { exp, tag })).toString("base64url")}.sig${tag}`;

function memoryStorage(shared) {
  const m = shared || new Map();
  return { _map: m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
}

// A tiny Supabase + our server. server.valid: access tokens /api/auth/me accepts (-> userId).
function makeBackend() {
  const backend = {
    valid: new Map(),
    refreshTokens: new Map(), // refresh -> userId (still usable)
    refreshCalls: [],
    refreshMode: "ok", // ok | invalid | network | 500
    meMode: "ok", // ok | 503 (auth_unavailable, T114) | network
    logoutMode: "ok", // ok | network | hang
    logoutCalls: [], // Supabase /auth/v1/logout
    serverLogoutCalls: [], // our /api/auth/logout
    sessionOf: new Map(), // access or refresh token -> Supabase session id
    counter: 0
  };
  backend.issue = (userId, expIn = 3600, session) => {
    const n = ++backend.counter;
    const access = jwt(nowS() + expIn, `a${n}`, `sub-${userId}`);
    const refresh = `r${n}`;
    const sess = session || `s${n}`;
    backend.valid.set(access, userId);
    backend.refreshTokens.set(refresh, userId);
    backend.sessionOf.set(access, sess);
    backend.sessionOf.set(refresh, sess);
    return { access, refresh, exp: nowS() + expIn };
  };
  // Is this refresh token still accepted? (without spending it)
  backend.refreshAlive = r => backend.refreshTokens.has(r);
  backend.fetch = async (url, opts = {}) => {
    const u = String(url);
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (u === "/api/auth/config") return reply(200, { ok: true, onlineMode: true, supabaseEnabled: true, supabaseUrl: SUPA + "/", supabaseAnonKey: ANON, devAuthEnabled: false });
    // T114: the server cannot reach Supabase Auth: every /api call but the config answers 503.
    if (backend.apiDown && u.startsWith("/api/") && u !== "/api/auth/config") {
      backend.apiDownCalls = (backend.apiDownCalls || 0) + 1;
      return reply(503, { ok: false, error: "auth_unavailable", message: "로그인 서버에 잠시 닿지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
    }
    if (u === "/api/auth/logout") {
      backend.serverLogoutCalls.push({ headers: opts.headers || {} });
      return reply(200, { ok: true });
    }
    if (u.startsWith(`${SUPA}/auth/v1/logout`)) {
      backend.logoutCalls.push({ url: u, headers: opts.headers || {}, body: opts.body });
      if (backend.logoutMode === "network") throw new TypeError("Failed to fetch");
      if (backend.logoutMode === "hang") return new Promise(() => {});
      const tok = String((opts.headers || {}).Authorization || "").replace(/^Bearer /, "");
      const exp = JSON.parse(Buffer.from(tok.split(".")[1] || "", "base64url").toString() || "{}").exp || 0;
      if (!backend.valid.has(tok) || exp <= nowS()) return reply(401, { error: "invalid JWT" });
      const sess = backend.sessionOf.get(tok);
      for (const [t, s] of backend.sessionOf) if (s === sess) { backend.refreshTokens.delete(t); backend.valid.delete(t); }
      return { ok: true, status: 204, json: async () => { throw new SyntaxError("no body"); } };
    }
    if (u === "/api/auth/me") {
      if (backend.meMode === "network") throw new TypeError("Failed to fetch");
      if (backend.meMode === "503") return reply(503, { ok: false, error: "auth_unavailable" });
      const auth = (opts.headers || {}).Authorization || "";
      const tok = auth.replace(/^Bearer /, "");
      const id = backend.valid.get(tok);
      return reply(200, id ? { ok: true, authenticated: true, user: { authenticated: true, userId: id } } : { ok: true, authenticated: false });
    }
    if (u === `${SUPA}/auth/v1/token?grant_type=refresh_token`) {
      const body = JSON.parse(opts.body);
      backend.refreshCalls.push({ url: u, headers: opts.headers, body });
      await new Promise(r => setTimeout(r, 20));
      if (backend.refreshMode === "network") throw new TypeError("Failed to fetch");
      if (backend.refreshMode === "500") return reply(503, { error: "unavailable" });
      const id = backend.refreshTokens.get(body.refresh_token);
      if (backend.refreshMode === "invalid" || !id) return reply(400, { error: "invalid_grant", error_description: "Invalid Refresh Token" });
      backend.refreshTokens.delete(body.refresh_token); // rotated
      const next = backend.issue(id, 3600, backend.sessionOf.get(body.refresh_token));
      return reply(200, { access_token: next.access, refresh_token: next.refresh, expires_in: 3600, expires_at: next.exp, token_type: "bearer" });
    }
    return reply(404, {});
  };
  return backend;
}

// Loads auth-client.js alone. opts: { shared (Map), backend, locks (fake navigator.locks), hash }
function loadAuth({ shared, backend, locks, hash = "", clock = { offsetMs: 0 } } = {}) {
  const FakeDate = function (...a) { return new Date(...a); };
  FakeDate.now = () => Date.now() + clock.offsetMs;
  const timers = [];
  const logs = [];
  const winListeners = {};
  const docListeners = {};
  const local = memoryStorage(shared);
  const sandbox = {
    console: { log: (...a) => logs.push(a.join(" ")), info: (...a) => logs.push(a.join(" ")), warn: (...a) => logs.push(a.join(" ")), error: (...a) => logs.push(a.join(" ")) },
    setTimeout: (fn, ms) => { const id = setTimeout(() => {}, 0); timers.push({ fn, ms }); return id; },
    clearTimeout: () => {},
    URLSearchParams, URL, JSON, Math, Date: FakeDate, Promise, atob, crypto: globalThis.crypto, Uint8Array,
    localStorage: local,
    navigator: locks ? { locks } : {},
    location: { protocol: "https:", hostname: "play.example.test", hash, pathname: "/", search: "", origin: "https://play.example.test" },
    history: { replaceState: () => { sandbox.location.hash = ""; } },
    document: { visibilityState: "visible", addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); } },
    addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); },
    fetch: (...a) => backend.fetch(...a)
  };
  // The refresh waits use real time (the lease); the scheduler timers are only recorded.
  sandbox.setTimeoutReal = setTimeout;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(CLIENT_DIR, "auth-client.js"), "utf8")
    .replace("function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }", "function sleep(ms) { return new Promise(r => setTimeoutReal(r, ms)); }");
  assert.ok(src.includes("setTimeoutReal"), "test hook for sleep");
  vm.runInContext(src, sandbox);
  const auth = sandbox.AuthClient;
  const expired = [];
  auth.onSessionExpired(() => expired.push(1));
  return { auth, local, timers, logs, expired, winListeners, sandbox };
}

function signIn(local, backend, userId = "u1", expIn = 3600) {
  const s = backend.issue(userId, expIn);
  local.setItem("sc_infinity_auth_refresh_v1", s.refresh);
  local.setItem("sc_infinity_auth_expires_v1", String(s.exp));
  local.setItem("sc_infinity_auth_token_v1", s.access);
  return s;
}

test("the sign-in hash keeps access token, refresh token and expiry, and leaves the address", async () => {
  const backend = makeBackend();
  const s = backend.issue("u1");
  const app = loadAuth({ backend, hash: `#access_token=${s.access}&expires_in=3600&refresh_token=${s.refresh}&token_type=bearer` });
  await app.auth.init();
  assert.equal(app.local.getItem("sc_infinity_auth_token_v1"), s.access);
  assert.equal(app.local.getItem("sc_infinity_auth_refresh_v1"), s.refresh);
  const exp = Number(app.local.getItem("sc_infinity_auth_expires_v1"));
  assert.ok(Math.abs(exp - (nowS() + 3600)) <= 2);
  assert.equal(app.sandbox.location.hash, "");
  assert.equal(app.auth.getState().authenticated, true);
  assert.equal(backend.refreshCalls.length, 0, "a fresh token is not refreshed");
});

test("a refresh is scheduled two minutes before the expiry", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend, "u1", 3600);
  await app.auth.init();
  const t = app.timers[app.timers.length - 1];
  assert.ok(t, "a timer is set");
  assert.ok(Math.abs(t.ms - (3600 - 120) * 1000) < 3000, String(t.ms));
  // When it fires: a new pair, same account, the next timer set.
  await t.fn();
  assert.equal(backend.refreshCalls.length, 1);
  const call = backend.refreshCalls[0];
  assert.equal(call.headers.apikey, ANON, "only the publishable key");
  assert.equal("Authorization" in call.headers, false);
  assert.ok(call.body.refresh_token);
  assert.notEqual(app.local.getItem("sc_infinity_auth_refresh_v1"), call.body.refresh_token, "rotated");
  assert.equal(app.auth.getState().authenticated, true);
  assert.equal(app.auth.getState().user.userId, "u1");
  assert.ok(app.timers.length >= 2);
});

test("a token that ran out while the page was closed is refreshed before the server is asked", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend, "u1", 30);
  backend.valid.delete(s.access); // the server no longer takes it
  await app.auth.init();
  assert.equal(backend.refreshCalls.length, 1);
  assert.equal(app.auth.getState().authenticated, true);
  assert.equal(app.auth.getState().user.userId, "u1");
  assert.equal(app.expired.length, 0);
});

test("the server turning the token down (refreshMe) refreshes once and keeps the account", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend);
  await app.auth.init();
  backend.valid.delete(s.access);
  await app.auth.refreshMe();
  assert.equal(backend.refreshCalls.length, 1);
  assert.equal(app.auth.getState().authenticated, true);
  assert.notEqual(app.auth.getAuthHeaders().Authorization, `Bearer ${s.access}`);
});

test("recoverSession (after a 401 login_required) refreshes and says the session goes on", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend);
  await app.auth.init();
  backend.valid.delete(s.access);
  assert.equal(await app.auth.recoverSession(), true);
  assert.equal(app.auth.getState().authenticated, true);
});

test("a refused refresh token makes the page a guest, clears the tokens and says so once", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend);
  await app.auth.init();
  backend.valid.delete(s.access);
  backend.refreshMode = "invalid";
  await app.auth.refreshMe();
  const st = app.auth.getState();
  assert.equal(st.authenticated, false);
  assert.equal(st.token, "");
  for (const k of ["sc_infinity_auth_token_v1", "sc_infinity_auth_refresh_v1", "sc_infinity_auth_expires_v1"]) assert.equal(app.local.getItem(k), null, k);
  assert.equal(app.expired.length, 1);
  assert.equal(await app.auth.recoverSession(), false, "nothing left to recover");
});

test("a network failure or a 5xx changes nothing and tries again in 30 seconds", async () => {
  for (const mode of ["network", "500"]) {
    const backend = makeBackend();
    const app = loadAuth({ backend });
    const s = signIn(app.local, backend);
    await app.auth.init();
    backend.valid.delete(s.access);
    backend.refreshMode = mode;
    const timersBefore = app.timers.length;
    await app.auth.refreshMe();
    assert.equal(app.auth.getState().authenticated, true, mode);
    assert.equal(app.local.getItem("sc_infinity_auth_token_v1"), s.access, mode);
    assert.equal(app.local.getItem("sc_infinity_auth_refresh_v1"), s.refresh, mode);
    assert.equal(app.expired.length, 0, mode);
    assert.ok(app.timers.slice(timersBefore).some(t => t.ms === 30000), `${mode}: retry timer`);
  }
});

test("refreshMe that cannot reach our server keeps the state (item 2)", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  const realFetch = backend.fetch;
  backend.fetch = async () => { throw new TypeError("offline"); };
  await app.auth.refreshMe();
  assert.equal(app.auth.getState().authenticated, true);
  backend.fetch = realFetch;
});

test("a test (dev) token the server no longer takes: guest and the notice, no Supabase call", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  app.local.setItem("sc_infinity_auth_token_v1", "dev-token-unknown");
  await app.auth.init();
  assert.equal(app.auth.getState().authenticated, false);
  assert.equal(backend.refreshCalls.length, 0);
  assert.equal(app.expired.length, 1);
});

test("sign-out removes the refresh token and the expiry too", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  await app.auth.logout();
  for (const k of ["sc_infinity_auth_token_v1", "sc_infinity_auth_refresh_v1", "sc_infinity_auth_expires_v1"]) assert.equal(app.local.getItem(k), null, k);
  assert.equal(app.expired.length, 0, "signing out is not an expiry");
});

async function twoTabs(locks) {
  const backend = makeBackend();
  const shared = new Map();
  const a = loadAuth({ backend, shared, locks });
  signIn(a.local, backend, "u1", 30);
  const b = loadAuth({ backend, shared, locks });
  // Both start with a token about to run out (the server still takes it).
  await Promise.all([a.auth.init(), b.auth.init()]);
  return { backend, a, b, shared };
}

test("two tabs refreshing at once (no navigator.locks): one call, both end on the same token", async () => {
  const { backend, a, b } = await twoTabs(null);
  assert.equal(backend.refreshCalls.length, 1, "one refresh for both tabs");
  assert.equal(a.auth.getAuthHeaders().Authorization, b.auth.getAuthHeaders().Authorization);
  assert.equal(a.auth.getState().authenticated && b.auth.getState().authenticated, true);
  assert.equal(a.expired.length + b.expired.length, 0);
});

test("two tabs refreshing at once (navigator.locks): one call", async () => {
  let chain = Promise.resolve();
  const locks = { request: (name, fn) => { const run = chain.then(() => fn()); chain = run.catch(() => {}); return run; } };
  const { backend, a, b } = await twoTabs(locks);
  assert.equal(backend.refreshCalls.length, 1);
  assert.equal(a.auth.getAuthHeaders().Authorization, b.auth.getAuthHeaders().Authorization);
});

test("a newer token another tab left in storage is used without a call", async () => {
  const backend = makeBackend();
  const clock = { offsetMs: 0 };
  const app = loadAuth({ backend, clock });
  const mine = signIn(app.local, backend, "u1", 200); // fresh enough at start-up
  await app.auth.init();
  assert.equal(backend.refreshCalls.length, 0);
  // Another tab stores a fresh pair (this tab has not heard the storage event yet).
  const other = backend.issue("u1", 3600);
  app.local.setItem("sc_infinity_auth_refresh_v1", other.refresh);
  app.local.setItem("sc_infinity_auth_expires_v1", String(other.exp));
  app.local.setItem("sc_infinity_auth_token_v1", other.access);
  // A minute and a half later this tab's own token is inside the refresh margin.
  clock.offsetMs = 90000;
  assert.equal(app.auth.getAuthHeaders().Authorization, `Bearer ${mine.access}`);
  assert.equal(await app.auth.ensureFresh(), "fresh");
  assert.equal(backend.refreshCalls.length, 0, "no refresh call: the other tab's token is taken");
  assert.equal(app.auth.getAuthHeaders().Authorization, `Bearer ${other.access}`);
});

test("a refusal while another tab rotates the token takes that tab's pair instead of signing out", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend, "u1", 30);
  // During this tab's refresh call, another tab rotates first: our refresh token is spent (400).
  const realFetch = backend.fetch;
  let other = null;
  backend.fetch = async (url, opts) => {
    if (String(url).includes("/auth/v1/token") && !other) {
      const body = JSON.parse(opts.body);
      backend.refreshTokens.delete(body.refresh_token);
      other = backend.issue("u1", 3600);
      app.local.setItem("sc_infinity_auth_refresh_v1", other.refresh);
      app.local.setItem("sc_infinity_auth_expires_v1", String(other.exp));
      app.local.setItem("sc_infinity_auth_token_v1", other.access);
    }
    return realFetch(url, opts);
  };
  await app.auth.init();
  assert.equal(app.auth.getState().authenticated, true);
  assert.equal(app.expired.length, 0);
  assert.equal(app.auth.getAuthHeaders().Authorization, `Bearer ${other.access}`);
});

test("no token value reaches the console", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend, "u1", 30);
  await app.auth.init();
  backend.refreshMode = "invalid";
  backend.valid.clear();
  await app.auth.refreshMe();
  for (const line of app.logs) {
    assert.ok(!line.includes(s.access) && !line.includes(s.refresh) && !line.includes("sig"), line);
  }
});

// The whole page: after a refresh the same account keeps its API key; after a refused refresh the
// key goes and the notice shows.
function loadPage(backend) {
  const elements = new Map();
  const stub = () => new Proxy(function () {}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return function* () {};
      if (k === "then" || typeof k === "symbol") return undefined;
      if (k === "length") return 0;
      return stub();
    },
    set(t, k, v) { t[k] = v; return true; },
    apply() { return stub(); }
  });
  const document = new Proxy({ visibilityState: "visible" }, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, stub()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k in t) return t[k];
      return stub();
    }
  });
  const sandbox = {
    console, setTimeout: (fn, ms, ...a) => { const t = setTimeout(fn, ms, ...a); if (ms >= 1000 && t.unref) t.unref(); return t; }, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, atob, crypto: globalThis.crypto, AbortController,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "https:", hostname: "play.example.test", search: "", hash: "", href: "https://play.example.test/", origin: "https://play.example.test", pathname: "/" },
    history: { replaceState() {} },
    navigator: { language: "ko", userAgent: "node" },
    fetch: (...a) => backend.fetch(...a),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(t, fn) { (sandbox.__winListeners[t] = sandbox.__winListeners[t] || []).push(fn); }, removeEventListener() {}, __winListeners: {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  sandbox.window = sandbox;
  return { sandbox, elements, init() {
    vm.createContext(sandbox);
    for (const rel of clientScripts()) vm.runInContext(fs.readFileSync(path.join(CLIENT_DIR, rel), "utf8"), sandbox, { filename: rel });
  } };
}

test("page: a refresh keeps the account's API key; a refused refresh drops it and shows the notice", async () => {
  const backend = makeBackend();
  const page = loadPage(backend);
  const s = signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  assert.equal(run("getAiKeyAccount()"), "acct:u1");
  assert.equal(run(`saveAiKey("gemini", "AIzaSyREFRESHTEST-012345", true)`), true);
  // The server stops taking the access token; refreshMe refreshes it: same account, key kept.
  backend.valid.delete(s.access);
  await run("AuthClient.refreshMe()");
  assert.equal(run("getAiKeyAccount()"), "acct:u1");
  assert.equal(run("loadAiKey() && loadAiKey().key"), "AIzaSyREFRESHTEST-012345");
  assert.ok(page.sandbox.localStorage.getItem("sc_infinity_ai_key_v1"));
  // Now the refresh token is refused too.
  backend.valid.clear();
  backend.refreshMode = "invalid";
  await run("AuthClient.refreshMe()");
  assert.equal(page.sandbox.localStorage.getItem("sc_infinity_ai_key_v1"), null);
  assert.equal(page.elements.get("modalInfo").hidden, false);
  assert.equal(page.elements.get("infoTitle").textContent, "로그인이 만료되었습니다");
});

// --- Sign-out ends the Supabase session too (T115); the server being unable to answer keeps the
// state (T114 503 auth_unavailable). ---

const TOKEN_KEYS = ["sc_infinity_auth_token_v1", "sc_infinity_auth_refresh_v1", "sc_infinity_auth_expires_v1"];

test("sign-out tells Supabase to end this session (scope=local), so the copied refresh token is dead", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend);
  const elsewhere = backend.issue("u1"); // the same account on another device: a separate session
  await app.auth.init();
  const out = await app.auth.logout();
  assert.equal(out.ok, true);
  assert.equal(out.revoked, "ok");
  assert.equal(backend.logoutCalls.length, 1);
  const call = backend.logoutCalls[0];
  assert.equal(call.url, `${SUPA}/auth/v1/logout?scope=local`);
  assert.equal(call.headers.apikey, ANON, "the publishable key");
  assert.equal(call.headers.Authorization, `Bearer ${s.access}`);
  assert.equal(call.body, undefined, "no body (T113 takes only JSON bodies)");
  assert.equal(backend.refreshAlive(s.refresh), false, "a copy of the refresh token no longer works");
  assert.equal(backend.refreshAlive(elsewhere.refresh), true, "other devices stay signed in");
  assert.equal(backend.serverLogoutCalls.length, 1);
  assert.equal(backend.serverLogoutCalls[0].headers.Authorization, `Bearer ${s.access}`, "our server hears whose session ended");
  for (const k of TOKEN_KEYS) assert.equal(app.local.getItem(k), null, k);
  assert.equal(app.auth.getState().authenticated, false);
  assert.equal(app.expired.length, 0);
});

test("sign-out clears this browser before it waits for the servers", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  const seen = [];
  const realFetch = backend.fetch;
  backend.fetch = async (url, opts) => {
    if (String(url).includes("logout")) seen.push({ stored: app.local.getItem("sc_infinity_auth_token_v1"), authed: app.auth.getState().authenticated });
    return realFetch(url, opts);
  };
  await app.auth.logout();
  assert.equal(seen.length, 2);
  for (const s of seen) assert.deepEqual(s, { stored: null, authed: false });
});

test("sign-out with an access token that ran out swaps it once, ends the session, and stores nothing", async () => {
  const backend = makeBackend();
  const clock = { offsetMs: 0 };
  const app = loadAuth({ backend, clock });
  const s = signIn(app.local, backend, "u1", 3600);
  await app.auth.init();
  clock.offsetMs = 3700 * 1000; // the access token has run out (the timer did not fire: tab asleep)
  const realNow = Date.now;
  // The fake Supabase reads real time: move it too, for this call.
  Date.now = () => realNow() + clock.offsetMs;
  try {
    const out = await app.auth.logout();
    assert.equal(out.revoked, "ok");
  } finally {
    Date.now = realNow;
  }
  assert.equal(backend.refreshCalls.length, 1, "one swap");
  assert.equal(backend.logoutCalls.length, 1);
  assert.notEqual(backend.logoutCalls[0].headers.Authorization, `Bearer ${s.access}`);
  assert.equal([...backend.refreshTokens.keys()].length, 0, "no refresh token of the session is left");
  for (const k of TOKEN_KEYS) assert.equal(app.local.getItem(k), null, `${k}: the swapped pair is never stored`);
});

test("sign-out whose access token Supabase turns down swaps once and tries again", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  const s = signIn(app.local, backend);
  await app.auth.init();
  backend.valid.delete(s.access); // not expired, but no longer taken
  const out = await app.auth.logout();
  assert.equal(out.revoked, "ok");
  assert.equal(backend.logoutCalls.length, 2);
  assert.equal(backend.refreshCalls.length, 1);
  assert.equal(backend.refreshAlive(s.refresh), false);
});

test("sign-out when Supabase cannot be reached still signs this browser out", async () => {
  for (const mode of ["network", "refused"]) {
    const backend = makeBackend();
    const app = loadAuth({ backend });
    const s = signIn(app.local, backend);
    await app.auth.init();
    if (mode === "network") backend.logoutMode = "network";
    else { backend.valid.delete(s.access); backend.refreshMode = "invalid"; }
    const out = await app.auth.logout();
    assert.equal(out.ok, true, mode);
    assert.equal(out.revoked, "failed", mode);
    for (const k of TOKEN_KEYS) assert.equal(app.local.getItem(k), null, `${mode}: ${k}`);
    assert.equal(app.auth.getState().authenticated, false, mode);
    assert.equal(app.expired.length, 0, `${mode}: no expiry notice`);
  }
});

test("sign-out waits three seconds at most for a Supabase that does not answer", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  backend.logoutMode = "hang";
  let done = null;
  const p = app.auth.logout().then(r => { done = r; });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(done, null, "still waiting");
  assert.equal(app.local.getItem("sc_infinity_auth_token_v1"), null, "already signed out here");
  const t = app.timers.find(x => x.ms === 3000);
  assert.ok(t, "a 3 second limit");
  t.fn();
  await p;
  assert.equal(done.ok, true);
  assert.equal(done.revoked, "timeout");
});

test("sign-out with a test (dev) token makes no Supabase call", async () => {
  const backend = makeBackend();
  backend.valid.set("dev-token-1", "dev:alice");
  const app = loadAuth({ backend });
  app.local.setItem("sc_infinity_auth_token_v1", "dev-token-1");
  await app.auth.init();
  assert.equal(app.auth.getState().authenticated, true);
  const out = await app.auth.logout();
  assert.equal(out.revoked, "none");
  assert.equal(backend.logoutCalls.length, 0);
  assert.equal(backend.serverLogoutCalls.length, 1);
});

test("the other tab follows a sign-out through the storage event, without the expiry notice", async () => {
  const backend = makeBackend();
  const shared = new Map();
  const a = loadAuth({ backend, shared });
  signIn(a.local, backend);
  const b = loadAuth({ backend, shared });
  await Promise.all([a.auth.init(), b.auth.init()]);
  assert.equal(b.auth.getState().authenticated, true);
  await a.auth.logout();
  for (const fn of b.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(b.auth.getState().authenticated, false);
  assert.equal(b.auth.getState().token, "");
  assert.equal(a.expired.length + b.expired.length, 0);
});

test("a refresh that was under way when the player signed out keeps nothing and says nothing", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend, "u1", 60); // start-up refreshes it
  const realFetch = backend.fetch;
  let logoutDone = null;
  backend.fetch = async (url, opts) => {
    if (String(url).includes("/auth/v1/token") && !logoutDone) logoutDone = app.auth.logout();
    return realFetch(url, opts);
  };
  await app.auth.init();
  await logoutDone;
  for (const k of TOKEN_KEYS) assert.equal(app.local.getItem(k), null, k);
  assert.equal(app.auth.getState().token, "");
  assert.equal(app.auth.getState().authenticated, false);
  assert.equal(app.expired.length, 0);
});

test("/api/auth/me answering 503 auth_unavailable at start-up keeps the token, marks it pending, asks again", async () => {
  for (const mode of ["503", "network"]) {
    const backend = makeBackend();
    const app = loadAuth({ backend });
    const s = signIn(app.local, backend);
    const external = [];
    app.auth.onExternalChange(st => external.push(st.user && st.user.userId));
    backend.meMode = mode;
    await app.auth.init();
    let st = app.auth.getState();
    assert.equal(st.initialized, true, mode);
    assert.equal(st.authenticated, false, mode);
    assert.equal(st.authPending, true, `${mode}: not a guest yet`);
    assert.equal(st.token, s.access, mode);
    assert.equal(app.local.getItem("sc_infinity_auth_refresh_v1"), s.refresh, mode);
    assert.equal(backend.refreshCalls.length, 0, `${mode}: the token is not the problem`);
    assert.equal(app.expired.length, 0, mode);
    const retry = app.timers.filter(t => t.ms === 30000);
    assert.equal(retry.length, 1, `${mode}: one retry`);
    // The server is back.
    backend.meMode = "ok";
    await retry[0].fn();
    st = app.auth.getState();
    assert.equal(st.authenticated, true, mode);
    assert.equal(st.authPending, false, mode);
    assert.deepEqual(external, ["u1"], `${mode}: the page reloads the account's data`);
  }
});

test("/api/auth/me answering 503 while signed in keeps the account as it was", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  backend.meMode = "503";
  await app.auth.refreshMe();
  const st = app.auth.getState();
  assert.equal(st.authenticated, true);
  assert.equal(st.authPending, false);
  assert.equal(st.user.userId, "u1");
  assert.equal(app.expired.length, 0);
});

test("a token from another tab that the server cannot check yet stays pending", async () => {
  const backend = makeBackend();
  const shared = new Map();
  const a = loadAuth({ backend, shared });
  signIn(a.local, backend, "u1");
  await a.auth.init();
  backend.meMode = "503";
  signIn(a.local, backend, "u2"); // another tab signed in as someone else
  for (const fn of a.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(a.auth.getState().authPending, true, "whose token it is stays open");
});

test("page: 503 at start-up keeps the saved API key and uses none until the account is known", async () => {
  const backend = makeBackend();
  const page = loadPage(backend);
  signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  assert.equal(run(`saveAiKey("gemini", "AIzaSyPENDINGTEST-012345", true)`), true);
  backend.meMode = "503";
  // A fresh start of the page while the server cannot check sign-ins.
  const page2 = loadPage(backend);
  for (const [k, v] of page.sandbox.localStorage._map) page2.sandbox.localStorage.setItem(k, v);
  page2.init();
  await page2.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run2 = c => vm.runInContext(c, page2.sandbox);
  assert.equal(run2("getAiKeyAccount()"), "unknown");
  assert.equal(run2("loadAiKey()"), null, "no key is sent meanwhile");
  assert.ok(page2.sandbox.localStorage.getItem("sc_infinity_ai_key_v1"), "the key is kept");
  backend.meMode = "ok";
  await run2("AuthClient.refreshMe()");
  assert.equal(run2("getAiKeyAccount()"), "acct:u1");
  assert.equal(run2("loadAiKey() && loadAiKey().key"), "AIzaSyPENDINGTEST-012345");
});

test("page: other calls answering 503 auth_unavailable say the sign-in server is away, keep session and key", async () => {
  const backend = makeBackend();
  const page = loadPage(backend);
  const s = signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  assert.equal(run(`saveAiKey("gemini", "AIzaSyDOWNTEST-0123456789", true)`), true);
  page.sandbox.__toasts = [];
  run("toast = m => __toasts.push(String(m))");
  const note = "로그인 서버에 잠시 닿지 않습니다. 로그인과 보관한 API 키는 그대로입니다. 잠시 뒤 다시 시도해 주세요.";
  backend.apiDown = true;

  // Text for a failed reply the player asked for (start, next mission, switch race, settings).
  const reply503 = { status: 503, ok: false };
  assert.equal(run("serverReplyErrorText")(reply503, { ok: false, error: "auth_unavailable" }, "fallback"), note);
  assert.equal(run("serverReplyErrorText")({ status: 500 }, { error: "boom" }, "fallback"), "boom");
  assert.equal(run("serverReplyErrorText")({ status: 500 }, null, "fallback"), "fallback");

  // Calls the page makes on its own: one note, not one per call.
  await run("syncState()");
  await run("syncServerScenariosSummary(true)");
  await run("refreshAiQuotaFromServer()");
  assert.ok(backend.apiDownCalls >= 3);
  assert.deepEqual([...page.sandbox.__toasts], [note]);

  // The key check says the same, not "unknown".
  assert.equal((await run("checkAiKeyConnection")("gemini", "AIzaSyDOWNTEST-0123456789")).result, "auth_unavailable");
  // A mission file download says it too, instead of "HTTP 503".
  await assert.rejects(run("downloadMissionFile")("/api/download/x.scx", "x.scx"), e => e.message === note);
  // /api/auth/me is down as well: still the same account.
  await run("AuthClient.refreshMe()");
  const st = run("AuthClient.getState()");
  assert.equal(st.authenticated, true);
  assert.equal(st.token, s.access);
  assert.equal(run("getAiKeyAccount()"), "acct:u1");
  assert.equal(run("loadAiKey() && loadAiKey().key"), "AIzaSyDOWNTEST-0123456789");
  assert.ok(!(page.elements.get("modalLoginRequired") && page.elements.get("modalLoginRequired").hidden === false), "no sign-in note");
});

test("page: playing online while the sign-in is still unchecked says the server is away, not 'sign in'", async () => {
  const backend = makeBackend();
  backend.apiDown = true;
  const page = loadPage(backend);
  signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  page.sandbox.__toasts = [];
  run("toast = m => __toasts.push(String(m))");
  run("lastAuthUnavailableNoteAt = 0");
  assert.equal(run("AuthClient.getState().authPending"), true);
  const before = backend.apiDownCalls;
  assert.equal(run("ensureSignedInForOnlinePlay()"), false);
  assert.ok(!(page.elements.get("modalLoginRequired") && page.elements.get("modalLoginRequired").hidden === false), "no sign-in note");
  assert.equal(page.sandbox.__toasts.length, 1);
  assert.match(page.sandbox.__toasts[0], /로그인 서버에 잠시 닿지 않습니다/);
  await new Promise(r => setTimeout(r, 10));
  assert.ok(backend.apiDownCalls > before, "the sign-in is asked again");
  // The server is back: the account is known and play goes on.
  backend.apiDown = false;
  await run("AuthClient.refreshMe()");
  assert.equal(run("ensureSignedInForOnlinePlay()"), true);
});

// --- Races (T117) ---

// Holds /api/auth/me answers until release() (the reply is computed when released, from the token sent).
function holdMe(backend) {
  const realFetch = backend.fetch;
  const held = [];
  backend.fetch = (url, opts) => {
    if (String(url) === "/api/auth/me") return new Promise(r => held.push(() => r(realFetch(url, opts))));
    return realFetch(url, opts);
  };
  return { held, release: () => { held.splice(0).forEach(fn => fn()); backend.fetch = realFetch; } };
}

test("a late /api/auth/me answer from before sign-out does not sign the page back in (item 1)", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  backend.logoutMode = "network"; // Supabase cannot be told: the old token stays valid at the server
  const gate = holdMe(backend);
  const asking = app.auth.refreshMe();
  await new Promise(r => setTimeout(r, 5));
  assert.equal(gate.held.length, 1, "the question is on its way");
  await app.auth.logout();
  gate.release();
  await asking;
  const st = app.auth.getState();
  assert.equal(st.token, "");
  assert.equal(st.authenticated, false, "still signed out");
  assert.equal(st.user, null);
});

test("a late /api/auth/me answer about the previous account is dropped after another tab switched accounts", async () => {
  const backend = makeBackend();
  const shared = new Map();
  const app = loadAuth({ backend, shared });
  signIn(app.local, backend, "u1");
  await app.auth.init();
  const gate = holdMe(backend);
  const asking = app.auth.refreshMe(); // asked with u1's token
  await new Promise(r => setTimeout(r, 5));
  signIn(app.local, backend, "u2"); // another tab signs in as u2
  gate.release(); // the u1 answer and the u2 answer (asked by the storage event below) both come back
  for (const fn of app.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await asking;
  await new Promise(r => setTimeout(r, 10));
  assert.equal(app.auth.getState().user.userId, "u2");
});

test("a refresh that comes back after sign-out is never stored, even when Supabase could not be told (gone)", async () => {
  for (const logoutMode of ["ok", "network"]) {
    const backend = makeBackend();
    backend.logoutMode = logoutMode;
    const app = loadAuth({ backend });
    signIn(app.local, backend, "u1", 60); // start-up refreshes it
    const realFetch = backend.fetch;
    let loggedOut = null;
    backend.fetch = async (url, opts) => {
      const res = realFetch(url, opts);
      // Supabase has the refresh request first; the player signs out before its answer arrives.
      if (String(url).includes("/auth/v1/token") && !loggedOut) loggedOut = app.auth.logout();
      return res;
    };
    await app.auth.init();
    await loggedOut;
    for (const k of TOKEN_KEYS) assert.equal(app.local.getItem(k), null, `${logoutMode}: ${k}`);
    assert.equal(app.auth.getState().token, "", logoutMode);
    assert.equal(app.auth.getState().authenticated, false, logoutMode);
    assert.equal(app.expired.length, 0, logoutMode);
  }
});

test("a refresh that comes back after another tab signed in as someone else does not overwrite them (item 2)", async () => {
  for (const viaSignOut of [true, false]) {
    const backend = makeBackend();
    backend.logoutMode = "network";
    const shared = new Map();
    const app = loadAuth({ backend, shared });
    signIn(app.local, backend, "u1", 60);
    const external = [];
    app.auth.onExternalChange(st => external.push(st.user && st.user.userId));
    const realFetch = backend.fetch;
    let u2 = null;
    backend.fetch = async (url, opts) => {
      const res = realFetch(url, opts);
      if (String(url).includes("/auth/v1/token") && !u2) {
        // Another tab: (signs out and) signs in as u2 while this tab's refresh is out.
        if (viaSignOut) for (const k of TOKEN_KEYS) app.local.removeItem(k);
        u2 = signIn(app.local, backend, "u2");
      }
      return res;
    };
    await app.auth.init();
    await new Promise(r => setTimeout(r, 10));
    const label = viaSignOut ? "sign-out then u2" : "u2 over u1";
    assert.equal(app.local.getItem("sc_infinity_auth_token_v1"), u2.access, `${label}: u2's token stays stored`);
    assert.equal(app.local.getItem("sc_infinity_auth_refresh_v1"), u2.refresh, `${label}: u2's refresh token stays stored`);
    assert.equal(app.auth.getAuthHeaders().Authorization, `Bearer ${u2.access}`, `${label}: this tab follows u2`);
    assert.equal(app.auth.getState().user.userId, "u2", label);
    assert.equal(app.expired.length, 0, label);
  }
});

test("another tab refreshing the same account keeps it signed in, not pending, even if /api/auth/me fails then (item 3)", async () => {
  const backend = makeBackend();
  const shared = new Map();
  const app = loadAuth({ backend, shared });
  signIn(app.local, backend, "u1");
  await app.auth.init();
  backend.meMode = "503";
  // Another tab refreshes: a new pair for the same account.
  const next = backend.issue("u1");
  app.local.setItem("sc_infinity_auth_refresh_v1", next.refresh);
  app.local.setItem("sc_infinity_auth_expires_v1", String(next.exp));
  app.local.setItem("sc_infinity_auth_token_v1", next.access);
  for (const fn of app.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 10));
  const st = app.auth.getState();
  assert.equal(st.authPending, false, "same account: no wait");
  assert.equal(st.authenticated, true);
  assert.equal(st.user.userId, "u1");
  assert.equal(app.auth.getAuthHeaders().Authorization, `Bearer ${next.access}`);
  // A token without an account id (or another account) still waits.
  app.local.setItem("sc_infinity_auth_token_v1", jwt(nowS() + 3600, "x"));
  for (const fn of app.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(app.auth.getState().authPending, true);
});

test("page: the same account refreshed in another tab while the server is away keeps sending its own key (item 3)", async () => {
  const backend = makeBackend();
  const page = loadPage(backend);
  signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  assert.equal(run(`saveAiKey("gemini", "AIzaSySAMEACCOUNT-012345", true)`), true);
  backend.meMode = "503";
  const next = backend.issue("u1");
  const ls = page.sandbox.localStorage;
  ls.setItem("sc_infinity_auth_refresh_v1", next.refresh);
  ls.setItem("sc_infinity_auth_expires_v1", String(next.exp));
  ls.setItem("sc_infinity_auth_token_v1", next.access);
  const listeners = page.sandbox.__winListeners.storage || [];
  assert.ok(listeners.length >= 1, "the page listens for other tabs");
  for (const fn of listeners) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(run("AuthClient.getState().authPending"), false);
  assert.equal(run("AuthClient.getAuthHeaders().Authorization"), `Bearer ${next.access}`);
  assert.equal(run("getAiKeyAccount()"), "acct:u1");
  assert.equal(run("loadAiKey() && loadAiKey().key"), "AIzaSySAMEACCOUNT-012345", "the player's own key goes with the next mission");
  assert.ok(ls.getItem("sc_infinity_ai_key_v1"));
});

test("the /api/auth/me retry timer is set once however often the server fails (item 4)", async () => {
  const backend = makeBackend();
  const app = loadAuth({ backend });
  signIn(app.local, backend);
  await app.auth.init();
  backend.meMode = "503";
  const before = app.timers.length;
  for (let i = 0; i < 4; i++) await app.auth.refreshMe();
  const retries = app.timers.slice(before).filter(t => t.ms === 30000);
  assert.equal(retries.length, 1, "one retry timer");
  // When it fires and fails again, it sets the next one (still one at a time).
  await retries[0].fn();
  assert.equal(app.timers.slice(before).filter(t => t.ms === 30000).length, 2);
});

test("page: no mission starts while another account's token is still being checked (nothing counted)", async () => {
  const backend = makeBackend();
  const page = loadPage(backend);
  signIn(page.sandbox.localStorage, backend, "u1");
  page.init();
  await page.sandbox.AuthClient.whenReady();
  await new Promise(r => setTimeout(r, 30));
  const run = c => vm.runInContext(c, page.sandbox);
  page.sandbox.__toasts = [];
  run("toast = m => __toasts.push(String(m))");
  assert.equal(run("ensureSignedInForOnlinePlay()"), true, "signed in: go on");
  backend.meMode = "503";
  signIn(page.sandbox.localStorage, backend, "u2"); // another tab, another account
  for (const fn of page.sandbox.__winListeners.storage || []) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 20));
  const st = run("AuthClient.getState()");
  assert.equal(st.authPending, true);
  assert.equal(run("ensureSignedInForOnlinePlay()"), false, "held back until the account is known");
  assert.match(page.sandbox.__toasts.join("\n"), /로그인 서버에 잠시 닿지 않습니다/);
  backend.meMode = "ok";
  await run("AuthClient.refreshMe()");
  assert.equal(run("AuthClient.getState().user.userId"), "u2");
  assert.equal(run("ensureSignedInForOnlinePlay()"), true);
});

test("switching race goes through the same sign-in and AI limit checks as starting a mission", () => {
  const src = fs.readFileSync(path.join(CLIENT_DIR, "js", "scenario-select.js"), "utf8");
  const body = src.slice(src.indexOf("async function applySwitchRaceConfirmed()"));
  const head = body.slice(0, body.indexOf('fetch("/api/switch-race"'));
  assert.ok(head.includes("ensureSignedInForOnlinePlay()"), "sign-in check");
  assert.ok(head.includes("await confirmAiForNextMission()"), "AI limit check");
  assert.ok(head.indexOf("ensureSignedInForOnlinePlay()") < head.indexOf("raceMap[sc.id] = newRace"), "before anything changes");
});
