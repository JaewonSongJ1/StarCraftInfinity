// T067: scenario values the server used to keep in per-scenario code now come from the scenario data.
//   - the field hero's name and title: factions[].fieldHero, else "{faction} 영웅" (unit and stats stay by race)
//   - the commander in the AI prompt: briefingCast.adjutants[race], else "{faction} 참모"
//   - the storyline rule of a mission preview: raceStorylines[race].vsTerranDirective / vsZergDirective
//   - the scenario list order: "order", else the default scenario, then playable, draft, in development
//   - one position-text definition: "북쪽 적 기지" is a position for the checker and is taken out of spec texts too
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 16 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out);
  return JSON.parse(out);
}
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

let WS;
test.before(() => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-t067");
  fs.rmSync(WS, { recursive: true, force: true });
  fs.cpSync(path.join(LOCAL_WS, "scenarios"), path.join(WS, "scenarios"), { recursive: true });
  const edit = (id, fn) => {
    const f = path.join(WS, "scenarios", id, "scenario.json");
    const s = readJson(f);
    fn(s);
    fs.writeFileSync(f, JSON.stringify(s, null, 2));
  };
  // Whatever the data holds (T072 adds fieldHero and order), the fixture sets what each test needs: a field hero for
  // one faction and none for another, an order for one scenario and none for the rest (to see the rule without one).
  edit("taros_iv", s => {
    s.factions.find(f => f.id === "helion_syndicate").fieldHero = { name: "시험 영웅 하나", title: "시험 직함" };
    delete s.factions.find(f => f.id === "orin_conclave").fieldHero;
    delete s.order;
  });
  edit("valkarion_sector", s => { delete s.briefingCast.adjutants.Zerg; delete s.order; });
  edit("three_kingdoms", s => { delete s.order; });
  edit("earth_invasion", s => { s.order = 0; });
});

test("the field hero comes from factions[].fieldHero, else \"{faction} 영웅\"; unit and stats stay by race", { skip: !enabled }, () => {
  const t = scxTool("data-values", WS, "taros_iv", "helion_syndicate");
  assert.equal(t.heroName, "시험 영웅 하나");
  assert.equal(t.heroTitle, "시험 직함");
  assert.equal(t.heroUnit, 20);
  assert.equal(t.heroHp, 200);
  const p = scxTool("data-values", WS, "taros_iv", "orin_conclave");
  assert.equal(p.heroName, "오린 수호회 영웅");
  assert.equal(p.heroTitle, "드라군 영웅");
  assert.equal(p.heroUnit, 78);
  // Valkarion no longer takes Taros-IV's hero names.
  assert.equal(scxTool("data-values", WS, "valkarion_sector", "valk_terran").heroName.includes("마르쿠스"), false);
});

test("the commander is the scenario's adjutant for the race, else the faction's aide", { skip: !enabled }, () => {
  const taros = readJson(path.join(WS, "scenarios", "taros_iv", "scenario.json"));
  assert.equal(scxTool("data-values", WS, "taros_iv", "kalax_brood").commander, taros.briefingCast.adjutants.Zerg.name);
  assert.notEqual(taros.briefingCast.adjutants.Zerg.name, "여왕 비라쉬");
  const valk = readJson(path.join(WS, "scenarios", "valkarion_sector", "scenario.json"));
  assert.equal(scxTool("data-values", WS, "valkarion_sector", "valk_terran").commander, valk.briefingCast.adjutants.Terran.name);
  const zergName = valk.factions.find(f => f.id === "valk_zerg").name.replace(/\s*[([（].*?[)\]）]\s*/g, " ").trim();
  assert.equal(scxTool("data-values", WS, "valkarion_sector", "valk_zerg").commander, `${zergName} 참모`);
});

test("a preview's storyline rule is the player's vs-race directive against the city owner's race", { skip: !enabled }, () => {
  const earth = readJson(path.join(WS, "scenarios", "earth_invasion", "scenario.json"));
  const rs = earth.raceStorylines.Protoss;
  const terranOwner = earth.factions.find(f => f.race === "Terran").name;
  const zergOwner = earth.factions.find(f => f.race === "Zerg").name;
  const vsT = scxTool("data-values", WS, "earth_invasion", "protoss_exped", terranOwner);
  assert.equal(vsT.previewVs, rs.vsTerranDirective);
  assert.equal(vsT.ownerRace, "Terran");
  assert.equal(scxTool("data-values", WS, "earth_invasion", "protoss_exped", zergOwner).previewVs, rs.vsZergDirective);
  // No directive in the data: no rule (Taros-IV has none).
  const kalax = readJson(path.join(WS, "scenarios", "taros_iv", "scenario.json")).factions.find(f => f.id === "kalax_brood").name;
  assert.equal(scxTool("data-values", WS, "taros_iv", "helion_syndicate", kalax).previewVs, "");
});

test("the scenario list follows \"order\", else the default scenario, then playable, draft, in development", { skip: !enabled }, () => {
  assert.deepEqual(scxTool("data-values", WS, "taros_iv", "helion_syndicate").order,
    ["earth_invasion", "taros_iv", "valkarion_sector", "three_kingdoms"]);
  // The real data: by its order where it has one (T072: taros 1, valkarion 2, earth 3, three kingdoms 4), the same
  // list as the rule without one gives.
  assert.deepEqual(scxTool("data-values", LOCAL_WS, "taros_iv", "helion_syndicate").order,
    ["taros_iv", "valkarion_sector", "earth_invasion", "three_kingdoms"]);
});

test("one position-text definition for the checker, the AI prompt and the spec texts", { skip: !enabled }, () => {
  // The T065 finding: the spec texts kept "북쪽 적 기지" that the checker refused.
  const north = scxTool("position-text", "북쪽 적 기지를 치십시오");
  assert.equal(north.has, true);
  assert.equal(north.remove, "적 기지를 치십시오");
  assert.equal(north.marked.trim(), "적 기지를 치십시오");
  const clock = scxTool("position-text", "7시 방향의 적과 (11시) {P2_CLOCK} 기지");
  assert.equal(clock.has, true);
  assert.equal(clock.remove, "적과 기지");
  assert.doesNotMatch(clock.marked, /시|CLOCK/);
  // A place name with a side in it is a name, not a position.
  const place = scxTool("position-text", "남부 정제소를 지켜라", "남부 정제소");
  assert.equal(place.has, false);
  assert.equal(place.remove, "남부 정제소를 지켜라");
  const bare = scxTool("position-text", "남서부 핵심 분지");
  assert.equal(bare.has, true);
  assert.equal(bare.remove, "핵심 분지");
  // Spec texts have no place names to tell, so bare sides stay there.
  assert.equal(bare.marked, "남서부 핵심 분지");
  assert.equal(scxTool("position-text", "남편이 남부끄럽다").has, false);
  // A side inside a word is not a side (T067 review): nothing is cut out of "이동 방향", "공동 방향", "행동방침", "이동부대".
  for (const t of ["적 수송대의 이동 방향을 차단하라", "공동 방향으로 진군한다", "행동방침을 정한다", "이동부대를 막아라"]) {
    const r = scxTool("position-text", t);
    assert.equal(r.has, false, t);
    assert.equal(r.remove, t);
    assert.equal(r.marked, t);
  }
  // "동쪽 방향의" goes whole.
  assert.equal(scxTool("position-text", "기지 동쪽 방향의 적").remove, "기지 적");
});
