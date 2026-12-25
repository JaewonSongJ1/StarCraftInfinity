// T180: the enemy's main base and natural keep a defense of their own, placed in the map from the start.
//   - the rule table's tiers.enemy.baseDefense grows from tier 1 to 4 (main, natural, terran tanks, bunker marines)
//   - pool check of part of the repo's maps: every mission with an enemy main base has defense buildings by its town
//     hall (12 tiles), more at the higher tiers; a terran main has sieged tanks and its bunkers' marines go in at the
//     start ("Enter Closest Bunker" over them); no defense building is made by trigger in a campaign mission
//   - the T052 test's odd failure: a protoss commando side (no main base) put a pylon of its own down for a cannon
//     with no powered spot and went one building over its plan; the pool check now counts the buildings against the
//     plan, and the case that failed (Mallrats, seed 0) passes
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS && path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const DIR = LOCAL_WS && path.join(LOCAL_WS, "..", "base-defense-t180");
const POOL = LOCAL_WS && path.join(LOCAL_WS, "base_maps", "original");
const RULES = path.join(__dirname, "..", "..", "scenarios", "mission_difficulty_profiles.json");
const enabled = !!LOCAL_WS && fs.existsSync(POOL || "");

const HALLS = [106, 131, 132, 133, 154];
const DEFENSE = [124, 125, 144, 146, 162];
const BUILDING_DEFENSE = [124, 125, 144, 146, 162];

function pool(env, keep) {
  const r = spawnSync("dotnet", [SCXTOOL, "check-pool-missions", POOL, ...(keep ? [keep] : [])], {
    encoding: "utf8", env: { ...process.env, SCI_POOL_ONLY: "", SCI_POOL_PART: "", SCI_POOL_TYPES: "", SCI_POOL_SEED: "", ...env }, maxBuffer: 1 << 26 });
  return r;
}

function chk(scx) {
  const out = scx + ".chk";
  const r = spawnSync("dotnet", [SCXTOOL, "dump-chk", scx, out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const b = fs.readFileSync(out), s = {};
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); s[n] = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  const units = [];
  for (let o = 0; o + 36 <= s.UNIT.length; o += 36) units.push({ x: s.UNIT.readUInt16LE(o + 4), y: s.UNIT.readUInt16LE(o + 6), id: s.UNIT.readUInt16LE(o + 8), owner: s.UNIT[o + 16] });
  const acts = [];
  for (let t = 0; t + 2400 <= s.TRIG.length; t += 2400)
    for (let a = 0; a < 64; a++) {
      const o = t + 320 + a * 32;
      acts.push({ type: s.TRIG[o + 26], loc: s.TRIG.readUInt32LE(o), u: s.TRIG.readUInt16LE(o + 24), script: s.TRIG.toString("latin1", o + 20, o + 24) });
    }
  return { units, acts };
}

test("the rule table's base defense grows from tier 1 to 4 (T180)", () => {
  const rules = JSON.parse(fs.readFileSync(RULES, "utf8"));
  const bd = [1, 2, 3, 4].map(t => rules.tiers[t].enemy.baseDefense);
  for (const k of ["main", "natural", "tanks"]) for (let t = 1; t < 4; t++) assert.ok(bd[t][k][0] >= bd[t - 1][k][0] && bd[t][k][1] >= bd[t - 1][k][1], `${k} tier ${t + 1}`);
  assert.deepEqual(bd[0].natural, [0, 0], "tier 1: no natural defense");
  assert.deepEqual(bd[0].tanks, [0, 0], "tier 1: no tanks");
  // the main's defense comes out of the tier's total
  for (let t = 1; t <= 4; t++) assert.ok(rules.tiers[t].enemy.defense[0] >= bd[t - 1].main[1], `tier ${t}: the total holds the main's`);
});

test("an enemy main base keeps defense by its town hall, terran tanks and filled bunkers, all placed from the start (T180)", { skip: !enabled }, () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  const keep = path.join(DIR, "keep");
  fs.mkdirSync(keep, { recursive: true });
  const csv = path.join(DIR, "counts.csv");
  const r = pool({ SCI_POOL_PART: "0/4", SCI_POOL_COUNTS: csv }, keep);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /문제 0개/);
  const rows = fs.readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/).slice(1).map(l => l.split(","));
  const files = fs.readdirSync(keep).filter(f => /^CHECK_.*\.scx$/.test(f)).sort((a, b) => +a.match(/_(\d+)\.scx$/)[1] - +b.match(/_(\d+)\.scx$/)[1]);
  assert.equal(files.length, rows.length);
  const byTier = { 1: [], 2: [], 3: [], 4: [] };
  let terranHigh = 0;
  files.forEach((f, i) => {
    const tier = +rows[i][0], race = rows[i][1];
    const m = chk(path.join(keep, f));
    const mine = m.units.filter(u => u.owner === 1);
    const start = m.units.find(u => u.id === 214 && u.owner === 1);
    const halls = mine.filter(u => HALLS.includes(u.id));
    assert.ok(halls.length > 0, `${f}: no enemy base`);
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / 32;
    const main = start ? halls.slice().sort((a, b) => d(a, start) - d(b, start))[0] : halls[0];
    const near = mine.filter(u => DEFENSE.includes(u.id) && d(u, main) <= 12).length;
    assert.ok(near >= 2, `${f} (tier ${tier} ${race}): ${near} defense buildings by the main`);
    byTier[tier].push(near);
    // nothing of the defense made by trigger in a campaign mission
    assert.ok(!m.acts.some(a => a.type === 44 && BUILDING_DEFENSE.includes(a.u)), `${f}: a defense building made by trigger`);
    if (race === "Terran" && tier >= 3) {
      terranHigh++;
      assert.ok(mine.some(u => u.id === 30 && d(u, main) <= 14), `${f}: no sieged tank by the main`);
      const bunkers = mine.filter(u => u.id === 125 && d(u, main) <= 12).length;
      if (bunkers > 0) {
        assert.ok(mine.some(u => u.id === 0 && d(u, main) <= 14), `${f}: no marine by the main's bunkers`);
        assert.ok(m.acts.some(a => a.type === 16 && a.script === "EnBk"), `${f}: the marines are not sent into the bunkers`);
      }
    }
  });
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  const want = { 1: 2, 2: 4, 3: 6, 4: 8 };
  for (const t of [1, 2, 3, 4]) if (byTier[t].length) assert.ok(avg(byTier[t]) >= want[t], `tier ${t}: ${avg(byTier[t]).toFixed(1)} by the main on average`);
  assert.ok(terranHigh > 0, "no terran mission of tier 3-4 in the part");
});

test("a protoss commando side never goes over its planned buildings (the T052 test's odd failure, T180)", { skip: !enabled }, () => {
  const r = pool({ SCI_POOL_TYPES: "commando", SCI_POOL_ONLY: "Mallrats", SCI_POOL_SEED: "0" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /계획 \d+보다 많음/);
  assert.match(r.stdout, /미션 1종 = \d+개 중 문제 0개/);
});
