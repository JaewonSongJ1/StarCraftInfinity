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
const jwt = (exp, tag = "") => `h.${Buffer.from(JSON.stringify({ exp, tag })).toString("base64url")}.sig${tag}`;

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
    counter: 0
  };
  backend.issue = (userId, expIn = 3600) => {
    const n = ++backend.counter;
    const access = jwt(nowS() + expIn, `a${n}`);
    const refresh = `r${n}`;
    backend.valid.set(access, userId);
    backend.refreshTokens.set(refresh, userId);
    return { access, refresh, exp: nowS() + expIn };
  };
  backend.fetch = async (url, opts = {}) => {
    const u = String(url);
    const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (u === "/api/auth/config") return reply(200, { ok: true, onlineMode: true, supabaseEnabled: true, supabaseUrl: SUPA + "/", supabaseAnonKey: ANON, devAuthEnabled: false });
    if (u === "/api/auth/me") {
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
      const next = backend.issue(id);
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
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, atob, crypto: globalThis.crypto, AbortController,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "https:", hostname: "play.example.test", search: "", hash: "", href: "https://play.example.test/", origin: "https://play.example.test", pathname: "/" },
    history: { replaceState() {} },
    navigator: { language: "ko", userAgent: "node" },
    fetch: (...a) => backend.fetch(...a),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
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
