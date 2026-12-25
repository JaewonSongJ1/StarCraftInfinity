// T191: "전장 상황 업데이트" and "경기 결과 업데이트" ask "승리하였습니까?" first.
//  - yes sends exactly as before; no, Escape send nothing and leave a one-line hint;
//  - one dialog per press: a second press while it is open does nothing, and the retry after a replay pick
//    (war and tournament) is not asked again;
//  - "아니오" gets the first focus, so a stray Enter is never a win.
// Loads the real client scripts into a sandbox with a catch-all fake DOM.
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

function element(id, focusLog) {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "removeEventListener") return (type, fn) => { listeners[type] = (listeners[type] || []).filter(f => f !== fn); };
      if (k === "click") return () => { for (const fn of [...(listeners.click || [])]) fn({ preventDefault() {}, target: el }); };
      if (k === "focus") return () => focusLog.push(id);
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
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}

function loadApp() {
  const elements = new Map();
  const focusLog = [];
  const docListeners = {};
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element(id, focusLog)); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      if (k === "addEventListener") return (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); };
      return docBase[k];
    }
  });
  const calls = [];
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async url => { calls.push(String(url)); return { ok: false, status: 404, json: async () => ({}) }; },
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
  const run = code => vm.runInContext(code, sandbox);
  const el = id => sandbox.document.getElementById(id);
  const key = k => { for (const fn of docListeners.keydown || []) fn({ key: k, target: { tagName: "BODY" }, preventDefault() {} }); };
  // Spies: the two senders and the toast.
  run(`var sent = []; var toasts = [];
    onUpdateBattlefield = async r => { sent.push(["war", r ? r.replayFileName : null]); };
    onTournamentReport = async r => { sent.push(["tournament", r ? r.replayFileName : null]); };
    toast = m => toasts.push(String(m));`);
  // Every other modal is closed, as on the page.
  for (const id of ["modalMapsGate", "modalResetScenario", "modalOverwriteConfirm", "modalContinue", "modalTournamentConfirm", "modalAskVictory"]) el(id).hidden = true;
  return { run, el, key, focusLog, calls, sent: () => JSON.parse(run("JSON.stringify(sent)")), toasts: () => JSON.parse(run("JSON.stringify(toasts)")) };
}

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const BUTTONS = [["btnUpdateBattlefield", "war"], ["btnTournamentReport", "tournament"]];

for (const [btn, kind] of BUTTONS) {
  test(`${btn}: asks first, yes sends once`, async () => {
    const app = loadApp();
    app.el(btn).click();
    await tick();
    assert.equal(app.el("modalAskVictory").hidden, false);
    assert.deepEqual(app.sent(), []);
    assert.deepEqual(app.focusLog, ["btnAskVictoryNo"]);
    // A second press while it is open does not open another dialog or send.
    app.el(btn).click();
    await tick();
    app.el("btnAskVictoryYes").click();
    await tick();
    assert.equal(app.el("modalAskVictory").hidden, true);
    assert.deepEqual(app.sent(), [[kind, null]]);
    assert.deepEqual(app.toasts(), []);
    // The yes and no listeners are gone: a later click on yes sends nothing more.
    app.el("btnAskVictoryYes").click();
    await tick();
    assert.deepEqual(app.sent(), [[kind, null]]);
  });

  test(`${btn}: no sends nothing and leaves a hint`, async () => {
    const app = loadApp();
    await tick();
    const before = app.calls.length;
    app.el(btn).click();
    await tick();
    app.el("btnAskVictoryNo").click();
    await tick();
    assert.equal(app.el("modalAskVictory").hidden, true);
    assert.deepEqual(app.sent(), []);
    assert.deepEqual(app.toasts(), ["승리한 뒤 다시 눌러 주세요."]);
    assert.equal(app.calls.length, before);
    // The next press asks again.
    app.el(btn).click();
    await tick();
    assert.equal(app.el("modalAskVictory").hidden, false);
  });

  test(`${btn}: Escape is no`, async () => {
    const app = loadApp();
    app.el(btn).click();
    await tick();
    app.key("Escape");
    await tick();
    assert.equal(app.el("modalAskVictory").hidden, true);
    assert.deepEqual(app.sent(), []);
  });
}

test("the retry after a replay pick is not asked again (war and tournament)", async () => {
  const app = loadApp();
  app.run(`window.LocalFolderBridge = { bytesToBase64: () => "QUJD" }; var tournamentNow = false;
    isTournamentScenario = () => tournamentNow; takePendingTournamentReport = () => true;`);
  const file = name => `({ name: "${name}", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`;
  await app.run(`handleReplayFileObject(${file("w.rep")})`);
  app.run(`tournamentNow = true`);
  await app.run(`handleReplayFileObject(${file("t.rep")})`);
  assert.deepEqual(app.sent(), [["war", "w.rep"], ["tournament", "t.rep"]]);
  assert.equal(app.el("modalAskVictory").hidden, true);
  assert.deepEqual(app.focusLog, []);
});

test("English words", () => {
  const app = loadApp();
  app.run(`applyLanguage("en")`);
  assert.equal(app.run(`t("ask_victory_title")`), "Did you win?");
  assert.equal(app.run(`t("ask_victory_no")`), "Press it again after you win.");
});
