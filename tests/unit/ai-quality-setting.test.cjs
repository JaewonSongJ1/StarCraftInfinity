// The AI quality tier in the settings dialog (T103, replaces the T071 thinking level):
//  - two tiers since T131: high (AI connected, default) and none ("낮음", no AI); the old middle tier low,
//    anything else, or only an old aiThinkingLevel, is high;
//  - with a local server, filled from its saved aiQuality (/api/state), with the selected
//    tier's description under it;
//  - saved to the local server as aiQuality alone, never with the other AI fields (the server keeps
//    what the request leaves out, T077), not sent at all online, and aiThinkingLevel is no longer written;
//  - a request with the player's own key (BYOK) carries X-AI-Quality: high; online "낮음" sends only
//    X-AI-Quality: none (T131); other requests carry nothing;
//  - online (T108) it is shown to a signed-in account, without model names, and kept in this browser.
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
const ONLINE_STATE = { ok: true, mapsDirExists: null, settings: { aiProvider: "none", aiModel: "" }, ai: { available: true, provider: "gemini" } };

test("tiers outside none/high, the old low, and old thinking levels, fall back to high", () => {
  const app = loadApp();
  const norm = v => app.run(`normalizeAiQuality(${JSON.stringify(v)})`);
  for (const v of ["none", "high"]) assert.equal(norm(v), v);
  assert.equal(norm(" NONE "), "none");
  for (const v of ["low", " LOW ", "", null, undefined, "medium", "maximum"]) assert.equal(norm(v), "high", String(v));
  assert.equal(app.run("DEFAULT_AI_QUALITY"), "high");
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
  assert.equal(byok()["X-AI-Quality"], "high", "an old saved low is read as high (T131)");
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
  assert.match(String(app.el("aiQualityDesc").textContent), /AI를 연결하지 않고/);
  assert.doesNotMatch(String(app.el("aiQualityDesc").textContent), /체험/, "the local build has no trial");
  // Picking another tier swaps the description.
  app.el("cfgAiQuality").value = "high";
  await app.el("cfgAiQuality")._fire("change");
  assert.match(String(app.el("aiQualityDesc").textContent), /gemini-4-helium/);
  assert.match(String(app.el("aiQualityDesc").textContent), /gemini-3\.5-flash-lite/);
  app.el("cfgAiQuality").value = "none";
  await app.el("cfgAiQuality")._fire("change");
  assert.match(String(app.el("aiQualityDesc").textContent), /내장 대본/);
});

test("a local server that kept the old low shows high (T131)", async () => {
  const app = loadApp(localState({ aiQuality: "low" }));
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "high");
  // A browser that kept low reads high too.
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiQuality: "low" }))`);
  assert.equal(app.run("getSavedAiQuality()"), "high");
});

test("a server with only the old aiThinkingLevel shows high", async () => {
  const app = loadApp(localState({ aiThinkingLevel: "medium" }));
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "high");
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
  assert.doesNotMatch(String(app.el("aiQualityDesc").textContent), /gemini/i);
  assert.match(String(app.el("aiQualityDesc").textContent), /체험 횟수를 한 번씩/, "high without a key spends a trial");
  assert.equal(app.el("aiQualityHintOnline").hidden, false);
  assert.equal(app.el("aiQualityHintLocal").hidden, true);
  app.el("cfgAiQuality").value = "none";
  await app.el("cfgAiQuality")._fire("change");
  assert.match(String(app.el("aiQualityDesc").textContent), /체험 횟수를 쓰지 않고/, "낮음 online says no trial is used");
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  assert.equal("aiQuality" in app.posts[0], false);
  assert.equal("aiThinkingLevel" in app.posts[0], false);
  assert.equal(JSON.parse(app.store.get(app.run("SETTINGS_KEY"))).aiQuality, "none", "kept in this browser");
  assert.deepEqual(JSON.parse(app.run("JSON.stringify(getByokRequestHeaders())")), { "X-AI-Quality": "none" }, "and sent with AI requests");
});

test("with a local server the own-key section stays hidden", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldByok").hidden, true);
  assert.equal(app.el("aiQualityHintLocal").hidden, false);
});

test("the reset button puts the choice back to high", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  assert.equal(app.el("cfgAiQuality").value, "none");
  await app.el("btnSettingsReset")._fire("click");
  assert.equal(app.el("cfgAiQuality").value, "high");
});

test("both languages have the two tiers and their descriptions, and the old tier words are gone", () => {
  const app = loadApp();
  for (const lang of ["ko", "en"]) {
    const dict = JSON.parse(app.run(`JSON.stringify(I18N[${JSON.stringify(lang)}])`));
    for (const k of ["settings_ai_quality", "settings_ai_quality_hint", "settings_ai_quality_hint_online", "ai_quality_none", "ai_quality_high",
      "ai_quality_none_desc", "ai_quality_none_desc_online", "ai_quality_high_desc", "ai_quality_high_desc_byok", "ai_quality_high_desc_trial"]) {
      assert.ok(dict[k], `${lang}: ${k} missing`);
    }
    assert.ok(dict.ai_quality_high_desc.includes("{light}") && dict.ai_quality_high_desc.includes("{advanced}"), `${lang}: model placeholders`);
    for (const k of Object.keys(dict)) assert.ok(!/^ai_thinking_|^settings_ai_thinking|^settings_ai_model$|^ai_quality_low/.test(k), `${lang}: leftover ${k}`);
    assert.equal(dict.ai_quality_none, lang === "ko" ? "낮음" : "Low");
  }
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const options = [...html.matchAll(/<select id="cfgAiQuality"[\s\S]*?<\/select>/g)][0][0].match(/value="(\w+)"/g);
  assert.deepEqual(options, ['value="high"', 'value="none"']);
});
