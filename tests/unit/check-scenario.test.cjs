// T128: every scenario in scenarios/ passes the scenario-authoring skill's checker,
// and the checker still catches the faults it is meant to catch.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const { checkScenario, isWarScenarioFile } = require(path.join(ROOT, ".claude", "skills", "scenario-authoring", "check-scenario.cjs"));
const SCENARIOS = path.join(ROOT, "scenarios");
const errorsOf = r => r.lines.filter(l => l.level === "오류").map(l => `${l.where} — ${l.msg}`);

// T170: the tournament (type "tournament") is not a war campaign; tests/unit/tournament-draft.test.cjs checks it
for (const id of fs.readdirSync(SCENARIOS).filter(d => fs.existsSync(path.join(SCENARIOS, d, "scenario.json")) && isWarScenarioFile(path.join(SCENARIOS, d, "scenario.json")))) {
  test(`${id} passes check-scenario.cjs`, () => {
    assert.deepEqual(errorsOf(checkScenario(path.join(SCENARIOS, id))), []);
  });
}

test("check-scenario.cjs catches planted faults in a copy of taros_iv", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sci-check-")), "taros_iv");
  fs.mkdirSync(dir);
  for (const f of ["scenario.json", "SCENARIO.md"]) fs.copyFileSync(path.join(SCENARIOS, "taros_iv", f), path.join(dir, f));
  const sc = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
  sc.factions[0].leader = "여왕 케리건";
  sc.factions[1].power = "50";
  sc.briefingCast.factionMembers.kalax_brood[0].portraitUnitId = 16;
  sc.routes.push(["kalax_core", "nowhere"]);
  sc.traitorFactions[0].kind = "rebellion";
  sc.factions[1].playerCharacter.addressForms = ["하딘 사령관"];
  sc.nodes[1].owner = "ghost";
  sc.nodes[2].regionId = "no_such_region";
  fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify(sc, null, 2));
  const errs = errorsOf(checkScenario(dir)).join("\n");
  try {
    for (const want of ["케리건", "factions[1].power", "초상화 16번", "nowhere", "rebellion", "하딘 사령관", "ghost", "no_such_region"]) {
      assert.ok(errs.includes(want), `missed: ${want}\n${errs}`);
    }
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

// T169: regions are checked against the map the screen draws (client/data/maps.js), not a map.geojson in the folder.
test("check-scenario.cjs checks regions on the screen's map and needs no map.geojson", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sci-check-")), "taros_iv");
  fs.mkdirSync(dir);
  for (const f of ["scenario.json", "SCENARIO.md"]) fs.copyFileSync(path.join(SCENARIOS, "taros_iv", f), path.join(dir, f));
  try {
    assert.deepEqual(errorsOf(checkScenario(dir)), []);
    const sc = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
    sc.mapBackdrop.geoKey = "no_such_map";
    fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify(sc, null, 2));
    assert.ok(errorsOf(checkScenario(dir)).join("\n").includes("no_such_map"));
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

// T134: the start-layout rules (startLayout) and text that would stop fitting once the start layout changes.
test("check-scenario.cjs catches startLayout faults in a copy of earth_invasion", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sci-check-")), "earth_invasion");
  fs.mkdirSync(dir);
  for (const f of ["scenario.json", "SCENARIO.md"]) fs.copyFileSync(path.join(SCENARIOS, "earth_invasion", f), path.join(dir, f));
  const sc = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
  const br = sc.startLayout.byRace;
  br.Zerg.factions.zerg_swarm.count = [0, 1];
  br.Terran.factions.ghost_faction = { count: [1, 1] };
  br.Terran.factions.earth_un.mustHold = ["atlantis"];
  br.Protoss.factions.earth_un.fill = true;
  br.Martian = { factions: {} };
  sc.nodes[0].mission = "본거지";
  sc.raceStorylines.Zerg.missionDirective = "싱가포르에서 퍼져 나가는 침공입니다.";
  fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify(sc, null, 2));
  const report = checkScenario(dir);
  const errs = errorsOf(report).join("\n");
  const warns = report.lines.filter(l => l.level === "경고").map(l => `${l.where} — ${l.msg}`).join("\n");
  try {
    for (const want of ["플레이어 세력은 count", "ghost_faction", "atlantis", "fill: true인 세력이 2개", "byRace.Martian"]) {
      assert.ok(errs.includes(want), `missed error: ${want}\n${errs}`);
    }
    for (const want of ["\"본거지\"", "\"싱가포르\""]) assert.ok(warns.includes(want), `missed warning: ${want}\n${warns}`);
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});

test("scenarios with startLayout.vary have no text that assumes a fixed start", () => {
  for (const id of fs.readdirSync(SCENARIOS).filter(d => fs.existsSync(path.join(SCENARIOS, d, "scenario.json")))) {
    const sc = JSON.parse(fs.readFileSync(path.join(SCENARIOS, id, "scenario.json"), "utf8"));
    if (!sc.startLayout || sc.startLayout.vary !== true) continue;
    const hits = checkScenario(path.join(SCENARIOS, id)).lines.filter(l => /시작 판도|도시 이름/.test(l.msg)).map(l => `${l.where} — ${l.msg}`);
    assert.deepEqual(hits, [], id);
  }
});
