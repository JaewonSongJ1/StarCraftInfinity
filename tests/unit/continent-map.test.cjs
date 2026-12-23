// One map per continent (P013/T049): a scenario with several continents draws the continent the
// campaign is on, fetched from GET /api/scenarios/{id}/continents/{index}; on any failure it draws its
// own map as before. Loads the real client scripts (app code included) with a catch-all fake DOM and a
// fake fetch, so no server is needed.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CLIENT = path.resolve(__dirname, "..", "..", "client");
// The page scripts in index.html order (app code included), so a split of the app code needs no edit here.
const SCRIPTS = require("./client-scripts.cjs").clientScripts();
const VALK = "valkarion_sector";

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

// The agreed feature shape (P013 "geojson 세부"): id = regionId, name, properties, MultiPolygon.
const square = (id, name, owner, x, y) => ({
  type: "Feature", id, name, properties: { name, owner },
  geometry: { type: "MultiPolygon", coordinates: [[[[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20], [x, y]]]] }
});

// A small made-up continent in the agreed file shape: one region per city, regionId = city id
// ("c07_12"), three cities, two routes, inside the scenario's bounds (lon 2-96, lat 2-58).
function fakeContinent(index) {
  const id = k => `c${String(index).padStart(2, "0")}_${k}`;
  const cities = [["01", "가", "valk_terran", 10, 10], ["02", "나", "valk_zerg", 40, 10], ["03", "다", "valk_protoss", 70, 30]];
  return {
    index, planetId: "test_planet", planetName: "시험 행성", continentName: `시험 대륙 ${index}`,
    nodes: cities.map(([k, name, owner, x, y]) => ({ id: id(k), regionId: id(k), name: `${name} ${index}`, lon: x + 10, lat: y + 10, owner })),
    routes: [[id("01"), id("02")], [id("02"), id("03")]],
    territoryMap: Object.fromEntries(cities.map(([k, , owner]) => [id(k), owner])),
    geojson: { type: "FeatureCollection", features: cities.map(([k, name, owner, x, y]) => square(id(k), `${name} 지역`, owner, x, y)) }
  };
}

// `answer(url)` gives { status, body } or throws; every fetched URL is recorded.
function loadApp(answer = () => ({ status: 404, body: {} })) {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, stub()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const store = new Map();
  const urls = [];
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear()
    },
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://localhost/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async url => {
      url = String(url);
      urls.push(url);
      if (!url.includes("/continents/")) return { ok: false, status: 500, json: async () => ({}) };
      const a = answer(url);
      return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body };
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => stub(),
    Image: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of SCRIPTS) {
    const file = path.join(CLIENT, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  const continentUrls = () => urls.filter(u => u.includes("/continents/"));
  return { sandbox, run, continentUrls };
}

const settle = () => new Promise(r => setTimeout(r, 20));
const continentAnswer = url => {
  const m = /\/continents\/(\d+)$/.exec(url);
  return { status: 200, body: fakeContinent(Number(m[1])) };
};

// Applies a server state on the given continent; `owners` overrides city owners as the server would.
function applyState(app, scId, index, owners = {}) {
  const nodes = Object.entries(owners).map(([id, owner]) => ({ id, owner }));
  app.sandbox.__payload = { worldState: { currentContinentIndex: index, completedMissions: 1, nodes } };
  return app.run(`applyServerScenarioState(window.SCENARIOS.find(s => s.id === ${JSON.stringify(scId)}), __payload)`);
}

// A plain copy (arrays from the sandbox are not deepEqual to this realm's).
const valk = app => JSON.parse(JSON.stringify(app.run(`window.SCENARIOS.find(s => s.id === "${VALK}")`)));

test("the continent's map replaces the scenario's own map, with the server's owners on top", async () => {
  const app = loadApp(continentAnswer);
  const baseIds = valk(app).nodes.map(n => n.id);
  applyState(app, VALK, 3, { "c03_02": "valk_terran" });
  await settle();
  const sc = valk(app);
  assert.deepEqual(app.continentUrls(), [`/api/scenarios/${VALK}/continents/3`]);
  assert.equal(sc.mapBackdrop.geoKey, "valkarion__continent3");
  assert.deepEqual(sc.nodes.map(n => n.id), ["c03_01", "c03_02", "c03_03"]);
  assert.equal(sc.nodes.find(n => n.id === "c03_02").owner, "valk_terran", "server owner applied after the swap");
  assert.deepEqual(sc.routes, [["c03_01", "c03_02"], ["c03_02", "c03_03"]]);
  const feats = JSON.parse(JSON.stringify(app.run(`getScenarioGeoFeatures(window.SCENARIOS.find(s => s.id === "${VALK}"))`)));
  assert.deepEqual(feats.map(f => f.id).sort(), ["c03_01", "c03_02", "c03_03"]);
  assert.ok(!baseIds.includes("c03_01"));
});

test("each continent is fetched once; a new continent is fetched when the campaign moves on", async () => {
  const app = loadApp(continentAnswer);
  applyState(app, VALK, 3);
  applyState(app, VALK, 3); // while the first answer is on its way
  await settle();
  applyState(app, VALK, 3);
  await settle();
  assert.equal(app.continentUrls().length, 1);
  applyState(app, VALK, 4);
  await settle();
  assert.deepEqual(app.continentUrls(), [`/api/scenarios/${VALK}/continents/3`, `/api/scenarios/${VALK}/continents/4`]);
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion__continent4");
  assert.deepEqual(valk(app).nodes.map(n => n.id), ["c04_01", "c04_02", "c04_03"]);
  // Back to 3: already here, drawn at once without asking again.
  applyState(app, VALK, 3);
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion__continent3");
  assert.equal(app.continentUrls().length, 2);
});

test("404, a bad answer or a network error: the scenario's own map, no error", async () => {
  const bad = [
    () => ({ status: 404, body: { ok: false } }),
    () => ({ status: 500, body: {} }),
    () => ({ status: 200, body: { nodes: [] } }),
    () => ({ status: 200, body: { ...fakeContinent(3), geojson: { type: "Feature" } } }),
    () => { throw new Error("offline"); }
  ];
  for (const answer of bad) {
    const app = loadApp(answer);
    const baseIds = valk(app).nodes.map(n => n.id);
    assert.equal(applyState(app, VALK, 3), true);
    await settle();
    const sc = valk(app);
    assert.equal(sc.mapBackdrop.geoKey, "valkarion");
    assert.deepEqual(sc.nodes.map(n => n.id), baseIds);
    assert.equal(app.continentUrls().length, 1);
  }
});

test("moving from a drawn continent to one that cannot be had goes back to the scenario's map", async () => {
  const app = loadApp(url => (url.endsWith("/5") ? { status: 404, body: {} } : continentAnswer(url)));
  const baseIds = valk(app).nodes.map(n => n.id);
  applyState(app, VALK, 3);
  await settle();
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion__continent3");
  applyState(app, VALK, 5);
  await settle();
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion");
  assert.deepEqual(valk(app).nodes.map(n => n.id), baseIds);
});

test("a state without a continent number, and a scenario reset, use the scenario's own map", async () => {
  const app = loadApp(continentAnswer);
  const baseIds = valk(app).nodes.map(n => n.id);
  applyState(app, VALK, 2);
  await settle();
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion__continent2");
  app.run(`resetScenarioMapData(window.SCENARIOS.find(s => s.id === "${VALK}"))`);
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion");
  assert.deepEqual(valk(app).nodes.map(n => n.id), baseIds);
  applyState(app, VALK, 2);
  app.sandbox.__payload = { worldState: { completedMissions: 1 } };
  app.run(`applyServerScenarioState(window.SCENARIOS.find(s => s.id === "${VALK}"), __payload)`);
  assert.equal(valk(app).mapBackdrop.geoKey, "valkarion");
});

test("other scenarios never ask for a continent map and keep their own", async () => {
  const app = loadApp(continentAnswer);
  const ids = ["taros_iv", "earth_invasion", "three_kingdoms"];
  const before = ids.map(id => app.run(`window.SCENARIOS.find(s => s.id === "${id}").mapBackdrop.geoKey`));
  for (const id of ids) applyState(app, id, 2);
  await settle();
  assert.deepEqual(app.continentUrls(), []);
  assert.deepEqual(ids.map(id => app.run(`window.SCENARIOS.find(s => s.id === "${id}").mapBackdrop.geoKey`)), before);
});
