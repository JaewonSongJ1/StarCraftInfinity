// The AI quality tier in the settings dialog (T103, replaces the T071 thinking level):
//  - three tiers since T164 (server T163): none ("없음"), low ("낮음", default), high ("높음"); anything
//    else, or only an old aiThinkingLevel, is low;
//  - with a local server, filled from its saved aiQuality (/api/state), with the selected
//    tier's description under it (the local "낮음" uses the player's own key: no "서버가 제공");
//  - saved to the local server as aiQuality alone, never with the other AI fields (the server keeps
//    what the request leaves out, T077), not sent at all online, and aiThinkingLevel is no longer written;
//  - a request with the player's own key (BYOK) carries X-AI-Quality: high;
//  - online (T108) it is shown to a signed-in account, without model names, and kept in this browser;
//    "높음" needs a key: picking it without one leads to the key section, and it cannot be saved so.
// Loads the real client scripts (app code included) into a sandbox with a catch-all fake DOM.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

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

// An element that remembers its listeners and the values set on it; everything else is a stub.
function element() {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "_fire") return async type => { for (const fn of listeners[type] || []) await fn({ preventDefault() {}, target: el }); };
      if (k === "dataset") return (t.dataset = t.dataset || {});
      if (k in t) return t[k];
      return base[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return el;
}

// serverEcho: what /api/settings answers about aiQuality ("echo" = the value sent, null = an older
// server that does not know the field).
function loadApp(stateReply, serverEcho = "echo") {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const store = new Map();
  const posts = [];
  const reply = body => ({ ok: true, status: 200, json: async () => body });
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), clear: () => store.clear() },
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://localhost/index.html" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async (url, opts) => {
      if (url === "/api/settings" && opts && opts.method === "POST") {
        const body = JSON.parse(opts.body);
        posts.push(body);
        const settings = { aiModel: "", aiThinkingLevel: "low" };
        if (serverEcho === "echo") settings.aiQuality = body.aiQuality || "high";
        return reply({ ok: true, message: "saved", settings });
      }
      if (url === "/api/state") return reply(stateReply || { ok: false });
      return { ok: false, status: 404, json: async () => ({}) };
    },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  // The mode comes from /api/state alone here, not from the auth config; an account is signed in.
  const auth = sandbox.AuthClient;
  sandbox.AuthClient = new Proxy(auth, { get(t, k) { return k === "getState" ? () => ({ ...t.getState(), modeSource: "", initialized: true, authenticated: true, user: { authenticated: true, userId: "user-1" } }) : t[k]; } });
  const run = code => vm.runInContext(code, sandbox);
  return { run, el: id => sandbox.document.getElementById(id), posts, store };
}

const localState = settings => ({ ok: true, mapsDirExists: true, settings: { aiProvider: "gemini", aiModel: "", ...settings }, ai: { available: true, provider: "gemini" } });
const LOCAL_STATE = localState({ aiQuality: "none" });
const ONLINE_STATE = { ok: true, mapsDirExists: null, settings: { aiProvider: "none", aiModel: "" }, ai: { available: true, provider: "gemini", serverAi: { available: true, dailyLimit: 5, usedToday: 0, remaining: 5 } } };

test("three tiers: none, low and high; anything else and old thinking levels fall back to low (T164)", () => {
  const app = loadApp();
  const norm = v => app.run(`normalizeAiQuality(${JSON.stringify(v)})`);
  for (const v of ["none", "low", "high"]) assert.equal(norm(v), v);
  assert.equal(norm(" NONE "), "none");
  assert.equal(norm(" LOW "), "low");
  for (const v of ["", null, undefined, "medium", "maximum"]) assert.equal(norm(v), "low", String(v));
  assert.equal(app.run("DEFAULT_AI_QUALITY"), "low");
});

test("only a request with the player's own key carries X-AI-Quality", () => {
  const app = loadApp();
  assert.deepEqual(JSON.parse(app.run("JSON.stringify(getByokRequestHeaders())")), {});
  const headers = JSON.parse(app.run("JSON.stringify(getApiJsonHeaders())"));
  assert.equal("X-AI-Quality" in headers, false);
  assert.equal("X-AI-Thinking" in headers, false);
  const byok = () => JSON.parse(app.run(`JSON.stringify(withByokQualityHeader({ "X-AI-Provider": "gemini", "X-AI-Key": "k" }))`));
  assert.equal(byok()["X-AI-Quality"], "high");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiThinkingLevel: "low" }))`);
  assert.equal(byok()["X-AI-Quality"], "high", "an old thinking level alone counts as high");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "low" }))`);
  assert.equal(byok()["X-AI-Quality"], "high", "a request with the key always asks for high");
  assert.equal(byok()["X-AI-Key"], "k");
  assert.equal("X-AI-Thinking" in byok(), false);
});

test("with a local server the dialog shows the saved tier and its description", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  assert.equal(app.run("serverStateMode"), "local");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldAiQuality").hidden, false);
  assert.equal(app.el("cfgAiQuality").value, "none");
  assert.match(String(app.el("aiQualityDesc").textContent), /AI 없이/);
  // Picking another tier swaps the description.
  app.el("cfgAiQuality").value = "high";
  await app.el("cfgAiQuality")._fire("change");
  assert.match(String(app.el("aiQualityDesc").textContent), /gemini-4-helium/);
  assert.match(String(app.el("aiQualityDesc").textContent), /gemini-3\.5-flash-lite/);
  app.el("cfgAiQuality").value = "low";
  await app.el("cfgAiQuality")._fire("change");
  const low = String(app.el("aiQualityDesc").textContent);
  assert.match(low, /gemini-3\.5-flash-lite/);
  assert.doesNotMatch(low, /helium/);
  assert.match(low, /본인 키/, "the local 낮음 uses the player's own key");
  assert.doesNotMatch(low, /서버가 제공/, "nothing is provided by a server here");
  app.el("cfgAiQuality").value = "none";
  await app.el("cfgAiQuality")._fire("change");
  assert.match(String(app.el("aiQualityDesc").textContent), /내장 대본/);
});

test("a local server that kept low shows low", async () => {
  const app = loadApp(localState({ aiQuality: "low" }));
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "low");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "low" }))`);
  assert.equal(app.run("getSavedAiQuality()"), "low");
});

test("a server with only the old aiThinkingLevel shows low", async () => {
  const app = loadApp(localState({ aiThinkingLevel: "medium" }));
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "low");
});

test("saving with a local server sends aiQuality and no other AI field (T077 key guard)", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  app.el("cfgAiQuality").value = "none";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  const body = app.posts[0];
  assert.equal(body.aiQuality, "none");
  assert.deepEqual(Object.keys(body).filter(k => k.toLowerCase().startsWith("ai")), ["aiQuality"]);
  assert.ok(body.mapsDir && body.installDir && body.replaysDir);
  assert.equal(app.run("serverAiInfo.quality"), "none");
  const saved = JSON.parse(app.store.get(app.run("SETTINGS_KEY")));
  assert.equal(saved.aiQuality, "none");
  assert.equal("aiThinkingLevel" in saved, false);
  // Reopening the dialog shows the saved tier.
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "none");
});

test("an older server that does not echo aiQuality keeps the choice just made", async () => {
  const app = loadApp(LOCAL_STATE, null);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  app.el("cfgAiQuality").value = "high";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.run("serverAiInfo.quality"), "high");
});

test("after a reload the tier comes back from the server", async () => {
  const app = loadApp(localState({ aiQuality: "none" }));
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiThinkingLevel: "high" }))`);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "none");
  const saved = JSON.parse(app.store.get(app.run("SETTINGS_KEY")));
  assert.equal("aiThinkingLevel" in saved, false, "the old field is dropped when /api/state rewrites the settings");
});

// T108: online the tier sits with the player's own key, names no model, and stays in this browser.
test("online the choice is shown to a signed-in account and is not posted to the server", async () => {
  const app = loadApp(ONLINE_STATE);
  await app.run("syncState()");
  assert.equal(app.run("serverStateMode"), "online");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldByok").hidden, false);
  assert.equal(app.el("fieldAiQuality").hidden, false);
  assert.equal(app.el("cfgAiQuality").value, "low", "the default");
  assert.doesNotMatch(String(app.el("aiQualityDesc").textContent), /gemini/i);
  assert.equal(String(app.el("aiQualityDesc").textContent), "서버가 제공합니다. 하루 5개까지 AI로 만듭니다.", "the server's own number");
  app.el("cfgAiQuality").value = "none";
  await app.el("cfgAiQuality")._fire("change");
  assert.equal(String(app.el("aiQualityDesc").textContent), "AI 없이 내장 대본으로 미션을 만듭니다.");
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  assert.equal("aiQuality" in app.posts[0], false);
  assert.equal("aiThinkingLevel" in app.posts[0], false);
  assert.equal(JSON.parse(app.store.get(app.run("SETTINGS_KEY"))).aiQuality, "none", "kept in this browser");
  assert.deepEqual(JSON.parse(app.run("JSON.stringify(getByokRequestHeaders())")), { "X-AI-Quality": "none" }, "and sent with AI requests");
});

test("online 높음 without a key leads to the key section and cannot be saved; with a key it is kept (T164)", async () => {
  const app = loadApp(ONLINE_STATE);
  // Start-up (the sign-in check) redraws the key section when it ends: let it end first.
  await new Promise(r => setTimeout(r, 30));
  await app.run("syncState()");
  app.run("openSettingsModal()");
  app.el("cfgByokKey").value = "";
  app.el("cfgAiQuality").value = "high";
  let scrolled = 0;
  app.el("fieldByok").scrollIntoView = () => { scrolled++; };
  await app.el("cfgAiQuality")._fire("change");
  assert.equal(scrolled, 1, "picking 높음 without a key goes to the key section");
  assert.equal(String(app.el("aiQualityDesc").textContent), "본인 API 키가 필요합니다. 위 '내 API 키'에 키를 넣어 주세요.");
  assert.equal(app.el("aiQualityDesc").dataset.kind, "warn");
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, false, "not saved");
  assert.equal(app.posts.length, 0);
  assert.equal(String(app.el("byokCheckResult").textContent), "높음은 본인 API 키가 필요합니다. 키를 넣거나 낮음을 골라 주세요.");
  // With a key typed in, 높음 says what it does and is saved with the key.
  app.el("cfgByokKey").value = "AIzaSyTESTKEY-0123456789abcdef";
  app.el("chkByokRemember").checked = true;   // this sandbox has no sessionStorage
  await app.el("cfgByokKey")._fire("input");
  assert.equal(String(app.el("aiQualityDesc").textContent), "연결한 내 API 키로 만듭니다. 미션 브리핑은 고급 모델이 씁니다.");
  assert.equal(app.el("aiQualityDesc").dataset.kind, "");
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.el("modalSettings").hidden, true);
  assert.equal(JSON.parse(app.store.get(app.run("SETTINGS_KEY"))).aiQuality, "high");
  const headers = JSON.parse(app.run("JSON.stringify(getByokRequestHeaders())"));
  assert.equal(headers["X-AI-Quality"], "high");
  assert.equal(headers["X-AI-Key"], "AIzaSyTESTKEY-0123456789abcdef");
  // The key cleared later: the dialog shows what is made now, 낮음.
  app.run("clearAiKey()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "low");
});

test("with a local server the own-key section stays hidden and 높음 needs no key here", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldByok").hidden, true);
  app.el("cfgAiQuality").value = "high";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].aiQuality, "high");
});

test("the reset button puts the choice back to low", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "none");
  await app.el("btnSettingsReset")._fire("click");
  assert.equal(app.el("cfgAiQuality").value, "low");
});

test("both languages have the three tiers and their descriptions, and the old words are gone", () => {
  const app = loadApp();
  for (const lang of ["ko", "en"]) {
    const dict = JSON.parse(app.run(`JSON.stringify(I18N[${JSON.stringify(lang)}])`));
    for (const k of ["settings_ai_quality", "ai_quality_none", "ai_quality_low", "ai_quality_high",
      "ai_quality_none_desc", "ai_quality_low_desc", "ai_quality_high_desc",
      "ai_quality_none_desc_online", "ai_quality_low_desc_online", "ai_quality_high_desc_online", "ai_quality_high_desc_online_nokey",
      "ai_quality_high_needs_key"]) {
      assert.ok(dict[k], `${lang}: ${k} missing`);
    }
    assert.ok(dict.ai_quality_high_desc.includes("{light}") && dict.ai_quality_high_desc.includes("{advanced}"), `${lang}: model placeholders`);
    assert.ok(dict.ai_quality_low_desc.includes("{light}"), `${lang}: light model placeholder`);
    assert.ok(dict.ai_quality_low_desc_online.includes("{limit}"), `${lang}: the server's number`);
    for (const k of Object.keys(dict)) assert.ok(!/^ai_thinking_|^settings_ai_thinking|^settings_ai_model$|_desc_trial$|_desc_byok$|^settings_ai_quality_hint/.test(k), `${lang}: leftover ${k}`);
    assert.deepEqual([dict.ai_quality_none, dict.ai_quality_low, dict.ai_quality_high],
      lang === "ko" ? ["없음", "낮음 (기본)", "높음"] : ["None", "Low (default)", "High"]);
  }
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const select = [...html.matchAll(/<select id="cfgAiQuality"[\s\S]*?<\/select>/g)][0][0];
  assert.deepEqual(select.match(/value="(\w+)"/g), ['value="none"', 'value="low"', 'value="high"']);
  assert.match(select, /value="low"[^>]*selected/);
  assert.doesNotMatch(html, /aiQualityHint(Local|Online)/, "no extra small print under the tiers");
});
