// The player's own API key and the online AI trial (T108):
//  - the key is kept in this tab (sessionStorage) by default, on this device (localStorage) only when
//    asked, in one place at a time, and is cleared by "clear key" and by signing out;
//  - it is sent only as X-AI-Provider / X-AI-Key / X-AI-Quality (high, never X-AI-BaseUrl), only on
//    requests that make AI calls, never with the local build, never in a URL or a log line; with the
//    quality "낮음" (T131) only X-AI-Quality: none goes, and no key;
//  - the trial count from /api/state and from each mission is shown in the profile and the settings
//    account ("높은 성능 AI 미션 체험 잔여 횟수 2/3", T131), or "유저 AI 연결됨"; a used-up trial asks
//    before the next mission ([내 API 키 연결] / [AI 없이 계속]);
//  - next to "미션이 생성되었습니다" two chips say what made the mission (from aiSource) and the status;
//  - signing out asks first (T131);
//  - online, a guest is asked to sign in, also when the server answers 401 login_required;
//  - "연결 확인" posts to the check path with the key in headers only and names each outcome.
// T110: the key and the "continue without AI" answer belong to the signed-in account and go when
// another account (or none) is seen; nothing is shown or sent while the mode is unknown; T107's
// failure codes are named; the page carries a CSP that allows only its own scripts.
// Loads the real client scripts (app code included) into a sandbox with a catch-all fake DOM.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

const KEY = "AIzaSyTESTKEY-0123456789abcdef";

function stub() {
  const kept = {};
  return new Proxy(function () {}, {
    get(t, k) {
      if (k in kept) return kept[k];
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return function* () {};
      if (k === "then" || typeof k === "symbol") return undefined;
      if (k === "length") return 0;
      return stub();
    },
    set(t, k, v) { kept[k] = v; return true; },
    apply() { return stub(); }
  });
}

function element() {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "_fire") return async type => { for (const fn of listeners[type] || []) await fn({ preventDefault() {}, target: el }); };
      if (k === "setAttribute") return (n, v) => { t["attr:" + n] = String(v); };
      if (k === "getAttribute") return n => t["attr:" + n];
      if (k === "dataset") return (t.dataset = t.dataset || {});
      if (k in t) return t[k];
      return base[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return el;
}

function memoryStorage() {
  const m = new Map();
  return {
    _map: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear()
  };
}

// auth: { online, signedIn }. routes: url prefix -> (opts) => { status, body } (or throws).
function loadApp({ online = true, signedIn = true, routes = {} } = {}) {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const local = memoryStorage();
  const session = memoryStorage();
  const calls = [];
  const winListeners = {};
  const logs = [];
  const logger = {};
  for (const m of ["log", "info", "warn", "error", "debug"]) logger[m] = (...a) => logs.push(a.map(String).join(" "));
  const sandbox = {
    console: logger, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: local, sessionStorage: session,
    location: { protocol: "http:", hostname: online ? "play.example.test" : "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async (url, opts = {}) => {
      calls.push({ url: String(url), opts });
      for (const [prefix, fn] of Object.entries(routes)) {
        if (String(url).startsWith(prefix)) {
          const r = await fn(opts);
          return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); }, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const auth = sandbox.AuthClient;
  const authState = { initialized: true, onlineMode: online, modeSource: "config", authenticated: signedIn, user: signedIn ? { authenticated: true, userId: "user-1", displayName: "T" } : null };
  sandbox.AuthClient = new Proxy(auth, {
    get(t, k) {
      if (k === "getState") return () => ({ ...t.getState(), ...authState });
      if (k === "logout") return async () => { authState.authenticated = false; return { ok: true }; };
      return t[k];
    }
  });
  const run = code => vm.runInContext(code, sandbox);
  const json = code => JSON.parse(run(`JSON.stringify(${code})`));
  return { run, json, el: id => sandbox.document.getElementById(id), local, session, calls, logs, authState, winListeners };
}

// Startup (auth init, the sign-in refresh) runs its own requests; tests begin once they are done.
async function loadReady(opts) {
  const app = loadApp(opts);
  await new Promise(r => setTimeout(r, 30));
  return app;
}

const STATE_ONLINE = trial => ({ status: 200, body: { ok: true, mapsDirExists: null, ai: { available: true, provider: "gemini" }, ...(trial ? { trial } : {}) } });

test("the key is kept in this tab by default, on this device only when asked, never both", async () => {
  const app = await loadReady();
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.run(`saveAiKey("gemini", " ${KEY} ", false)`), true);
  assert.deepEqual(app.json("loadAiKey()"), { provider: "gemini", key: KEY, remember: false });
  assert.ok(app.session.getItem("sc_infinity_ai_key_v1"));
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
  assert.equal(app.run(`saveAiKey("claude", "sk-ant-abcdefgh12345", true)`), true);
  assert.deepEqual(app.json("loadAiKey()"), { provider: "claude", key: "sk-ant-abcdefgh12345", remember: true });
  assert.equal(app.session.getItem("sc_infinity_ai_key_v1"), null, "moving to the device clears the tab copy");
  app.run("clearAiKey()");
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
});

test("unknown providers, ollama and malformed keys are refused", async () => {
  const app = await loadReady();
  for (const [p, k] of [["ollama", KEY], ["", KEY], ["gemini", "short"], ["gemini", "has space inside key"], ["openai", "키한글문자열입니다요"]]) {
    assert.equal(app.run(`saveAiKey(${JSON.stringify(p)}, ${JSON.stringify(k)}, false)`), false, `${p}/${k}`);
  }
  app.session.setItem("sc_infinity_ai_key_v1", JSON.stringify({ provider: "ollama", key: KEY }));
  assert.equal(app.run("loadAiKey()"), null, "a stored entry for another provider is ignored");
  app.session.setItem("sc_infinity_ai_key_v1", "{not json");
  assert.equal(app.run("loadAiKey()"), null);
  assert.deepEqual(app.json("AI_KEY_PROVIDERS"), ["gemini", "claude", "openai", "deepseek"]);
});

test("only AI requests carry the key, with quality high and no base URL", async () => {
  const app = await loadReady();
  assert.deepEqual(app.json("getByokRequestHeaders()"), {});
  app.run(`saveAiKey("deepseek", "sk-deepseek-0123456789", false)`);
  const ai = app.json("getAiApiJsonHeaders()");
  assert.equal(ai["X-AI-Provider"], "deepseek");
  assert.equal(ai["X-AI-Key"], "sk-deepseek-0123456789");
  assert.equal(ai["X-AI-Quality"], "high");
  assert.equal("X-AI-BaseUrl" in ai, false);
  assert.equal("X-AI-Model" in ai, false);
  const plain = app.json("getApiJsonHeaders()");
  assert.equal(Object.keys(plain).some(k => k.startsWith("X-AI-")), false, "non-AI JSON requests do not carry the key");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "low" }))`);
  assert.equal(app.json("getAiApiJsonHeaders()")["X-AI-Quality"], "high", "the old middle tier low is read as high (T131)");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "none" }))`);
  const low = app.json("getAiApiJsonHeaders()");
  assert.equal(low["X-AI-Quality"], "none", "낮음 asks the server for no AI (T131)");
  assert.equal("X-AI-Key" in low || "X-AI-Provider" in low, false, "and the key is not sent then");
  assert.equal(app.json("getByokRequestHeaders()")["X-AI-Quality"], "none");
});

test("낮음 without a key also sends X-AI-Quality: none, and a used-up trial asks nothing then (T131)", async () => {
  const app = await loadReady();
  assert.deepEqual(app.json("getByokRequestHeaders()"), {}, "높음 without a key: the server's own tier");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "none" }))`);
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Quality": "none" });
  assert.equal(app.json("getAiApiJsonHeaders()")["X-AI-Quality"], "none");
  app.run(`applyTrialInfo({ total: 3, used: 3, remaining: 0 })`);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalTrialUsed").hidden, false, "no trial question: the mission is made without AI anyway");
  // The local build sends nothing: its server keeps the tier itself.
  const local = await loadReady({ online: false });
  local.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "none" }))`);
  assert.deepEqual(local.json("getByokRequestHeaders()"), {});
});

test("the local build never sends a key, even one left in storage", async () => {
  const app = await loadReady({ online: false });
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`);
  assert.deepEqual(app.json("getByokRequestHeaders()"), {});
  assert.equal(app.run("isAiKeyModeAvailable()"), false);
});

test("each AI endpoint uses the key headers, and the others do not", async () => {
  const ai = ["/api/start-campaign", "/api/generate-next-mission", "/api/complete-mission", "/api/switch-race", "/api/preview-mission"];
  const plain = ["/api/reset-campaign", "/api/scenario-settings", "/api/settings", "/api/state", "/api/debug-simulate-win"];
  const src = fs.readdirSync(path.join(CLIENT_DIR, "js")).filter(f => f.endsWith(".js"))
    .map(f => fs.readFileSync(path.join(CLIENT_DIR, "js", f), "utf8")).join("\n");
  const headersFor = p => {
    const re = new RegExp("fetch\\(`?\"?" + p.replace(/[/-]/g, "\\$&") + "[\\s\\S]{0,160}?headers:\\s*([^\\n]+)", "g");
    return [...src.matchAll(re)].map(m => m[1]);
  };
  for (const p of ai) {
    const hs = headersFor(p);
    assert.ok(hs.length >= 1, `${p}: fetch not found`);
    for (const h of hs) assert.match(h, /getAiApiJsonHeaders\(\)/, `${p} should carry the key`);
  }
  for (const p of plain) {
    for (const h of headersFor(p)) assert.doesNotMatch(h, /getAiApiJsonHeaders|getByokRequestHeaders/, `${p} must not carry the key`);
  }
  // The scenario-state read may write the world situation, so it carries the key too.
  assert.match(src, /scenario-state[\s\S]{0,200}getByokRequestHeaders\(\)/);
});

test("the trial count shows the same in the profile and the settings account, or the key in use (T131)", async () => {
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE({ total: 3, used: 1, remaining: 2 }), "/api/scenarios": () => ({ status: 500, body: {} }) } });
  await app.run("syncState()");
  const NOTE = "체험 잔여 횟수가 소진되면 낮은 성능 AI로 미션을 생성합니다.";
  for (const p of ["profile", "settings"]) {
    assert.equal(app.el(`${p}AiStatus`).hidden, false, p);
    assert.equal(app.el(`${p}AiStatusText`).textContent, "높은 성능 AI 미션 체험 잔여 횟수 2/3", p);
    assert.equal(app.el(`${p}AiStatusNote`).hidden, false, p);
    assert.equal(app.el(`${p}AiStatusNote`).textContent, NOTE, p);
  }
  app.run(`saveAiKey("openai", "sk-proj-0123456789", false)`);
  app.run("renderAiTrialStatus()");
  for (const p of ["profile", "settings"]) {
    assert.equal(app.el(`${p}AiStatusText`).textContent, "유저 AI 연결됨", p);
    assert.equal(app.el(`${p}AiStatusText`).dataset.kind, "key", p);
    assert.equal(app.el(`${p}AiStatusNote`).hidden, true, `${p}: no trial note while the key makes the missions`);
  }
  app.run("clearAiKey()");
  app.run(`applyTrialInfo({ total: 3, used: 3, remaining: 0 })`);
  assert.equal(app.el("profileAiStatusText").textContent, "높은 성능 AI 미션 체험 잔여 횟수 0/3");
  assert.equal(app.el("profileAiStatusText").dataset.kind, "used-up");
  app.run(`applyLanguage("en")`);
  assert.equal(app.el("settingsAiStatusText").textContent, "High-performance AI mission trials left: 0/3");
  assert.match(app.el("settingsAiStatusNote").textContent, /low-performance AI/);
});

test("the war-room trial badge and the key-section status are gone, and no screen text says AI 체험 (T131)", async () => {
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  assert.doesNotMatch(html, /id="wrAiTrial"|id="byokStatus"/);
  assert.doesNotMatch(html, /AI 체험/);
  assert.match(html, /로그인하면 높은 성능 AI 미션 체험 3회를 드립니다\./);
  const app = await loadReady();
  for (const lang of ["ko", "en"]) {
    const dict = app.json(`I18N[${JSON.stringify(lang)}]`);
    for (const [k, v] of Object.entries(dict)) {
      assert.doesNotMatch(String(v), /AI 체험|AI trial/, `${lang}: ${k}`);
    }
  }
});

test("nothing about the trial shows for a guest or with the local build", async () => {
  const guest = await loadReady({ signedIn: false, routes: { "/api/state": () => STATE_ONLINE(null) } });
  await guest.run("syncState()");
  guest.run("renderAiTrialStatus()");
  assert.equal(guest.el("profileAiStatus").hidden, true);
  assert.equal(guest.el("settingsAiStatus").hidden, true);
  const local = await loadReady({ online: false, routes: { "/api/state": () => ({ status: 200, body: { ok: true, mapsDirExists: true, settings: {}, trial: { total: 3, used: 0, remaining: 3 } } }) } });
  await local.run("syncState()");
  assert.equal(local.el("profileAiStatus").hidden, true);
  assert.equal(local.el("settingsAiStatus").hidden, true);
});

test("a later /api/state without a trial (signed out) clears the count", async () => {
  let trial = { total: 3, used: 0, remaining: 3 };
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE(trial) } });
  await app.run("syncState()");
  assert.equal(app.json("serverTrialInfo").remaining, 3);
  trial = null;
  await app.run("syncState()");
  assert.equal(app.run("serverTrialInfo"), null);
});

test("trial numbers are checked before use", async () => {
  const app = await loadReady();
  assert.equal(app.run("parseTrialInfo(null)"), null);
  assert.equal(app.run(`parseTrialInfo({ total: "x" })`), null);
  assert.deepEqual(app.json(`parseTrialInfo({ total: 3, used: 1 })`), { total: 3, used: 1, remaining: 2, unknown: false });
  assert.deepEqual(app.json(`parseTrialInfo({ total: 3, used: 9, remaining: -6 })`), { total: 3, used: 9, remaining: 0, unknown: false });
});

test("with the trial used up the next mission asks first; continue goes on and is not asked again this tab", async () => {
  const app = await loadReady();
  app.run(`applyTrialInfo({ total: 3, used: 3, remaining: 0 })`);
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  assert.equal(app.el("modalTrialUsed").hidden, false);
  assert.equal(app.el("trialUsedTitle").textContent, "높은 성능 AI 미션 체험 3회를 모두 썼습니다");
  await app.el("btnTrialUsedContinue")._fire("click");
  assert.equal(await pending, true);
  assert.equal(app.el("modalTrialUsed").hidden, true);
  assert.equal(await app.run("confirmAiForNextMission()"), true, "not asked twice in one tab");
});

test("connect-my-key stops the mission and opens the key settings", async () => {
  const app = await loadReady();
  app.run(`applyTrialInfo({ total: 3, used: 3, remaining: 0 })`);
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  await app.el("btnTrialUsedKey")._fire("click");
  assert.equal(await pending, false);
  assert.equal(app.el("modalSettings").hidden, false);
  assert.equal(app.el("fieldByok").hidden, false);
  // Cancel also stops it, and asks again next time.
  const again = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  await app.el("btnTrialUsedCancel")._fire("click");
  assert.equal(await again, false);
});

test("no question while trials remain or with a key", async () => {
  const app = await loadReady();
  app.run(`applyTrialInfo({ total: 3, used: 1, remaining: 2 })`);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  app.run(`applyTrialInfo({ total: 3, used: 3, remaining: 0 })`);
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalTrialUsed").hidden, false);
});

// The two chips next to "미션이 생성되었습니다" (T131): [what made it] [key or trial status].
const chips = app => [app.el("missionAiChipSource").textContent, app.el("missionAiChipStatus").hidden ? "" : app.el("missionAiChipStatus").textContent];

test("the mission's aiSource is labelled, and a built-in mission after the trial says so", async () => {
  const app = await loadReady();
  app.run(`activeScenarioId = "s1"`);
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "trial", trial: { total: 3, used: 2, remaining: 1 } })`), "");
  assert.equal(app.el("missionAiSource").hidden, false);
  assert.deepEqual(chips(app), ["높은 성능 AI 미션 생성", "높은 성능 AI 미션 체험 잔여 횟수 1/3"]);
  assert.equal(app.json("serverTrialInfo").remaining, 1);
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "byok" })`), "");
  assert.equal(chips(app)[0], "높은 성능 AI 미션 생성");
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "builtin_trial_used" })`), "trial_used");
  assert.equal(chips(app)[0], "낮은 성능 AI 미션 생성");
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "builtin_byok_error", aiSourceReason: "quota" })`), "key_failed");
  assert.match(app.run(`describeKeyFailure({ aiSource: "builtin_byok_quota", aiSourceReason: "quota" })`), /크레딧이나 사용 한도/);
  app.run(`announceMissionAiResult("s1", { aiSource: "builtin_trial_used" })`);
  assert.equal(app.el("modalTrialUsed").hidden, false);
  assert.equal(app.el("btnTrialUsedCancel").hidden, true, "after the fact there is nothing to cancel");
});

test("online a guest is asked to sign in, and a 401 login_required means the same", async () => {
  const guest = await loadReady({ signedIn: false });
  assert.equal(guest.run("ensureSignedInForOnlinePlay()"), false);
  assert.equal(guest.el("modalLoginRequired").hidden, false);
  const user = await loadReady();
  assert.equal(user.run("ensureSignedInForOnlinePlay()"), true);
  assert.equal(user.run(`isLoginRequiredReply({ status: 401 }, { error: "login_required" })`), true);
  assert.equal(user.run(`isLoginRequiredReply({ status: 401 }, { error: "other" })`), false);
  const local = await loadReady({ online: false, signedIn: false });
  assert.equal(local.run("ensureSignedInForOnlinePlay()"), true, "the local build plays without an account");
});

test("/api/state loginRequired (T106) also asks to sign in, and clears with the next reply", async () => {
  let loginRequired = true;
  const app = await loadReady({ routes: { "/api/state": () => ({ status: 200, body: { ok: true, mapsDirExists: null, loginRequired } }) } });
  await app.run("syncState()");
  assert.equal(app.run("ensureSignedInForOnlinePlay()"), false);
  loginRequired = false;
  await app.run("syncState()");
  assert.equal(app.run("ensureSignedInForOnlinePlay()"), true);
});

test("the table's four situations: chips follow what the server says made the mission (T131)", async () => {
  // 1) made with a trial
  const a = await loadReady();
  a.run(`activeScenarioId = "s1"`);
  a.run(`noteMissionAiResult("s1", { aiSource: "trial", trial: { total: 3, used: 1, remaining: 2 } })`);
  assert.deepEqual(chips(a), ["높은 성능 AI 미션 생성", "높은 성능 AI 미션 체험 잔여 횟수 2/3"]);
  assert.equal(a.el("missionAiChipSource").dataset.tier, "high");
  // 2) made with the player's key
  const b = await loadReady();
  b.run(`activeScenarioId = "s1"`);
  b.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  b.run(`noteMissionAiResult("s1", { aiSource: "byok", trial: { total: 3, used: 1, remaining: 2 } })`);
  assert.deepEqual(chips(b), ["높은 성능 AI 미션 생성", "유저 AI 연결됨"]);
  // 3) the trial is used up
  const c = await loadReady();
  c.run(`activeScenarioId = "s1"`);
  c.run(`noteMissionAiResult("s1", { aiSource: "builtin_trial_used", trial: { total: 3, used: 3, remaining: 0 } })`);
  assert.deepEqual(chips(c), ["낮은 성능 AI 미션 생성", "높은 성능 AI 미션 체험 잔여 횟수 0/3"]);
  assert.equal(c.el("missionAiChipSource").dataset.tier, "low");
  // 4) a key is kept but the quality is 낮음
  const d = await loadReady();
  d.run(`activeScenarioId = "s1"`);
  d.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  d.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "none" }))`);
  d.run(`noteMissionAiResult("s1", { aiSource: "builtin_quality_none", trial: { total: 3, used: 1, remaining: 2 } })`);
  // The key is not sent while the quality is 낮음, so no "유저 AI 연결됨" beside it (T140 기록만 1, T153).
  assert.deepEqual(chips(d), ["낮은 성능 AI 미션 생성", ""]);
  assert.equal(d.el("missionAiChipStatus").hidden, true);
  // A key whose AI call failed is not shown as high performance.
  b.run(`noteMissionAiResult("s1", { aiSource: "builtin_ai_failed", aiSourceReason: "quota" })`);
  assert.deepEqual(chips(b), ["낮은 성능 AI 미션 생성", "유저 AI 연결됨"]);
  // English
  c.run(`applyLanguage("en")`);
  c.run("renderMissionAiSource()");
  assert.deepEqual(chips(c), ["Made with low-performance AI", "High-performance AI mission trials left: 0/3"]);
});

test("server aiSource names (T106) map to the two labels", async () => {
  const app = await loadReady();
  const label = s => app.run(`aiSourceLabel(${JSON.stringify(s)})`);
  assert.equal(label("trial"), "높은 성능 AI 미션 생성");
  assert.equal(label("byok"), "높은 성능 AI 미션 생성");
  assert.equal(label("local"), "", "the local build's own AI is not labelled");
  for (const s of ["builtin", "builtin_trial_used", "builtin_login_required", "builtin_daily_limit", "builtin_quality_none", "builtin_unavailable", "builtin_ai_failed"]) {
    assert.equal(label(s), "낮은 성능 AI 미션 생성", s);
  }
});

test("connection check: key only in headers, each outcome named", async () => {
  let reply = { status: 200, body: { ok: true, result: "ok" } };
  const app = await loadReady({ routes: { "/api/ai/check-key": () => (typeof reply === "function" ? reply() : reply) } });
  app.run("openSettingsModal()");
  app.el("cfgByokProvider").value = "gemini";
  app.el("cfgByokKey").value = KEY;
  await app.el("btnByokCheck")._fire("click");
  const call = app.calls.find(c => c.url === "/api/ai/check-key");
  assert.equal(call.opts.method, "POST");
  assert.equal(call.opts.headers["X-AI-Key"], KEY);
  assert.equal(call.opts.headers["X-AI-Provider"], "gemini");
  assert.equal(String(call.opts.body).includes(KEY), false);
  assert.equal(call.url.includes(KEY), false);
  assert.match(app.el("byokCheckResult").textContent, /Gemini 키로 연결/);
  assert.equal(app.el("byokCheckResult").dataset.kind, "ok");
  const cases = [
    [{ status: 200, body: { ok: false, result: "invalid_key" } }, /키가 맞지 않습니다/],
    [{ status: 200, body: { ok: false, result: "quota" } }, /크레딧/],
    [{ status: 200, body: { ok: false, result: "model_missing" } }, /모델/],
    [{ status: 502, body: { ok: false, result: "network" } }, /AI 회사에 연결하지/],
    [{ status: 404, body: {} }, /아직 연결 확인을 지원하지/],
    [{ status: 401, body: { ok: false, error: "login_required" } }, /로그인/],
    [() => { throw new TypeError("Failed to fetch"); }, /인터넷 연결/],
    [{ status: 500, body: { ok: false } }, /알 수 없는/]
  ];
  for (const [r, re] of cases) {
    reply = r;
    await app.el("btnByokCheck")._fire("click");
    assert.match(app.el("byokCheckResult").textContent, re);
  }
  assert.equal(app.logs.some(l => l.includes(KEY)), false, "the key is never logged");
  // Not saved by checking.
  assert.equal(app.run("loadAiKey()"), null);
});

test("an empty or malformed key is not checked or saved, and keeps the dialog open", async () => {
  const app = await loadReady({ routes: { "/api/settings": () => ({ status: 200, body: { ok: true } }) } });
  app.run("openSettingsModal()");
  app.el("cfgByokKey").value = "";
  await app.el("btnByokCheck")._fire("click");
  assert.match(app.el("byokCheckResult").textContent, /먼저 입력/);
  app.el("cfgByokKey").value = "has a space";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, false);
  assert.match(app.el("byokCheckResult").textContent, /모양이 올바르지/);
  assert.equal(app.calls.filter(c => c.url === "/api/settings").length, 0);
});

test("save keeps the key where asked; an empty field clears it; clear-key acts at once", async () => {
  const app = await loadReady({ routes: { "/api/settings": () => ({ status: 200, body: { ok: true } }) } });
  app.run("openSettingsModal()");
  app.el("cfgByokProvider").value = "claude";
  app.el("cfgByokKey").value = "  sk-ant-api03-abcdefgh  ";
  app.el("chkByokRemember").checked = true;
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, true);
  assert.deepEqual(app.json("loadAiKey()"), { provider: "claude", key: "sk-ant-api03-abcdefgh", remember: true });
  const posted = app.calls.find(c => c.url === "/api/settings");
  assert.equal(String(posted.opts.body).includes("sk-ant"), false, "the key is not posted with the settings");
  assert.equal(Object.keys(posted.opts.headers).some(k => k.startsWith("X-AI-")), false);
  // Reopening fills the section from storage.
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgByokProvider").value, "claude");
  assert.equal(app.el("cfgByokKey").value, "sk-ant-api03-abcdefgh");
  assert.equal(app.el("chkByokRemember").checked, true);
  assert.equal(app.el("cfgByokKey").type, "password", "the key opens hidden");
  await app.el("btnByokShow")._fire("click");
  assert.equal(app.el("cfgByokKey").type, "text");
  await app.el("btnByokShow")._fire("click");
  assert.equal(app.el("cfgByokKey").type, "password");
  await app.el("btnByokClear")._fire("click");
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.el("cfgByokKey").value, "");
  // Saving with an empty field leaves no key.
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  app.run("openSettingsModal()");
  app.el("cfgByokKey").value = "";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.run("loadAiKey()"), null);
});

test("both sign-out buttons ask first: 아니오 changes nothing, 예 signs out and clears the key (T131)", async () => {
  for (const btn of ["btnProfileLogout", "btnSettingsLogout"]) {
    const app = await loadReady({ routes: { "/api/scenarios": () => ({ status: 500, body: {} }), "/api/state": () => STATE_ONLINE(null) } });
    app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`);
    await app.el(btn)._fire("click");
    assert.equal(app.el("modalLogoutConfirm").hidden, false, `${btn}: asks`);
    assert.equal(app.authState.authenticated, true, `${btn}: still signed in while asking`);
    await app.el("btnLogoutNo")._fire("click");
    assert.equal(app.el("modalLogoutConfirm").hidden, true);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(app.authState.authenticated, true, `${btn}: 아니오 keeps the sign-in`);
    assert.equal(app.json("loadAiKey()").key, KEY, `${btn}: 아니오 keeps the key`);
    await app.el(btn)._fire("click");
    await app.el("btnLogoutYes")._fire("click");
    await new Promise(r => setTimeout(r, 20));
    assert.equal(app.el("modalLogoutConfirm").hidden, true);
    assert.equal(app.authState.authenticated, false, `${btn}: 예 signs out`);
    assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null, `${btn}: 예 clears the key`);
  }
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  assert.match(html, /data-i18n="logout_confirm_text">로그아웃 하시겠습니까\?</);
  // The question sits after the profile and settings dialogs, so it shows above them.
  assert.ok(html.indexOf('id="modalLogoutConfirm"') > html.indexOf('id="modalProfile"'));
  assert.ok(html.indexOf('id="modalLogoutConfirm"') > html.indexOf('id="modalSettings"'));
});

test("signing out clears the key from this browser", async () => {
  const app = await loadReady({ routes: { "/api/scenarios": () => ({ status: 500, body: {} }), "/api/state": () => STATE_ONLINE(null) } });
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`);
  await app.run("signOut()");
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
});

test("text shown from the server never carries the key", async () => {
  const app = await loadReady();
  assert.equal(app.run(`scrubAiKey("bad key ${KEY} rejected", ${JSON.stringify(KEY)})`), "bad key •••• rejected");
});

test("page: hidden key field, official key pages, both languages complete", async () => {
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const input = html.match(/<input[^>]*id="cfgByokKey"[^>]*>/)[0];
  assert.match(input, /type="password"/);
  assert.match(input, /autocomplete="off"/);
  assert.match(html, /id="byokKeyLink"[^>]*rel="noopener noreferrer"/);
  const app = await loadReady();
  const info = app.json("AI_KEY_PROVIDER_INFO");
  assert.deepEqual(Object.fromEntries(Object.entries(info).map(([k, v]) => [k, new URL(v.url).host])), {
    gemini: "aistudio.google.com", claude: "platform.claude.com", openai: "platform.openai.com", deepseek: "platform.deepseek.com"
  });
  for (const v of Object.values(info)) assert.equal(new URL(v.url).protocol, "https:");
  const src = fs.readFileSync(path.join(CLIENT_DIR, "js", "ai-key.js"), "utf8") + fs.readFileSync(path.join(CLIENT_DIR, "js", "settings.js"), "utf8");
  const used = new Set([...src.matchAll(/\bt\("([a-z0-9_]+)"/g)].map(m => m[1]));
  for (const p of ["gemini", "claude", "openai", "deepseek"]) used.add(`ai_key_help_${p}`);
  for (const k of ["ai_quality_high_desc_byok", "ai_quality_high_desc_trial", "ai_quality_none_desc_online", "ai_source_high", "ai_source_low"]) used.add(k);
  for (const m of Object.values(app.json("AI_KEY_CHECK_MESSAGES"))) used.add(m[0]);
  for (const k of [...html.matchAll(/data-i18n="((?:ai_key|ai_trial|login_required|settings_ai_quality|logout_confirm)[a-z0-9_]*)"/g)].map(m => m[1])) used.add(k);
  for (const lang of ["ko", "en"]) {
    const dict = app.json(`I18N[${JSON.stringify(lang)}]`);
    for (const k of used) assert.ok(dict[k], `${lang}: ${k} missing`);
  }
});

// --- T110 ---

test("T107 failure codes: builtin_byok_* and builtin_ai_failed with aiSourceReason name the reason", async () => {
  const app = await loadReady();
  const outcome = d => app.run(`noteMissionAiResult("s1", ${JSON.stringify(d)})`);
  const text = d => app.run(`describeKeyFailure(${JSON.stringify(d)})`);
  const cases = [
    [{ aiSource: "builtin_byok_invalid_key", aiSourceReason: "invalid_key" }, /키가 맞지 않습니다/],
    [{ aiSource: "builtin_byok_invalid_key" }, /키가 맞지 않습니다/],
    [{ aiSource: "builtin_byok_quota", aiSourceReason: "quota" }, /크레딧/],
    [{ aiSource: "builtin_byok_model_missing", aiSourceReason: "model_missing" }, /모델/],
    [{ aiSource: "builtin_ai_failed", aiSourceReason: "network" }, /AI 회사에 연결하지/],
    [{ aiSource: "builtin_ai_failed", aiSourceReason: "error" }, /오류를 돌려줬습니다/]
  ];
  for (const [d, re] of cases) {
    assert.equal(outcome(d), "key_failed", JSON.stringify(d));
    assert.match(text(d), re, JSON.stringify(d));
  }
  // Not an own-key failure: no reason (server AI failed, trial used, a success with a stray reason).
  assert.equal(outcome({ aiSource: "builtin_ai_failed", aiSourceReason: null }), "");
  assert.equal(outcome({ aiSource: "builtin_daily_limit" }), "");
  assert.equal(outcome({ aiSource: "byok", aiSourceReason: "quota" }), "");
});

test("connection check: T107's error, missing_key (400) and too_many (429) are named", async () => {
  let reply;
  const app = await loadReady({ routes: { "/api/ai/check-key": () => reply } });
  app.run("openSettingsModal()");
  app.el("cfgByokKey").value = KEY;
  for (const [r, re] of [
    [{ status: 200, body: { ok: false, result: "error" } }, /오류를 돌려줬습니다/],
    [{ status: 400, body: { ok: false, result: "missing_key" } }, /키를 먼저 입력/],
    [{ status: 429, body: { ok: false, result: "too_many" } }, /너무 자주/]
  ]) {
    reply = r;
    await app.el("btnByokCheck")._fire("click");
    assert.match(app.el("byokCheckResult").textContent, re);
  }
});

test("while the mode is unknown, no key is shown or sent", async () => {
  const app = await loadReady();
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  app.authState.modeSource = "";
  assert.equal(app.run("getServerModeNow()"), "unknown");
  assert.deepEqual(app.json("getByokRequestHeaders()"), {});
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldByok").hidden, true);
  assert.equal(app.el("fieldAiQuality").hidden, true);
  // The key is not deleted for that; once online is known it is used again.
  app.authState.modeSource = "config";
  assert.equal(app.json("getByokRequestHeaders()")["X-AI-Key"], KEY);
});

test("a guest sees no key section and cannot keep a key", async () => {
  const app = await loadReady({ signedIn: false });
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldByok").hidden, true);
  assert.equal(app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`), false);
});

test("the key belongs to the account that saved it: another account or none deletes it", async () => {
  const app = await loadReady();
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`);
  assert.equal(JSON.parse(app.local.getItem("sc_infinity_ai_key_v1")).owner, "acct:user-1");
  // Not known yet (start-up): not sent, not deleted.
  app.authState.initialized = false;
  assert.equal(app.run("loadAiKey()"), null);
  assert.ok(app.local.getItem("sc_infinity_ai_key_v1"));
  app.authState.initialized = true;
  assert.equal(app.json("loadAiKey()").key, KEY);
  // Another account signs in: the key is gone from storage, not just hidden.
  app.authState.user = { authenticated: true, userId: "user-2" };
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
});

test("signed out elsewhere or expired (the auth state says no account): key and continue-answer go", async () => {
  const app = await loadReady();
  app.run(`saveAiKey("openai", "sk-proj-0123456789", false)`);
  app.run("dismissTrialPrompt()");
  assert.equal(app.run("isTrialPromptDismissed()"), true);
  app.authState.authenticated = false;
  app.authState.user = null;
  // refreshMe() notifies every listener, as it does after an expired sign-in.
  await app.run("AuthClient.refreshMe()");
  assert.equal(app.session.getItem("sc_infinity_ai_key_v1"), null);
  assert.equal(app.session.getItem("sc_infinity_trial_used_dismissed"), null);
  app.authState.authenticated = true;
  app.authState.user = { authenticated: true, userId: "user-1" };
  assert.equal(app.run("isTrialPromptDismissed()"), false);
});

test("the continue-answer is per account too", async () => {
  const app = await loadReady();
  app.run("dismissTrialPrompt()");
  app.authState.user = { authenticated: true, userId: "user-2" };
  assert.equal(app.run("isTrialPromptDismissed()"), false);
  assert.equal(app.session.getItem("sc_infinity_trial_used_dismissed"), null);
});

test("a key kept before T110 (no owner) is dropped", async () => {
  const app = await loadReady();
  app.local.setItem("sc_infinity_ai_key_v1", JSON.stringify({ provider: "gemini", key: KEY }));
  assert.equal(app.run("loadAiKey()"), null);
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
});

test("a sign-in change in another tab makes this tab ask again and reload the account", async () => {
  let meReply = { ok: true, authenticated: false };
  const app = await loadReady({ routes: { "/api/auth/me": () => ({ status: 200, body: meReply }) } });
  meReply = { ok: true, authenticated: true, user: { authenticated: true, userId: "user-9" } };
  const handlers = app.winListeners.storage || [];
  assert.ok(handlers.length >= 1, "a storage listener is installed");
  const before = app.calls.length;
  app.local.setItem("sc_infinity_auth_token_v1", "token-from-other-tab");
  for (const fn of handlers) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 30));
  const after = app.calls.slice(before).map(c => c.url);
  assert.ok(after.includes("/api/auth/me"), after.join());
  assert.ok(after.some(u => u.startsWith("/api/scenarios")), "campaigns reloaded for the new account");
  const me = app.calls.slice(before).find(c => c.url === "/api/auth/me");
  assert.equal(me.opts.headers.Authorization, "Bearer token-from-other-tab");
  // Other keys do not trigger it.
  const n = app.calls.length;
  for (const fn of handlers) fn({ key: "something_else" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(app.calls.length, n);
});

test("a 401 login_required asks the server again who is signed in", async () => {
  const app = await loadReady();
  const before = app.calls.length;
  app.run("openLoginRequiredModal()");
  await new Promise(r => setTimeout(r, 10));
  assert.ok(app.calls.slice(before).some(c => c.url === "/api/auth/me"));
});

test("page CSP: only this site's scripts and connections, set before anything loads", () => {
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, "CSP meta present");
  const policy = Object.fromEntries(m[1].split(";").map(p => p.trim()).filter(Boolean).map(p => { const [k, ...v] = p.split(/\s+/); return [k, v]; }));
  assert.deepEqual(policy["script-src"], ["'self'"]);
  assert.deepEqual(policy["connect-src"], ["'self'", "https://*.supabase.co"], "this site, and Supabase Auth for the token refresh (T112)");
  assert.deepEqual(policy["object-src"], ["'none'"]);
  assert.deepEqual(policy["base-uri"], ["'self'"]);
  assert.ok(!m[1].includes("unsafe-eval"));
  const cspAt = html.indexOf("Content-Security-Policy");
  for (const tag of ["<link", "<script", "<style"]) {
    const at = html.indexOf(tag);
    assert.ok(at === -1 || at > cspAt, `${tag} comes after the CSP`);
  }
  // Nothing inline that script-src 'self' would block.
  assert.equal([...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)].length, 0, "no inline <script>");
  assert.doesNotMatch(html, /\son[a-z]+\s*=\s*"/i, "no inline event handlers");
  const js = fs.readdirSync(path.join(CLIENT_DIR, "js")).map(f => fs.readFileSync(path.join(CLIENT_DIR, "js", f), "utf8")).join("\n");
  assert.doesNotMatch(js, /\beval\(|new Function\(|javascript:/);
});

test("trial.unknown (count unreadable, T106 review) shows as unavailable, not used up, and asks nothing", async () => {
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE({ total: 3, used: 0, remaining: 0, unknown: true }), "/api/scenarios": () => ({ status: 500, body: {} }) } });
  await app.run("syncState()");
  assert.equal(app.el("profileAiStatusText").textContent, "높은 성능 AI 미션 체험 잔여 횟수: 지금 확인할 수 없음");
  assert.equal(app.el("profileAiStatusText").dataset.kind, "unknown");
  assert.equal(app.el("settingsAiStatus").hidden, false);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalTrialUsed").hidden, false);
  assert.equal(app.run(`aiSourceLabel("builtin_unavailable")`), "낮은 성능 AI 미션 생성");
  app.run(`applyLanguage("en")`);
  assert.equal(app.el("profileAiStatusText").textContent, "High-performance AI mission trials left: can't check right now");
});

test("a token renewed in another tab for the same account is taken quietly (no reload)", async () => {
  const me = { ok: true, authenticated: true, user: { authenticated: true, userId: "user-1" } };
  const app = await loadReady({ routes: { "/api/auth/me": () => ({ status: 200, body: me }) } });
  app.local.setItem("sc_infinity_auth_token_v1", "first-token");
  for (const fn of app.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 30));
  const before = app.calls.length;
  app.local.setItem("sc_infinity_auth_token_v1", "renewed-token");
  for (const fn of app.winListeners.storage) fn({ key: "sc_infinity_auth_token_v1" });
  await new Promise(r => setTimeout(r, 30));
  const urls = app.calls.slice(before).map(c => c.url);
  assert.ok(urls.includes("/api/auth/me"));
  assert.equal(urls.some(u => u.startsWith("/api/scenarios")), false, "same account: campaigns not reloaded");
  assert.equal(app.run("AuthClient.getAuthHeaders().Authorization"), "Bearer renewed-token");
});
