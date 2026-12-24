// T128: every scenario in scenarios/ passes the scenario-authoring skill's checker,
// and the checker still catches the faults it is meant to catch.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const { checkScenario } = require(path.join(ROOT, ".claude", "skills", "scenario-authoring", "check-scenario.cjs"));
const SCENARIOS = path.join(ROOT, "scenarios");
const errorsOf = r => r.lines.filter(l => l.level === "오류").map(l => `${l.where} — ${l.msg}`);

for (const id of fs.readdirSync(SCENARIOS).filter(d => fs.existsSync(path.join(SCENARIOS, d, "scenario.json")))) {
  test(`${id} passes check-scenario.cjs`, () => {
    assert.deepEqual(errorsOf(checkScenario(path.join(SCENARIOS, id))), []);
  });
}

test("check-scenario.cjs catches planted faults in a copy of taros_iv", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sci-check-")), "taros_iv");
  fs.mkdirSync(dir);
  for (const f of ["scenario.json", "SCENARIO.md", "map.geojson"]) fs.copyFileSync(path.join(SCENARIOS, "taros_iv", f), path.join(dir, f));
  const sc = JSON.parse(fs.readFileSync(path.join(dir, "scenario.json"), "utf8"));
  sc.factions[0].leader = "여왕 케리건";
  sc.factions[1].power = "50";
  sc.briefingCast.factionMembers.kalax_brood[0].portraitUnitId = 16;
  sc.routes.push(["kalax_core", "nowhere"]);
  sc.traitorFactions[0].kind = "rebellion";
  sc.factions[1].playerCharacter.addressForms = ["하딘 사령관"];
  sc.nodes[1].owner = "ghost";
  fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify(sc, null, 2));
  const errs = errorsOf(checkScenario(dir)).join("\n");
  try {
    for (const want of ["케리건", "factions[1].power", "초상화 16번", "nowhere", "rebellion", "하딘 사령관", "ghost"]) {
      assert.ok(errs.includes(want), `missed: ${want}\n${errs}`);
    }
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});
