// A varying campaign start (server T133, screen T135): when a scenario's startLayout.vary is true the
// server picks the start territory and first front of each new campaign, so the page
//  - shows no layout as if it were settled before the start (neutral thumbnail, a short note);
//  - starts the campaign without picking a front, saving or sending a picture of the written layout,
//    and then shows exactly the server's owners and first front;
//  - keeps that layout across a reload, and asks the server first when it has never seen it;
//  - leaves scenarios without vary (three_kingdoms) as they were.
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

function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { _map: m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}

// The local build (no account needed, the server deploys into its own Maps folder). routes: url prefix
// -> (opts) => { status, body }.
function loadApp({ routes = {}, local = memoryStorage(), protocol = "http:" } = {}) {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      return docBase[k];
    }
  });
  const calls = [];
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: local, sessionStorage: memoryStorage(),
    location: { protocol, hostname: "localhost", search: "", href: `${protocol}//x/index.html`, origin: "http://x", pathname: "/" },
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
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  const json = code => JSON.parse(run(`JSON.stringify(${code})`));
  return { run, json, el: id => sandbox.document.getElementById(id), calls, local };
}

const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const LOCAL_STATE = { status: 200, body: { ok: true, mapsDirExists: true, settings: {}, ai: { available: true, provider: "gemini", sendMapImage: true } } };

// The server's start: the written owners rotated among the factions, and a first front that is not the
// written one, so nothing on screen can match by chance.
function serverStart(app, scId) {
  const sc = app.json(`(() => { const s = SCENARIOS.find(x => x.id === ${JSON.stringify(scId)}); return { factions: s.factions.map(f => f.id), player: getScenarioFactionForRace(s, "Terran").id, nodes: INITIAL_SCENARIO_SNAPSHOTS[s.id].nodes }; })()`);
  const f = sc.factions;
  const nodes = sc.nodes.map((n, i) => ({ id: n.id, owner: f[(f.indexOf(n.owner) + 1 + (i % 2)) % f.length], flashpoint: false }));
  // The first front is an enemy city, as the server picks it.
  const front = [...nodes].reverse().find(n => n.owner !== sc.player);
  front.flashpoint = true;
  return { nodes, selectedNodeId: front.id, startSeed: 4242, startLayout: "varied", playerRace: "Terran", missionLimit: "10", completedMissions: 0, campaignPhase: "ready_to_play" };
}

const owners = (app, scId) => app.json(`SCENARIOS.find(x => x.id === ${JSON.stringify(scId)}).nodes.map(n => [n.id, n.owner, !!n.flashpoint])`);
const savedMap = (app, scId) => { const all = JSON.parse(app.local.getItem("sc_infinity_map_state_v1") || "{}"); return all[scId] || null; };

test("vary is read from the scenario file: the three continents vary, three_kingdoms does not", () => {
  const app = loadApp();
  const vary = id => app.run(`isVaryingStart(SCENARIOS.find(x => x.id === ${JSON.stringify(id)}))`);
  for (const id of ["taros_iv", "valkarion_sector", "earth_invasion"]) {
    assert.equal(vary(id), true, id);
    assert.equal(app.run(`isStartLayoutKnown(SCENARIOS.find(x => x.id === ${JSON.stringify(id)}))`), false, `${id}: not known before a start`);
  }
  assert.equal(vary("three_kingdoms"), false);
  assert.equal(app.run(`isStartLayoutKnown(SCENARIOS.find(x => x.id === "three_kingdoms"))`), true);
  // The local file page has no server to pick a layout, so it keeps the written one.
  const file = loadApp({ protocol: "file:" });
  assert.equal(file.run(`isVaryingStart(SCENARIOS.find(x => x.id === "taros_iv"))`), false);
});

test("before the start: the thumbnail has no faction colours and the preview and intro say the layout varies", () => {
  const app = loadApp();
  const colours = app.json(`SCENARIOS.find(x => x.id === "earth_invasion").factions.map(f => f.color.toLowerCase())`);
  for (const id of ["earth_invasion", "taros_iv"]) {
    const svg = String(app.run(`buildScenarioMapThumbSvg(SCENARIOS.find(x => x.id === ${JSON.stringify(id)}))`)).toLowerCase();
    assert.ok(svg.includes("layout-unknown"), id);
    const facColours = app.json(`SCENARIOS.find(x => x.id === ${JSON.stringify(id)}).factions.map(f => f.color.toLowerCase())`);
    for (const c of facColours) assert.equal(svg.includes(`"${c}"`), false, `${id}: ${c} drawn`);
  }
  // three_kingdoms is drawn as before, in its factions' colours.
  const tk = String(app.run(`buildScenarioMapThumbSvg(SCENARIOS.find(x => x.id === "three_kingdoms"))`)).toLowerCase();
  const tkColours = app.json(`SCENARIOS.find(x => x.id === "three_kingdoms").factions.map(f => f.color.toLowerCase())`);
  assert.ok(tkColours.some(c => tk.includes(`"${c}"`)));
  assert.equal(tk.includes("layout-unknown"), false);
  assert.ok(colours.length >= 3);

  app.run(`activeScenarioId = "taros_iv"; renderScenarioSelect()`);
  assert.match(String(app.el("scenarioPreview").innerHTML), /시작 영토는 새로 시작할 때마다 달라집니다/);
  app.run(`openScenarioIntro(SCENARIOS.find(x => x.id === "taros_iv"))`);
  assert.equal(app.el("introStartNote").hidden, false);
  assert.equal(app.el("introStartNote").textContent, "시작 영토는 새로 시작할 때마다 달라집니다.");
  // Without vary (three_kingdoms has none, and cannot be opened while in development) there is no note.
  app.run(`delete SCENARIOS.find(x => x.id === "taros_iv").startLayout; activeScenarioId = "taros_iv"; renderScenarioSelect()`);
  assert.doesNotMatch(String(app.el("scenarioPreview").innerHTML), /시작 영토는/);
  app.run(`openScenarioIntro(SCENARIOS.find(x => x.id === "taros_iv"))`);
  assert.equal(app.el("introStartNote").hidden, true);
});

test("starting: no front picked, nothing saved or pictured from the written layout, then the server's layout as is", async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  let ws = null;
  let atRequest = null;
  const app = loadApp({
    routes: {
      "/api/state": () => LOCAL_STATE,
      "/api/start-campaign": async opts => {
        atRequest = { body: JSON.parse(opts.body), saved: savedMap(app, "taros_iv") };
        await gate;
        return { status: 200, body: { ok: true, message: "ok", fileName: "m1.scx", worldState: ws } };
      }
    }
  });
  await app.run("syncState()");
  assert.equal(app.run("serverStateMode"), "local");
  app.run(`window.__pictures = 0; captureMapSnapshotPng = () => { window.__pictures++; return "data:image/png;base64,AAAA"; }; window.__picks = 0; const _p = pickRandomBorderCity; pickRandomBorderCity = sc => { window.__picks++; return _p(sc); }`);
  assert.equal(app.run("shouldSendMapSnapshot()"), true, "this server would take a map picture");
  ws = serverStart(app, "taros_iv");
  app.run(`activeScenarioId = "taros_iv"; selectedIntroRace = "Terran"`);
  app.el("missionCountSelect").value = "10";
  const done = app.el("btnIntroStart")._fire("click");
  await tick(30);
  assert.ok(atRequest, "the start request went");
  assert.equal(atRequest.body.mapImageBase64, null, "no picture of the written layout");
  assert.equal(app.run("window.__pictures"), 0);
  assert.equal(app.run("window.__picks"), 0, "no first front picked on this side");
  assert.equal(atRequest.saved, null, "the written layout is not saved while waiting");
  release();
  await done;
  const want = ws.nodes.map(n => [n.id, n.owner, n.flashpoint]);
  assert.deepEqual(owners(app, "taros_iv"), want, "the server's owners and first front");
  assert.equal(app.run("selectedNodeId"), ws.selectedNodeId);
  assert.deepEqual(savedMap(app, "taros_iv").nodes.map(n => [n.id, n.owner, n.flashpoint]), want, "and that is what is kept");
  assert.equal(app.run(`isStartLayoutKnown(getScenario())`), true);
  // Its thumbnail now shows the real layout.
  assert.equal(String(app.run(`buildScenarioMapThumbSvg(getScenario())`)).includes("layout-unknown"), false);
});

test("a scenario without vary starts as before: a front picked and the layout saved and pictured", async () => {
  let atRequest = null;
  const app = loadApp({
    routes: {
      "/api/state": () => LOCAL_STATE,
      "/api/start-campaign": async opts => { atRequest = { body: JSON.parse(opts.body), saved: savedMap(app, "taros_iv") }; return { status: 200, body: { ok: true, fileName: "m1.scx" } }; }
    }
  });
  await app.run("syncState()");
  app.run(`delete SCENARIOS.find(x => x.id === "taros_iv").startLayout`);
  app.run(`window.__pictures = 0; captureMapSnapshotPng = () => { window.__pictures++; return "data:image/png;base64,AAAA"; }`);
  app.run(`activeScenarioId = "taros_iv"; selectedIntroRace = "Terran"`);
  app.el("missionCountSelect").value = "10";
  await app.el("btnIntroStart")._fire("click");
  assert.ok(atRequest);
  assert.equal(atRequest.body.mapImageBase64, "data:image/png;base64,AAAA");
  assert.ok(atRequest.saved && atRequest.saved.nodes.some(n => n.flashpoint), "a front picked and saved before the request");
});

test("a reload keeps the server's layout, and a page that never saw it asks the server before drawing", async () => {
  // First page: the server's start is applied and saved.
  const first = loadApp();
  const ws = serverStart(first, "earth_invasion");
  first.run(`applyServerScenarioState(SCENARIOS.find(x => x.id === "earth_invasion"), ${JSON.stringify({ worldState: ws })})`);
  const want = ws.nodes.map(n => [n.id, n.owner, n.flashpoint]);
  assert.deepEqual(owners(first, "earth_invasion"), want);

  // Reload in the same browser: the saved copy is the layout, and it counts as known.
  const again = loadApp({ local: first.local });
  assert.deepEqual(owners(again, "earth_invasion"), want);
  assert.equal(again.run(`isStartLayoutKnown(SCENARIOS.find(x => x.id === "earth_invasion"))`), true);

  // Another browser (nothing saved) continuing the campaign: the server's state comes before the map.
  let stateCalls = 0;
  const other = loadApp({
    routes: {
      "/api/scenario-state": () => { stateCalls++; return { status: 200, body: { ok: true, hasProgress: true, worldState: ws } }; }
    }
  });
  other.run(`activeScenarioId = "earth_invasion"; progressMap["earth_invasion"] = true`);
  other.run(`window.__drawnWith = null; const _r = renderWarRoom; renderWarRoom = sc => { if (!window.__drawnWith) window.__drawnWith = sc.nodes.map(n => [n.id, n.owner, !!n.flashpoint]); return _r(sc); }`);
  await other.run("enterWarRoom()");
  assert.ok(stateCalls >= 1, "asked the server");
  assert.deepEqual(other.json("window.__drawnWith"), want, "first drawn with the server's layout, never the written one");
});

test("starting over forgets the layout, and the written one is not saved in its place", () => {
  const app = loadApp();
  const ws = serverStart(app, "taros_iv");
  app.run(`applyServerScenarioState(SCENARIOS.find(x => x.id === "taros_iv"), ${JSON.stringify({ worldState: ws })})`);
  app.run(`resetScenarioMapData(SCENARIOS.find(x => x.id === "taros_iv"))`);
  assert.equal(app.run(`isStartLayoutKnown(SCENARIOS.find(x => x.id === "taros_iv"))`), false);
  const before = app.local.getItem("sc_infinity_map_state_v1");
  app.run(`saveScenarioMapState(SCENARIOS.find(x => x.id === "taros_iv"))`);
  assert.equal(app.local.getItem("sc_infinity_map_state_v1"), before, "a placeholder is not written over the store");
});
