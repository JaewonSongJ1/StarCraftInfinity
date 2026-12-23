// Values the war room took from code before T069 now come from the scenario data:
//  - the field hero shown before the server sends one: factions[].fieldHero, else "{faction} 영웅"
//    (the server's HeroDefaults rule), with the unit and stats by race;
//  - the ending banner: raceStorylines[race].endingTitle/endingDesc (…En in English) with {planet},
//    {continent} and {faction} filled in, else "{scenario} 정복 완료".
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

function loadApp() {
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
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document,
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), clear: () => store.clear() },
    location: { protocol: "file:", hostname: "localhost", search: "", href: "file:///index.html" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  return { run, el: id => sandbox.document.getElementById(id) };
}

// Opens a scenario as the given race; `ws` is the server's worldState, if any.
function open(app, id, race, ws) {
  app.run(`
    activeScenarioId = ${JSON.stringify(id)};
    raceMap[${JSON.stringify(id)}] = ${JSON.stringify(race)};
    progressMap[${JSON.stringify(id)}] = true;
    campaignCfgMap[${JSON.stringify(id)}] = { limit: "10", completed: 4 };
    serverScenarioStateCache.delete(${JSON.stringify(id)});
    ${ws ? `serverScenarioStateCache.set(${JSON.stringify(id)}, { worldState: ${JSON.stringify(ws)} });` : ""}
    liveActiveHero = null;
  `);
}
const hero = app => JSON.parse(app.run(`JSON.stringify(getDefaultRaceHero(getScenarioRace(getScenario()), getScenario()))`));
const ending = app => JSON.parse(app.run(`JSON.stringify(getScenarioEndingInfo(getScenario()))`));

test("the field hero comes from the player faction's fieldHero, with the unit's stats by race", () => {
  const app = loadApp();
  open(app, "earth_invasion", "Terran");
  app.run(`getScenario().factions.find(f => f.id === getPlayerFactionId(getScenario())).fieldHero = { name: "시험 영웅", title: "시험 직함" }`);
  const h = hero(app);
  assert.equal(h.name, "시험 영웅");
  assert.equal(h.title, "시험 직함");
  assert.deepEqual([h.race, h.hp, h.armor, h.damage], ["Terran", 200, 2, 18]);
  app.run(`renderHeroes(getScenario())`);
  assert.ok(app.el("heroList").innerHTML.includes("시험 영웅"), "the war room hero card shows it");
});

test("without a fieldHero the hero is \"{faction} 영웅\" (bracketed part dropped), never another scenario's hero", () => {
  const app = loadApp();
  open(app, "three_kingdoms", "Terran");
  app.run(`getScenario().factions.forEach(f => { delete f.fieldHero; })`);
  const facName = app.run(`getScenario().factions.find(f => f.id === getPlayerFactionId(getScenario())).name`);
  const h = hero(app);
  assert.equal(h.name, `${facName.replace(/\s*\(.*?\)\s*/g, " ").trim()} 영웅`, facName);
  assert.equal(h.title, "마린 영웅");
  for (const old of ["사령관 마르쿠스 반", "집행관 세라엘", "파쇄자 보라크"]) assert.notEqual(h.name, old);

  open(app, "earth_invasion", "Protoss");
  app.run(`getScenario().factions.forEach(f => { delete f.fieldHero; })`);
  const p = hero(app);
  assert.deepEqual([p.race, p.title, p.hp, p.armor, p.damage], ["Protoss", "드라군 영웅", 260, 3, 28]);
  assert.match(p.name, / 영웅$/);
});

test("a hero sent by the server still wins over the default", () => {
  const app = loadApp();
  open(app, "taros_iv", "Zerg");
  app.run(`liveActiveHero = { name: "서버 영웅", race: "Zerg", hp: 1, armor: 0, damage: 0 }; renderHeroes(getScenario())`);
  assert.ok(app.el("heroList").innerHTML.includes("서버 영웅"));
});
