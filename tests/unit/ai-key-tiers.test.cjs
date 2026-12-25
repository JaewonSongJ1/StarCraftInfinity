// The player's own API key and today's AI missions (T108, three tiers since T164 / server T163):
//  - the key is kept in this tab (sessionStorage) by default, on this device (localStorage) only when
//    asked, in one place at a time, and is cleared by "clear key" and by signing out;
//  - it is sent only as X-AI-Provider / X-AI-Key / X-AI-Quality: high (never X-AI-BaseUrl), only with
//    the tier "높음", only on requests that make AI calls, never in a URL or a log line; "낮음" sends
//    X-AI-Quality: low alone and "없음" X-AI-Quality: none alone; the local build (T171) sends the same key
//    headers with "높음" and nothing else (its server keeps the tier), and keeps the key as "local";
//  - with "낮음" today's count from /api/state (ai.serverAi) and from each mission is shown in the profile
//    and the settings account ("오늘 남은 AI 미션 7/10"), with "높음" "유저 AI 연결됨"; today's missions
//    used up, or the server's AI limit reached, asks before the next mission ([본인 키 연결] /
//    [AI 없이 계속]) with a sentence for each reason;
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

const STATE_ONLINE = serverAi => ({ status: 200, body: { ok: true, mapsDirExists: null, ai: { available: true, provider: "gemini", ...(serverAi ? { serverAi } : {}) } } });
const QUOTA = (remaining, extra = {}) => ({ available: true, dailyLimit: 10, usedToday: 10 - remaining, remaining, budgetExhausted: false, unknown: false, ...extra });
const setTier = (app, tier) => app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: ${JSON.stringify(tier)} }))`);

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

test("only 높음 with a kept key sends the key, with quality high and no base URL (T164)", async () => {
  const app = await loadReady();
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Quality": "low" }, "the default 낮음: the server's AI, no key");
  app.run(`saveAiKey("deepseek", "sk-deepseek-0123456789", false)`);
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Quality": "low" }, "낮음 does not send a kept key");
  setTier(app, "high");
  const ai = app.json("getAiApiJsonHeaders()");
  assert.equal(ai["X-AI-Provider"], "deepseek");
  assert.equal(ai["X-AI-Key"], "sk-deepseek-0123456789");
  assert.equal(ai["X-AI-Quality"], "high");
  assert.equal("X-AI-BaseUrl" in ai, false);
  assert.equal("X-AI-Model" in ai, false);
  const plain = app.json("getApiJsonHeaders()");
  assert.equal(Object.keys(plain).some(k => k.startsWith("X-AI-")), false, "non-AI JSON requests do not carry the key");
  setTier(app, "none");
  const none = app.json("getAiApiJsonHeaders()");
  assert.equal(none["X-AI-Quality"], "none", "없음 asks the server for no AI");
  assert.equal("X-AI-Key" in none || "X-AI-Provider" in none, false, "and the key is not sent then");
  // 높음 whose key is gone asks for 낮음, as the server would read it (T163 1).
  setTier(app, "high");
  app.run("clearAiKey()");
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Quality": "low" });
  assert.equal(app.run("getEffectiveAiQuality()"), "low");
});

test("없음 sends X-AI-Quality: none alone and asks nothing with today's missions used up; the local build sends nothing", async () => {
  const app = await loadReady();
  setTier(app, "none");
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Quality": "none" });
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(0))})`);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalAiLimit").hidden, false, "no question: the mission is made without AI anyway");
  // The local build sends nothing: its server keeps the tier and the key itself.
  const local = await loadReady({ online: false });
  for (const tier of ["none", "low", "high"]) {
    setTier(local, tier);
    assert.deepEqual(local.json("getByokRequestHeaders()"), {}, tier);
  }
});

test("the local build sends a key kept here only with 높음, as the same headers (T171)", async () => {
  const app = await loadReady({ online: false });
  assert.equal(app.run("isAiKeyModeAvailable()"), true);
  assert.equal(app.run("isOnlineAiKeyMode()"), false);
  assert.equal(app.run("getAiKeyAccount()"), "local", "no sign-in: the key belongs to this local build");
  assert.equal(app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`), true);
  assert.equal(JSON.parse(app.local.getItem("sc_infinity_ai_key_v1")).owner, "local");
  for (const tier of ["none", "low"]) {
    app.run(`serverAiInfo.quality = ${JSON.stringify(tier)}`);
    assert.deepEqual(app.json("getByokRequestHeaders()"), {}, tier);
  }
  app.run(`serverAiInfo.quality = "high"`);
  assert.deepEqual(app.json("getByokRequestHeaders()"), { "X-AI-Provider": "gemini", "X-AI-Key": KEY, "X-AI-Quality": "high" });
  assert.equal(app.run("getAiStatusText()"), "", "the online status lines stay online");
  // A key kept for an online account is not used here, and the reverse.
  app.local.setItem("sc_infinity_ai_key_v1", JSON.stringify({ provider: "gemini", key: KEY, owner: "acct:user-1" }));
  assert.deepEqual(app.json("getByokRequestHeaders()"), {});
  assert.equal(app.local.getItem("sc_infinity_ai_key_v1"), null);
  const online = await loadReady();
  online.local.setItem("sc_infinity_ai_key_v1", JSON.stringify({ provider: "gemini", key: KEY, owner: "local" }));
  setTier(online, "high");
  assert.equal("X-AI-Key" in online.json("getByokRequestHeaders()"), false);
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

test("today's count shows the same in the profile and the settings account with 낮음, the key with 높음 (T164)", async () => {
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE(QUOTA(7)), "/api/scenarios": () => ({ status: 500, body: {} }) } });
  await app.run("syncState()");
  for (const p of ["profile", "settings"]) {
    assert.equal(app.el(`${p}AiStatus`).hidden, false, p);
    assert.equal(app.el(`${p}AiStatusText`).textContent, "오늘 남은 AI 미션 7/10", p);
    assert.equal(app.el(`${p}AiStatusText`).dataset.kind, "left", p);
  }
  // A kept key with 낮음 is not used: still today's count.
  app.run(`saveAiKey("openai", "sk-proj-0123456789", false)`);
  app.run("renderAiStatus()");
  assert.equal(app.el("profileAiStatusText").textContent, "오늘 남은 AI 미션 7/10");
  setTier(app, "high");
  app.run("renderAiStatus()");
  for (const p of ["profile", "settings"]) {
    assert.equal(app.el(`${p}AiStatusText`).textContent, "유저 AI 연결됨", p);
    assert.equal(app.el(`${p}AiStatusText`).dataset.kind, "key", p);
  }
  // 높음 whose key is gone makes 낮음 missions: the count again.
  app.run("clearAiKey()");
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(0))})`);
  assert.equal(app.el("profileAiStatusText").textContent, "오늘 남은 AI 미션 0/10");
  assert.equal(app.el("profileAiStatusText").dataset.kind, "used-up");
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(4, { budgetExhausted: true }))})`);
  assert.equal(app.el("profileAiStatusText").textContent, "오늘 서버 AI 한도에 닿음");
  assert.equal(app.el("profileAiStatusText").dataset.kind, "used-up");
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(3))})`);
  app.run(`applyLanguage("en")`);
  assert.equal(app.el("settingsAiStatusText").textContent, "AI missions left today: 3/10");
  // 없음: nothing to count.
  setTier(app, "none");
  app.run("renderAiStatus()");
  assert.equal(app.el("profileAiStatus").hidden, true);
  // The server gives its own number.
  setTier(app, "low");
  app.run(`applyServerAiQuota({ available: true, dailyLimit: 5, usedToday: 1, remaining: 4 })`);
  app.run(`applyLanguage("ko")`);
  assert.equal(app.el("profileAiStatusText").textContent, "오늘 남은 AI 미션 4/5");
});

test("no screen text, i18n entry or page element says 체험 or trial any more (T164)", async () => {
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  assert.doesNotMatch(html, /체험|trial/i);
  assert.doesNotMatch(html, /성능 AI/);
  const app = await loadReady();
  for (const lang of ["ko", "en"]) {
    const dict = app.json(`I18N[${JSON.stringify(lang)}]`);
    for (const [k, v] of Object.entries(dict)) {
      assert.doesNotMatch(k, /trial/, `${lang}: ${k}`);
      assert.doesNotMatch(String(v), /체험|trial|성능 AI|performance AI/i, `${lang}: ${k}`);
    }
  }
  const js = fs.readdirSync(path.join(CLIENT_DIR, "js")).map(f => fs.readFileSync(path.join(CLIENT_DIR, "js", f), "utf8")).join("\n");
  assert.doesNotMatch(js.replace(/industrial/gi, ""), /trial|체험/i);
});

test("nothing about today's missions shows for a guest or with the local build", async () => {
  const guest = await loadReady({ signedIn: false, routes: { "/api/state": () => STATE_ONLINE(null) } });
  await guest.run("syncState()");
  guest.run("renderAiStatus()");
  assert.equal(guest.el("profileAiStatus").hidden, true);
  assert.equal(guest.el("settingsAiStatus").hidden, true);
  const local = await loadReady({ online: false, routes: { "/api/state": () => ({ status: 200, body: { ok: true, mapsDirExists: true, settings: {}, ai: { available: true, serverAi: QUOTA(3) } } }) } });
  await local.run("syncState()");
  assert.equal(local.el("profileAiStatus").hidden, true);
  assert.equal(local.el("settingsAiStatus").hidden, true);
  // A server without its own AI says nothing about a count either.
  const noAi = await loadReady({ routes: { "/api/state": () => STATE_ONLINE(QUOTA(10, { available: false })) } });
  await noAi.run("syncState()");
  assert.equal(noAi.el("profileAiStatus").hidden, true);
});

test("a later /api/state without serverAi (signed out) clears the count", async () => {
  let quota = QUOTA(10);
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE(quota) } });
  await app.run("syncState()");
  assert.equal(app.json("serverAiQuota").remaining, 10);
  quota = null;
  await app.run("syncState()");
  assert.equal(app.run("serverAiQuota"), null);
});

test("serverAi numbers are checked before use", async () => {
  const app = await loadReady();
  assert.equal(app.run("parseServerAiQuota(null)"), null);
  assert.equal(app.run(`parseServerAiQuota({ dailyLimit: "x" })`), null);
  assert.equal(app.run(`parseServerAiQuota({ dailyLimit: 10 })`), null, "neither remaining nor usedToday");
  assert.deepEqual(app.json(`parseServerAiQuota({ dailyLimit: 10, usedToday: 3 })`),
    { available: true, dailyLimit: 10, usedToday: 3, remaining: 7, budgetExhausted: false, unknown: false });
  assert.deepEqual(app.json(`parseServerAiQuota({ available: false, dailyLimit: 10, usedToday: 12, remaining: -2, budgetExhausted: true, unknown: true })`),
    { available: false, dailyLimit: 10, usedToday: 12, remaining: 0, budgetExhausted: true, unknown: true });
});

test("with today's missions used up the next 낮음 mission asks first; continue goes on and is not asked again this tab", async () => {
  const app = await loadReady();
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(0))})`);
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  assert.equal(app.el("modalAiLimit").hidden, false);
  assert.equal(app.el("aiLimitTitle").textContent, "오늘의 AI 미션 10개를 모두 썼습니다");
  assert.match(app.el("aiLimitText").textContent, /한국 시간 0시에 다시 채워집니다/);
  assert.equal(app.el("btnAiLimitContinue").textContent, "AI 없이 계속");
  assert.equal(app.el("btnAiLimitCancel").hidden, false);
  await app.el("btnAiLimitContinue")._fire("click");
  assert.equal(await pending, true);
  assert.equal(app.el("modalAiLimit").hidden, true);
  assert.equal(await app.run("confirmAiForNextMission()"), true, "not asked twice in one tab");
});

test("the server's AI limit asks with its own sentence, even with missions left (T164)", async () => {
  const app = await loadReady();
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(6, { budgetExhausted: true }))})`);
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  assert.equal(app.el("modalAiLimit").hidden, false);
  assert.equal(app.el("aiLimitTitle").textContent, "오늘은 서버 AI를 더 쓸 수 없습니다");
  const text = app.el("aiLimitText").textContent;
  assert.match(text, /비용 한도/);
  assert.match(text, /한국 시간 0시/);
  assert.doesNotMatch(text, /채워집니다/, "not the daily-count sentence");
  await app.el("btnAiLimitCancel")._fire("click");
  assert.equal(await pending, false);
  app.run(`applyLanguage("en")`);
  app.run(`openAiLimitModal("budget", "before")`);
  assert.equal(app.el("aiLimitTitle").textContent, "No more server AI today");
  app.run(`openAiLimitModal("daily_limit", "before")`);
  assert.equal(app.el("aiLimitTitle").textContent, "All 10 AI missions for today used");
  assert.match(app.el("aiLimitText").textContent, /midnight Korea time/);
});

test("본인 키 연결 stops the mission and opens the key settings with 높음 picked", async () => {
  const app = await loadReady();
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(0))})`);
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  await app.el("btnAiLimitKey")._fire("click");
  assert.equal(await pending, false);
  assert.equal(app.el("modalSettings").hidden, false);
  assert.equal(app.el("fieldByok").hidden, false);
  assert.equal(app.el("cfgAiQuality").value, "high");
  // Cancel also stops it, and asks again next time.
  const again = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  await app.el("btnAiLimitCancel")._fire("click");
  assert.equal(await again, false);
});

test("no question while missions remain, with 높음 and a key, or with 없음", async () => {
  const app = await loadReady();
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(2))})`);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  app.run(`applyServerAiQuota(${JSON.stringify(QUOTA(0))})`);
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  setTier(app, "high");
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  setTier(app, "none");
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalAiLimit").hidden, false);
  // A key kept with 낮음 does not help: the server's AI is used up, so it asks.
  setTier(app, "low");
  const pending = app.run("confirmAiForNextMission()");
  await new Promise(r => setImmediate(r));
  assert.equal(app.el("modalAiLimit").hidden, false);
  await app.el("btnAiLimitCancel")._fire("click");
  assert.equal(await pending, false);
});

// The two chips next to "미션이 생성되었습니다" (T131): [what made it] [key or today's count].
const chips = app => [app.el("missionAiChipSource").textContent, app.el("missionAiChipStatus").hidden ? "" : app.el("missionAiChipStatus").textContent];

test("the mission's aiSource is labelled, and a mission made without AI at the limit says so", async () => {
  const app = await loadReady();
  app.run(`activeScenarioId = "s1"`);
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "server", serverAi: ${JSON.stringify(QUOTA(6))} })`), "");
  assert.equal(app.el("missionAiSource").hidden, false);
  assert.deepEqual(chips(app), ["AI 낮음으로 생성", "오늘 남은 AI 미션 6/10"]);
  assert.equal(app.json("serverAiQuota").remaining, 6);
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "builtin_daily_limit", serverAi: ${JSON.stringify(QUOTA(0))} })`), "daily_limit");
  assert.deepEqual(chips(app), ["AI 없이 생성", "오늘 남은 AI 미션 0/10"]);
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "builtin_budget" })`), "budget");
  assert.equal(app.run(`noteMissionAiResult("s1", { aiSource: "builtin_byok_error", aiSourceReason: "quota" })`), "key_failed");
  assert.match(app.run(`describeKeyFailure({ aiSource: "builtin_byok_quota", aiSourceReason: "quota" })`), /크레딧이나 사용 한도/);
  assert.match(app.run(`describeKeyFailure({ aiSource: "builtin_byok_quota", aiSourceReason: "quota" })`), /AI 없이 만들었습니다/);
  // After the fact: the reason, "이번 미션은 AI 없이 만들었습니다", and nothing to cancel.
  app.run(`announceMissionAiResult("s1", { aiSource: "builtin_daily_limit" })`);
  assert.equal(app.el("modalAiLimit").hidden, false);
  assert.equal(app.el("btnAiLimitCancel").hidden, true, "after the fact there is nothing to cancel");
  assert.equal(app.el("btnAiLimitContinue").textContent, "확인");
  assert.match(app.el("aiLimitText").textContent, /^이번 미션은 AI 없이 만들었습니다\. 한국 시간 0시에 다시 채워집니다/);
  await app.el("btnAiLimitContinue")._fire("click");
  // Acknowledged: the same reason is not shown again this tab, the other one still is.
  app.run(`announceMissionAiResult("s1", { aiSource: "builtin_daily_limit" })`);
  assert.equal(app.el("modalAiLimit").hidden, true);
  app.run(`announceMissionAiResult("s1", { aiSource: "builtin_budget" })`);
  assert.equal(app.el("modalAiLimit").hidden, false);
  assert.equal(app.el("aiLimitTitle").textContent, "오늘은 서버 AI를 더 쓸 수 없습니다");
  assert.deepEqual(JSON.parse(app.session.getItem("sc_infinity_ai_limit_dismissed")), { owner: "acct:user-1", reasons: ["daily_limit"] });
});

test("the last of today's missions says when they come back", async () => {
  const app = await loadReady();
  app.run("globalThis.__toasts = []; toast = m => globalThis.__toasts.push(m)");
  app.run(`announceMissionAiResult("s1", { aiSource: "server", serverAi: ${JSON.stringify(QUOTA(0))} })`);
  assert.deepEqual(app.json("globalThis.__toasts"), ["오늘의 AI 미션을 모두 썼습니다. 한국 시간 0시에 다시 채워집니다."]);
  assert.notEqual(app.el("modalAiLimit").hidden, false, "made with AI: no dialog");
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

test("the four situations: chips follow what the server says made the mission (T164)", async () => {
  // 1) 낮음, made by the server's AI
  const a = await loadReady();
  a.run(`activeScenarioId = "s1"`);
  a.run(`noteMissionAiResult("s1", { aiSource: "server", serverAi: ${JSON.stringify(QUOTA(8))} })`);
  assert.deepEqual(chips(a), ["AI 낮음으로 생성", "오늘 남은 AI 미션 8/10"]);
  assert.equal(a.el("missionAiChipSource").dataset.tier, "low");
  // 2) 높음, made with the player's key
  const b = await loadReady();
  b.run(`activeScenarioId = "s1"`);
  b.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  setTier(b, "high");
  b.run(`noteMissionAiResult("s1", { aiSource: "byok", serverAi: ${JSON.stringify(QUOTA(8))} })`);
  assert.deepEqual(chips(b), ["AI 높음으로 생성", "유저 AI 연결됨"]);
  assert.equal(b.el("missionAiChipSource").dataset.tier, "high");
  // 3) 낮음 with today's missions used up
  const c = await loadReady();
  c.run(`activeScenarioId = "s1"`);
  c.run(`noteMissionAiResult("s1", { aiSource: "builtin_daily_limit", serverAi: ${JSON.stringify(QUOTA(0))} })`);
  assert.deepEqual(chips(c), ["AI 없이 생성", "오늘 남은 AI 미션 0/10"]);
  assert.equal(c.el("missionAiChipSource").dataset.tier, "none");
  // 4) 없음, with a key kept
  const d = await loadReady();
  d.run(`activeScenarioId = "s1"`);
  d.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  setTier(d, "none");
  d.run(`noteMissionAiResult("s1", { aiSource: "builtin_quality_none", serverAi: ${JSON.stringify(QUOTA(8))} })`);
  assert.deepEqual(chips(d), ["AI 없이 생성", ""]);
  assert.equal(d.el("missionAiChipStatus").hidden, true);
  // A key whose AI call failed is not shown as AI made.
  b.run(`noteMissionAiResult("s1", { aiSource: "builtin_ai_failed", aiSourceReason: "quota" })`);
  assert.deepEqual(chips(b), ["AI 없이 생성", "유저 AI 연결됨"]);
  // English
  c.run(`applyLanguage("en")`);
  c.run("renderMissionAiSource()");
  assert.deepEqual(chips(c), ["Made without AI", "AI missions left today: 0/10"]);
});

test("server aiSource names (T163 5) map to the three labels", async () => {
  const app = await loadReady();
  // The chip beside "미션이 생성되었습니다" says what made the mission.
  const label = s => {
    app.run(`activeScenarioId = "s1"; delete lastAiSourceByScenario.s1; noteMissionAiResult("s1", { aiSource: ${JSON.stringify(s)} })`);
    return app.el("missionAiSource").hidden ? "" : app.el("missionAiChipSource").textContent;
  };
  assert.equal(label("byok"), "AI 높음으로 생성");
  assert.equal(label("server"), "AI 낮음으로 생성");
  assert.equal(label("local"), "", "the local build's own AI is not labelled");
  for (const s of ["builtin_quality_none", "builtin_login_required", "builtin_daily_limit", "builtin_budget", "builtin_unavailable", "builtin_ai_failed"]) {
    assert.equal(label(s), "AI 없이 생성", s);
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

// The key section opens with "높음" picked (T171).
async function openWithHigh(app) {
  app.run("openSettingsModal()");
  app.el("cfgAiQuality").value = "high";
  await app.el("cfgAiQuality")._fire("change");
  assert.equal(app.el("fieldByok").hidden, false);
}

test("an empty or malformed key is not checked or saved, and keeps the dialog open", async () => {
  const app = await loadReady({ routes: { "/api/settings": () => ({ status: 200, body: { ok: true } }) } });
  await openWithHigh(app);
  app.el("cfgByokKey").value = "";
  await app.el("btnByokCheck")._fire("click");
  assert.match(app.el("byokCheckResult").textContent, /먼저 입력/);
  app.el("cfgByokKey").value = "has a space";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, false);
  assert.match(app.el("byokCheckResult").textContent, /모양이 올바르지/);
  assert.equal(app.calls.filter(c => c.url === "/api/settings").length, 0);
});

test("save keeps the key where asked; another tier keeps it; clear-key acts at once", async () => {
  const app = await loadReady({ routes: { "/api/settings": () => ({ status: 200, body: { ok: true } }) } });
  await openWithHigh(app);
  app.el("cfgByokProvider").value = "claude";
  app.el("cfgByokKey").value = "  sk-ant-api03-abcdefgh  ";
  app.el("chkByokRemember").checked = true;
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, true);
  assert.deepEqual(app.json("loadAiKey()"), { provider: "claude", key: "sk-ant-api03-abcdefgh", remember: true });
  assert.equal(app.calls.some(c => c.url === "/api/settings"), false, "online the settings are not posted (T173)");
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
  // 높음 with an empty field is not saved; 낮음 hides the section and keeps the kept key (T171).
  app.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, false)`);
  await openWithHigh(app);
  app.el("cfgByokKey").value = "";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, false);
  assert.equal(app.json("loadAiKey()").key, KEY);
  app.el("cfgAiQuality").value = "low";
  await app.el("cfgAiQuality")._fire("change");
  assert.equal(app.el("fieldByok").hidden, true);
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, true);
  assert.equal(app.json("loadAiKey()").key, KEY);
});

// T173: online the settings live in this browser; POST /api/settings there did nothing but answer 401
// without the sign-in headers. Online (guest or signed in) it is not sent and the player sees "saved";
// the local build still posts it, without the AI key.
test("settings save: online nothing is posted and 'saved' shows, for a guest and an account; locally it is posted without the key (T173)", async () => {
  for (const signedIn of [false, true]) {
    const app = await loadReady({ signedIn, routes: { "/api/settings": () => ({ status: 401, body: { ok: false, error: "login_required" } }) } });
    app.run("var __toasts = []; toast = m => __toasts.push(String(m))");
    app.run("openSettingsModal()");
    await app.el("btnSettingsSave")._fire("click");
    assert.equal(app.el("modalSettings").hidden, true, `signedIn=${signedIn}: closed`);
    assert.equal(app.calls.some(c => c.url === "/api/settings"), false, `signedIn=${signedIn}: not posted`);
    assert.deepEqual(app.json("__toasts"), ["환경 설정이 저장되었습니다."], `signedIn=${signedIn}: saved, no error`);
    assert.equal(app.el("modalLoginRequired").hidden === false, false, `signedIn=${signedIn}: no sign-in note`);
  }
  const local = await loadReady({ online: false, routes: { "/api/settings": () => ({ status: 200, body: { ok: true, message: "saved", settings: { aiQuality: "high" } } }) } });
  local.run(`saveAiKey("gemini", ${JSON.stringify(KEY)}, true)`);
  local.run(`serverAiInfo.quality = "high"; serverAiInfo.available = true`);
  local.run("openSettingsModal()");
  local.el("cfgAiQuality").value = "high";
  await local.el("cfgAiQuality")._fire("change");
  await local.el("btnSettingsSave")._fire("click");
  const posts = local.calls.filter(c => c.url === "/api/settings");
  assert.equal(posts.length, 1, "the local build posts its settings");
  assert.equal(JSON.parse(posts[0].opts.body).aiQuality, "high");
  assert.equal(String(posts[0].opts.body).includes(KEY), false, "no key in the body");
  assert.equal(Object.keys(posts[0].opts.headers).some(k => k.startsWith("X-AI-")), false, "no key headers");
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
  for (const tier of ["none", "low", "high"]) {
    used.add(`ai_quality_${tier}_desc`);
    used.add(`ai_source_${tier}`);
    used.add(`ai_quality_${tier}`);
  }
  used.add("ai_quality_low_desc_online");
  for (const m of Object.values(app.json("AI_KEY_CHECK_MESSAGES"))) used.add(m[0]);
  for (const k of [...html.matchAll(/data-i18n="((?:ai_key|ai_limit|ai_quality|login_required|settings_ai_quality|logout_confirm)[a-z0-9_]*)"/g)].map(m => m[1])) used.add(k);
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
  // Not an own-key failure: no reason (server AI failed, a limit, a success with a stray reason).
  assert.equal(outcome({ aiSource: "builtin_ai_failed", aiSourceReason: null }), "");
  assert.equal(outcome({ aiSource: "builtin_daily_limit" }), "daily_limit");
  assert.equal(outcome({ aiSource: "builtin_budget" }), "budget");
  assert.equal(outcome({ aiSource: "byok", aiSourceReason: "quota" }), "");
  assert.equal(outcome({ aiSource: "server", aiSourceReason: "quota" }), "");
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
  // The key is not deleted for that; once online is known it is used again (with 높음).
  app.authState.modeSource = "config";
  setTier(app, "high");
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
  app.run("dismissAiLimitPrompt()");
  assert.equal(app.run("isAiLimitPromptDismissed()"), true);
  assert.equal(app.run(`isAiLimitPromptDismissed("budget")`), false, "each reason on its own");
  app.authState.authenticated = false;
  app.authState.user = null;
  // refreshMe() notifies every listener, as it does after an expired sign-in.
  await app.run("AuthClient.refreshMe()");
  assert.equal(app.session.getItem("sc_infinity_ai_key_v1"), null);
  assert.equal(app.session.getItem("sc_infinity_ai_limit_dismissed"), null);
  app.authState.authenticated = true;
  app.authState.user = { authenticated: true, userId: "user-1" };
  assert.equal(app.run("isAiLimitPromptDismissed()"), false);
});

test("the continue-answer is per account too", async () => {
  const app = await loadReady();
  app.run("dismissAiLimitPrompt()");
  app.authState.user = { authenticated: true, userId: "user-2" };
  assert.equal(app.run("isAiLimitPromptDismissed()"), false);
  assert.equal(app.session.getItem("sc_infinity_ai_limit_dismissed"), null);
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

test("serverAi.unknown (count unreadable) shows as unavailable, not used up, and asks nothing", async () => {
  const app = await loadReady({ routes: { "/api/state": () => STATE_ONLINE(QUOTA(0, { unknown: true })), "/api/scenarios": () => ({ status: 500, body: {} }) } });
  await app.run("syncState()");
  assert.equal(app.el("profileAiStatusText").textContent, "오늘 남은 AI 미션: 지금 확인할 수 없음");
  assert.equal(app.el("profileAiStatusText").dataset.kind, "unknown");
  assert.equal(app.el("settingsAiStatus").hidden, false);
  assert.equal(await app.run("confirmAiForNextMission()"), true);
  assert.notEqual(app.el("modalAiLimit").hidden, false);
  assert.equal(app.run(`aiSourceTier("builtin_unavailable")`), "none");
  app.run(`applyLanguage("en")`);
  assert.equal(app.el("profileAiStatusText").textContent, "AI missions left today: can't check right now");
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
