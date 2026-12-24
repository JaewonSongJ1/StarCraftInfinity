// Values the war room took from code before T069 now come from the scenario data:
//  - the field hero shown before the server sends one: factions[].fieldHero, else "{faction} 영웅"
//    (the server's HeroDefaults rule), with the unit and stats by race;
//  - the ending banner: raceStorylines[race].endingTitle/endingDesc (…En in English) with {planet},
//    {continent} and {faction} filled in, else "{scenario} 정복 완료". In English the names come from the
//    data's English fields (T078: sectorPlanets[].nameEn / continentsEn, planetNameEn / continentsEn).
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

  // English: a place with no English name in the data leaves the storyline unused (no Korean name in it).
  app.run(`currentLang = "en"`);
  e = ending(app);
  assert.equal(e.headline, `${app.run(`getScenario().name`)} Conquered!`);
  assert.equal(e.desc, "");
  assert.ok(e.fullBanner.includes("(20 wins)"));
  app.run(`getScenario().nameEn = "Test Front"`);
  assert.equal(ending(app).headline, "Test Front Conquered!", "the scenario's English name when it has one");
  app.run(`currentLang = "ko"`);

  // What the data says is what the banner shows (no text kept in code for this scenario).
  app.run(`Object.assign(getScenario().raceStorylines.Terran, {
    endingTitle: "{continent} 장악 — {planet}", endingDesc: "{faction} 개선" })`);
  e = ending(app);
  assert.equal(e.headline, "시험 대륙 장악 — 시험 행성");
  assert.equal(e.desc, `${app.run(`getScenarioFactionForRace(getScenario(), "Terran").name`)} 개선`);
});

test("in English {planet} and {continent} take the English names from the data, by planet", () => {
  const app = loadApp();
  open(app, "taros_iv", "Terran", { currentPlanetName: "타로스-IV", currentContinentName: "황혼 균열 대륙" });
  app.run(`currentLang = "en"`);
  let e = ending(app);
  assert.equal(e.headline, "Taros-IV (Twilight Rift Continent) Conquered!");
  assert.ok(e.desc.includes("the Twilight Rift Continent on Taros-IV"), e.desc);

  // A sector planet: its own nameEn and continentsEn, matched by place in its Korean list.
  const p = JSON.parse(app.run(`JSON.stringify(window.SCENARIOS.find(s => s.id === "valkarion_sector").sectorPlanets[3])`));
  open(app, "valkarion_sector", "Protoss", { currentPlanetName: p.name, currentContinentName: p.continents[2] });
  e = ending(app);
  assert.equal(e.headline, `${p.nameEn} (${p.continentsEn[2]}) Gates Restored!`);
  assert.ok(e.desc.includes(`the ${p.continentsEn[2]} on ${p.nameEn}`), e.desc);
});

test("every playable race reads its own storyline, as the data writes it", () => {
  const app = loadApp();
  open(app, "three_kingdoms", "Zerg");
  const sl = JSON.parse(app.run(`JSON.stringify(getScenario().raceStorylines.Zerg)`));
  let e = ending(app);
  assert.equal(e.headline, sl.endingTitle);
  assert.equal(e.desc, sl.endingDesc);
  app.run(`currentLang = "en"`);
  e = ending(app);
  assert.equal(e.headline, sl.endingTitleEn);
  assert.equal(e.desc, sl.endingDescEn);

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

// T078: every scenario x three races, every planet and continent the server can name: the English
// banner is the storyline's English text, filled in, with no Korean letter in it.
test("no Korean in any English ending, for every scenario, race and place", () => {
  const app = loadApp();
  const scenarios = JSON.parse(app.run(`JSON.stringify(window.SCENARIOS.map(s => ({ id: s.id,
    races: (s.factions || []).filter(f => f.playable !== false).map(f => f.race),
    places: (s.sectorPlanets || []).length
      ? s.sectorPlanets.flatMap(p => (p.continents || []).map(c => [p.name, c]))
      : (s.planetName ? (s.continents || []).map(c => [s.planetName, c]) : [[null, null]]) })))`));
  // Any number of scenarios (new ones are added by content work, T129); the four that ship today must be there.
  assert.ok(scenarios.length >= 1, "at least one scenario");
  const ids = scenarios.map(sc => sc.id);
  for (const id of ["taros_iv", "valkarion_sector", "earth_invasion", "three_kingdoms"]) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, "no scenario id twice");
  let checked = 0;
  for (const sc of scenarios) {
    for (const race of ["Terran", "Zerg", "Protoss"]) {
      if (!sc.races.includes(race)) continue;
      for (const [planet, continent] of sc.places) {
        open(app, sc.id, race, planet ? { currentPlanetName: planet, currentContinentName: continent } : null);
        app.run(`currentLang = "en"`);
        const e = ending(app);
        const where = `${sc.id} ${race} ${planet || ""} ${continent || ""}`;
        assert.doesNotMatch(e.fullBanner, /[\u3131-\u318e\uac00-\ud7a3]/, where);
        assert.ok(e.desc, `the storyline is used, not the fallback: ${where}`);
        assert.doesNotMatch(e.fullBanner, /[{}]/, where);
        checked++;
        app.run(`currentLang = "ko"`);
      }
    }
  }
  const expected = scenarios.reduce((n, sc) => n + ["Terran", "Zerg", "Protoss"].filter(r => sc.races.includes(r)).length * sc.places.length, 0);
  assert.equal(checked, expected);
  assert.ok(checked > 150, `combinations checked: ${checked}`); // the Valkarion planets are all in
});

test("in English {faction} needs the faction's English name; without it the text is not used", () => {
  const app = loadApp();
  open(app, "earth_invasion", "Zerg");
  app.run(`currentLang = "en"; getScenario().raceStorylines.Zerg.endingDescEn = "{faction} wins"`);
  assert.equal(ending(app).desc, "");
  app.run(`getScenarioFactionForRace(getScenario(), "Zerg").nameEn = "The Swarm"`);
  assert.equal(ending(app).desc, "The Swarm wins");
});

// T079: the mission preview and the map legend read two rules from the data, not from scenario ids.
test("a faction waiting for its arrival event is not counted as wiped out", () => {
  const app = loadApp();
  open(app, "earth_invasion", "Zerg");
  const waiting = id => app.run(`isFactionAwaitingArrival(getScenario(), ${JSON.stringify(id)})`);
  assert.equal(waiting("protoss_exped"), true);
  assert.equal(waiting("earth_un"), false);
  app.run(`getScenario()._triggeredEvents = new Set(["earth_protoss_arrival"])`);
  assert.equal(waiting("protoss_exped"), false);
  // Any scenario can have one: the rule comes from historicalEvents[].arrivals.
  open(app, "taros_iv", "Terran");
  const rival = app.run(`getScenario().factions.find(f => f.id !== getPlayerFactionId(getScenario())).id`);
  app.run(`getScenario().historicalEvents = [{ id: "test_arrival", arrivals: [{ factionId: ${JSON.stringify(rival)} }] }]`);
  assert.equal(waiting(rival), true);
});

test("the preview's \"X is gone, only Y is left\" line follows eliminationSummary and pending arrivals", () => {
  const app = loadApp();
  open(app, "taros_iv", "Terran");
  // Wipe out one rival (its nodes go to the player) and preview a node of the other one.
  const [gone, left] = JSON.parse(app.run(`JSON.stringify(getScenario().factions.filter(f => !f.minor && f.id !== getPlayerFactionId(getScenario())).map(f => f.id))`));
  app.run(`getScenario().nodes.forEach(n => { if (n.owner === ${JSON.stringify(gone)}) n.owner = getPlayerFactionId(getScenario()); })`);
  const overview = () => app.run(`buildNodeMissionPreview(getScenario(), getScenario().nodes.find(n => n.owner === ${JSON.stringify(left)})).missionOverview`);
  assert.match(overview(), /완전히 정리되었고, 이제 .+만 남았습니다/);
  app.run(`getScenario().historicalEvents = [{ id: "later", arrivals: [{ factionId: ${JSON.stringify(gone)} }] }]`);
  assert.doesNotMatch(overview(), /완전히 정리/, "not arrived yet is not wiped out");
  app.run(`getScenario().historicalEvents = []; getScenario().eliminationSummary = false`);
  assert.doesNotMatch(overview(), /완전히 정리/, "the scenario turned the line off");
  assert.equal(app.run(`window.SCENARIOS.find(s => s.id === "three_kingdoms").eliminationSummary`), false);
});

// T080: the chronicle date, the campaign year and the storyline's preview rules come from the data.
test("the chronicle's fallback date follows chronicleCalendar, dated or yearly", () => {
  const app = loadApp();
  const date = (cal, turn) => app.run(`formatFallbackChronicleDate({ chronicleCalendar: ${JSON.stringify(cal)} }, ${JSON.stringify(turn)})`);
  assert.equal(date({ era: "신력", startDate: "3000-12-30", stepDays: 3 }, { turn: 1 }), "신력 3001년 1월 2일");
  assert.equal(date({ era: "서기", startYear: 1000, yearStep: 5 }, { turn: 2 }), "서기 1010년 1월 2일");
  assert.equal(date({ era: "서기", startYear: 1000, yearStep: 5 }, { turn: 2, historicalYear: 999 }), "서기 999년 1월 2일");
  assert.equal(date(null, { turn: 0 }), "성력 2514년 4월 8일", "no calendar: the default");
  assert.equal(date({ era: "x", startDate: "2000-01-01", stepDays: 1 }, { turn: 4, inGameDate: "given" }), "given");
});

test("the campaign year runs through campaignYears; a scenario without it has none", () => {
  const app = loadApp();
  open(app, "taros_iv", "Terran");
  assert.equal(app.run("getScenarioCampaignYear(getScenario())"), null);
  app.run(`getScenario().campaignYears = { anchors: [[0, 100], [1, 200]], infiniteStep: 10, infiniteCycle: 3 }; getScenario().missionCountOptions = [10, "infinite"]`);
  app.run(`campaignCfgMap[getScenario().id] = { limit: "10", completed: 5 }`);
  assert.equal(app.run("getScenarioCampaignYear(getScenario())"), 150);
  app.run(`campaignCfgMap[getScenario().id] = { limit: "infinite", completed: 4 }`);
  assert.equal(app.run("getScenarioCampaignYear(getScenario())"), 110);
});

test("a storyline's preview rules work for any scenario: motive, alliance, casus, early foothold", () => {
  const app = loadApp();
  open(app, "taros_iv", "Terran");
  const target = `getScenario().nodes.find(n => n.owner !== getPlayerFactionId(getScenario()) && !n.lossReason)`;
  const preview = () => JSON.parse(app.run(`JSON.stringify(buildNodeMissionPreview(getScenario(), ${target}))`));
  const sl = `getScenario().raceStorylines.Terran`;
  const before = preview();
  app.run(`${sl}.previewMotives = [{ ownerRace: "Nobody", motive: "never" }, { motive: "{node:을/를} 노린다", alliance: { label: "시험 연합" } }]`);
  let p = preview();
  assert.ok(p.missionOverview.endsWith(` ${app.run(`koJosa(${target}.name, "을/를")`)} 노린다`), p.missionOverview);
  assert.equal(p.allianceInfo && p.allianceInfo.label, "시험 연합");
  app.run(`${sl}.previewMotives = [{ casus: [{ id: "c1", label: "시험 명분", overview: "{node} 명분" }] }]`);
  p = preview();
  assert.deepEqual([p.archetypeId, p.archetypeLabel, p.tone], ["c1", "시험 명분", "warn"]);
  assert.equal(p.missionOverview, `${app.run(`${target}.name`)} 명분`);
  app.run(`${sl}.previewMotives = []; ${sl}.earlyFoothold = { beforeWins: 99, maxNodes: 999, archetypeId: "f1", archetypeLabel: "시험 교두보", tone: "info", overviews: [{ texts: ["{player} 교두보"] }] }`);
  p = preview();
  assert.deepEqual([p.archetypeId, p.missionOverview], ["f1", `${app.run("getFaction(getScenario(), getPlayerFactionId(getScenario())).name")} 교두보`]);
  app.run(`delete ${sl}.earlyFoothold`);
  assert.deepEqual(preview(), before, "without the rules the preview is as before");
});
