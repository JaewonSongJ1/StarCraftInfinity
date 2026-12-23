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

test("the ending fills {planet} and {continent} from the server, else from the scenario data", () => {
  const app = loadApp();
  open(app, "taros_iv", "Terran");
  let e = ending(app);
  assert.equal(e.headline, "타로스-IV 황혼 균열 대륙 정복 완료");
  assert.ok(e.desc.includes("타로스-IV의 황혼 균열 대륙"), e.desc);
  assert.equal(e.fullBanner, `${e.headline} (승리 4회)\n${e.desc}`);

  open(app, "taros_iv", "Terran", { currentPlanetName: "시험 행성", currentContinentName: "시험 대륙", completedMissions: 20 });
  e = ending(app);
  assert.equal(e.headline, "시험 행성 시험 대륙 정복 완료");
  assert.ok(e.fullBanner.startsWith("시험 행성 시험 대륙 정복 완료 (승리 20회)\n"), e.fullBanner);

  app.run(`currentLang = "en"`);
  e = ending(app);
  assert.equal(e.headline, "시험 행성 (시험 대륙) Conquered!");
  assert.ok(e.fullBanner.includes("(20 wins)"));

  // What the data says is what the banner shows (no text kept in code for this scenario).
  app.run(`currentLang = "ko"; Object.assign(getScenario().raceStorylines.Terran, {
    endingTitle: "{continent} 장악 — {planet}", endingDesc: "{faction} 개선" })`);
  e = ending(app);
  assert.equal(e.headline, "시험 대륙 장악 — 시험 행성");
  assert.equal(e.desc, `${app.run(`getScenarioFactionForRace(getScenario(), "Terran").name`)} 개선`);
});

test("{faction} is the player faction's name; every playable race reads its own storyline", () => {
  const app = loadApp();
  open(app, "three_kingdoms", "Zerg");
  const facName = app.run(`getScenarioFactionForRace(getScenario(), "Zerg").name`);
  let e = ending(app);
  assert.equal(e.headline, "천하 통일 완료");
  assert.equal(e.desc, `${facName}의 기치 아래 난세가 종식되고 천하가 하나로 통일되었습니다.`);
  app.run(`currentLang = "en"`);
  assert.equal(ending(app).desc, `Under ${facName}, the chaos ends and China is united.`);

  app.run(`currentLang = "ko"`);
  for (const [race, title] of [["Zerg", "지구 정복 완료"], ["Terran", "지구 해방 완료"], ["Protoss", "저그 박멸 완료"]]) {
    open(app, "earth_invasion", race);
    assert.equal(ending(app).headline, title, race);
  }
});

test("no storyline, or a placeholder nobody can fill: \"{scenario} 정복 완료\" without a description", () => {
  const app = loadApp();
  open(app, "earth_invasion", "Zerg");
  app.run(`getScenario().raceStorylines = {}`);
  let e = ending(app);
  const name = app.run(`getScenario().name`);
  assert.equal(e.headline, `${name} 정복 완료`);
  assert.equal(e.desc, "");
  assert.equal(e.fullBanner, `${name} 정복 완료 (승리 4회)`);

  app.run(`getScenario().raceStorylines = { zerg: { endingTitle: "{planet} 함락", endingDesc: "{faction} 승리" } }`);
  e = ending(app); // no planetName in this scenario: the title is not shown half-filled
  assert.equal(e.headline, `${name} 정복 완료`);
  assert.ok(e.desc.endsWith(" 승리") && !e.desc.includes("{"), e.desc);
});
