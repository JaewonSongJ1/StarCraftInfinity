// The AI thinking level in the settings dialog (T071):
//  - shown only with a local server, filled from its saved aiThinkingLevel (/api/state), default medium;
//  - saved to the local server as aiThinkingLevel alone, never with the other AI fields (the server keeps
//    what the request leaves out, T077), and not sent at all online;
//  - a request with the player's own key (BYOK) carries it as X-AI-Thinking; other requests do not.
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

function loadApp(stateReply) {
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
        return reply({ ok: true, message: "saved", settings: { aiModel: "gemini-4-helium", aiThinkingLevel: body.aiThinkingLevel || "medium" } });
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
  // The mode comes from /api/state alone here, not from the auth config.
  const auth = sandbox.AuthClient;
  sandbox.AuthClient = new Proxy(auth, { get(t, k) { return k === "getState" ? () => ({ ...t.getState(), modeSource: "" }) : t[k]; } });
  const run = code => vm.runInContext(code, sandbox);
  return { run, el: id => sandbox.document.getElementById(id), posts, store };
}

const LOCAL_STATE = { ok: true, mapsDirExists: true, settings: { aiProvider: "gemini", aiModel: "", aiThinkingLevel: "high" }, ai: { available: true, provider: "gemini" } };
const ONLINE_STATE = { ok: true, mapsDirExists: null, settings: { aiProvider: "none", aiModel: "", aiThinkingLevel: "" }, ai: { available: true, provider: "gemini" } };

test("levels outside none/low/medium/high fall back to medium", () => {
  const app = loadApp();
  const norm = v => app.run(`normalizeAiThinkingLevel(${JSON.stringify(v)})`);
  for (const v of ["none", "low", "medium", "high"]) assert.equal(norm(v), v);
  assert.equal(norm(" HIGH "), "high");
  assert.equal(norm(""), "medium");
  assert.equal(norm("maximum"), "medium");
  assert.equal(norm(null), "medium");
});

test("only a request with the player's own key carries X-AI-Thinking", () => {
  const app = loadApp();
  assert.deepEqual(JSON.parse(app.run("JSON.stringify(getByokRequestHeaders())")), {});
  assert.equal(app.run("'X-AI-Thinking' in getApiJsonHeaders()"), false);
  const byok = () => JSON.parse(app.run(`JSON.stringify(withByokThinkingHeader({ "X-AI-Provider": "gemini", "X-AI-Key": "k" }))`));
  assert.equal(byok()["X-AI-Thinking"], "medium");
  app.run(`localStorage.setItem(SETTINGS_KEY, JSON.stringify({ aiThinkingLevel: "low" }))`);
  assert.equal(byok()["X-AI-Thinking"], "low");
  assert.equal(byok()["X-AI-Key"], "k");
});

test("with a local server the dialog shows the saved level and the model", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  assert.equal(app.run("serverStateMode"), "local");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldAiThinking").hidden, false);
  assert.equal(app.el("cfgAiThinking").value, "high");
  assert.match(String(app.el("aiThinkingModel").textContent), /gemini-4-helium/);
});

test("saving with a local server sends aiThinkingLevel and no other AI field", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  app.el("cfgAiThinking").value = "low";
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  const body = app.posts[0];
  assert.equal(body.aiThinkingLevel, "low");
  assert.deepEqual(Object.keys(body).filter(k => k.toLowerCase().startsWith("ai")), ["aiThinkingLevel"]);
  assert.ok(body.mapsDir && body.installDir && body.replaysDir);
  assert.equal(app.run("serverAiInfo.thinkingLevel"), "low");
});

test("online the choice is hidden and not sent", async () => {
  const app = loadApp(ONLINE_STATE);
  await app.run("syncState()");
  assert.equal(app.run("serverStateMode"), "online");
  app.run("openSettingsModal()");
  assert.equal(app.el("fieldAiThinking").hidden, true);
  await app.el("btnSettingsSave")._fire("click");
  assert.equal(app.posts.length, 1);
  assert.equal("aiThinkingLevel" in app.posts[0], false);
});

test("the reset button puts the choice back to medium", async () => {
  const app = loadApp(LOCAL_STATE);
  await app.run("syncState()");
  app.run("openSettingsModal()");
  await app.el("btnSettingsReset")._fire("click");
  assert.equal(app.el("cfgAiThinking").value, "medium");
});
