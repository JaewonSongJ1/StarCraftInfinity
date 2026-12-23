// T052 (P014): the enemy starts with the forces of the rule table, scenarios/mission_difficulty_profiles.json.
//   - one campaign of eight missions through the real server path, every mission type the rule table names and
//     tiers 1-4: the enemy's buildings, defense and army are inside the table's ranges for the mission's tier,
//     role and type (ScxTool count-forces), nothing of the enemy stands within the safe radius of the player's
//     start, no enemy defense next to the player's base, and most of it beyond the far radius
//   - tiers grow: a tier-4 mission has more enemy buildings and army than the tier-1 first mission
//   - survival at tier 4 has scripted waves (created at a wave point, ordered to attack); commando has no enemy
//     base but its target building; three_way_choice has two enemy factions, each with a base
//   - the timed raid's victory location holds the enemy's main base only (check-mission passes)
//   - the pool check of the repo's own maps with zerg, terran and protoss enemies: protoss buildings powered, wave
//     starting points outside the safe radius and ordered to attack, no squad above 14 (review of T052)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const DIR = path.join(LOCAL_WS, "..", "deployment");
const USER = { "X-User-Id": "deploytest" };
const SC = "taros_iv";
const LIMIT = 8;
// Mission 2 on: with eight missions, tiers 2, 2, 3, 3, 4, 4 (the climax, one before the last) and 2 (the last).
const TYPES = ["annihilation", "resource_quota", "timed_raid", "three_way_choice", "survival", "assassination", "commando"];

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

async function download(json, name) {
  const dl = await call(B, "GET", json.downloadUrl, { headers: USER, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return scx;
}

// T122: the ranges with the mission's opponent composition (ffa, coalition scale the enemy from the middle phase on),
// from its saved spec
function compositionOf(missionId) {
  const f = path.join(LOCAL_WS, "campaign", "users", USER["X-User-Id"], "scenarios", SC, "generated_specs", `${missionId}_Terran.json`);
  if (!fs.existsSync(f)) return "";
  const spec = JSON.parse(fs.readFileSync(f, "utf8"));
  return (spec.compositionStrength ?? spec.composition) || "";
}

function forces(scx, tier, type, role, composition = "") {
  const r = spawnSync("dotnet", [SCXTOOL, "count-forces", scx, String(tier), type, role || "normal", ...(composition ? [composition] : [])], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
}

test("the enemy starts with the rule table's forces for each tier and mission type (T052)", async () => {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  const first = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race: "Terran", missionLimit: LIMIT, enableVoice: false } });
  assert.equal(first.status, 200, first.text);
  const missions = [first.json];
  for (const type of TYPES) {
    const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: String(LIMIT) });
    const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: LIMIT } });
    assert.equal(w.status, 200, w.text);
    const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER });
    assert.ok(!st.json.worldState.endingReached, `the campaign ended before ${type}`);
    const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId: SC, nodeId: st.json.worldState.selectedNodeId, missionLimit: LIMIT, enableVoice: false, debugMissionType: type } });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.missionType, type);
    missions.push(r.json);
  }

  const rows = [];
  for (const [i, m] of missions.entries()) {
    assert.ok(m.difficultyTier >= 1 && m.difficultyTier <= 4, JSON.stringify({ tier: m.difficultyTier }));
    const scx = await download(m, `m${i + 1}_${m.missionType}.scx`);
    const comp = compositionOf(m.missionId);
    const f = forces(scx, m.difficultyTier, m.missionType, m.missionRole, comp);
    rows.push({ n: i + 1, type: m.missionType, tier: m.difficultyTier, role: m.missionRole, comp, ...f });
    const label = `mission ${i + 1} ${m.missionType} tier ${m.difficultyTier} (${m.missionRole}${comp ? ", " + comp : ""})`;
    assert.ok(f.Ranges, `${label}: no ranges`);
    assert.deepEqual(f.Problems, [], `${label}: ${JSON.stringify(f)}`);
    for (const k of ["Buildings", "Defense", "Army"]) {
      const [lo, hi] = f.Ranges[k];
      assert.ok(f[k] >= (k === "Buildings" && m.missionType === "commando" ? Math.max(lo, 1) : lo) && f[k] <= Math.max(lo, hi), `${label}: ${k} ${f[k]} not in ${lo}~${hi}`);
    }
    const check = spawnSync("dotnet", [SCXTOOL, "check-mission", scx], { encoding: "utf8" });
    assert.equal(check.status, 0, `${label}: ${check.stdout}${check.stderr}`);
  }
  console.log(rows.map(r => `  ${r.n} ${r.type} T${r.tier} ${r.role}: 건물 ${r.Buildings} 방어 ${r.Defense} 병력 ${r.Army} 본부 ${r.Bases} 웨이브 ${r.Waves} (범위 ${JSON.stringify(r.Ranges)})`).join("\n"));

  // the curve: the first mission is tier 1, a tier-4 mission has more
  const t1 = rows[0], t4 = rows.filter(r => r.tier === 4);
  assert.equal(t1.tier, 1);
  assert.ok(t4.length >= 1, JSON.stringify(rows.map(r => r.tier)));
  for (const r of t4) {
    if (r.type === "commando") continue;
    assert.ok(r.Army > t1.Army, `tier 4 ${r.type} army ${r.Army} <= tier 1 ${t1.Army}`);
  }
  const byType = Object.fromEntries(rows.slice(1).map(r => [r.type, r]));
  assert.ok(byType.survival.Waves > 0, `survival tier ${byType.survival.tier}: no waves`);
  assert.equal(byType.commando.Bases, 0, "commando: an enemy base");
  assert.ok(byType.commando.Buildings >= 1, "commando: no target building");
  assert.equal(byType.three_way_choice.EnemyFactions, 2, "three_way_choice: not two enemy factions");
  assert.ok(byType.three_way_choice.Bases >= 2, "three_way_choice: a faction without a base");
});

// T052 review: the pool check on the repo's own maps (no official pool needed), the enemy race in turn: protoss
// buildings in their pylons' power, nothing of the enemy in the safe radius, wave starting points outside it and
// ordered to attack, and no squad above placement.squadLargestMax (14), as check-pool-missions counts them.
test("the pool check of the repo's maps passes with zerg, terran and protoss enemies (T052)", () => {
  const pool = path.join(LOCAL_WS, "base_maps", "original");
  const csv = path.join(DIR, "pool-counts.csv");
  const r = spawnSync("dotnet", [SCXTOOL, "check-pool-missions", pool], {
    encoding: "utf8", env: { ...process.env, SCI_POOL_COUNTS: csv, SCI_POOL_ONLY: "" }, maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /전원 밖|안전 반경|웨이브|한데 뭉친/, r.stdout);
  const rows = fs.readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = rows.shift().split(",");
  const at = k => head.indexOf(k);
  const races = new Set();
  for (const line of rows) {
    const m = line.match(/^(\d+),(\w+),(\w+),"[^"]*",(.*)$/);
    assert.ok(m, line);
    races.add(m[2]);
    const v = m[4].split(",").map(Number);
    assert.ok(v[at("largestSquad") - 4] <= 14, `${line}: a squad above 14`);
  }
  assert.deepEqual([...races].sort(), ["Protoss", "Terran", "Zerg"]);
});
