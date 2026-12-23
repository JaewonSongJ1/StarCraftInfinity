// T119: the enemy's units stand where a real opponent would put them, and early missions have no strong air.
//   - tier 1 has no air units at all (placed or in its waves), tier 2 no battlecruisers, carriers or guardians
//   - an air squad holds at most the tier's airSquadMax (2 at tier 2)
//   - most missions send a scout or two on patrol (Order: patrol), and squads are of different sizes
// The pool check of the repo's own maps builds the missions (tier = mission number % 4 + 1).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const AIR = new Set([8, 9, 12, 58, 43, 44, 47, 62, 70, 71, 72]);
const STRONG = new Set([12, 44, 72]);

// Our missions keep scenario.chk uncompressed after the 32-byte MPQ header.
function sections(buf) {
  const s = {};
  for (let p = 32; p + 8 <= buf.length;) {
    const name = buf.toString("latin1", p, p + 4), len = buf.readInt32LE(p + 4);
    if (len < 0 || p + 8 + len > buf.length) break;
    s[name] = buf.subarray(p + 8, p + 8 + len);
    p += 8 + len;
  }
  return s;
}

function mission(file) {
  const s = sections(fs.readFileSync(file));
  const human = [...s.OWNR].indexOf(6);
  const enemy = o => o < 8 && s.OWNR[o] === 5 && s.FORC[o] !== s.FORC[human];
  const units = [];
  for (let o = 0; o + 36 <= s.UNIT.length; o += 36)
    units.push({ x: s.UNIT.readUInt16LE(o + 4), y: s.UNIT.readUInt16LE(o + 6), id: s.UNIT.readUInt16LE(o + 8), owner: s.UNIT[o + 16] });
  const army = units.filter(u => enemy(u.owner) && u.id < 106 && ![7, 41, 64].includes(u.id));
  const created = [], patrols = [];
  for (let t = 0; t + 2400 <= s.TRIG.length; t += 2400)
    for (let k = 0; k < 64; k++) {
      const a = t + 320 + k * 32, type = s.TRIG[a + 26];
      if (type === 44) created.push(s.TRIG.readUInt16LE(a + 24));
      if (type === 46 && s.TRIG[a + 27] === 1) patrols.push(s.TRIG.readUInt16LE(a + 24));
    }
  // squads as the check links them: same owner, within 6 tiles on both axes
  const seen = new Set(), squads = [];
  for (const u of army) {
    if (seen.has(u)) continue;
    seen.add(u);
    const q = [u], members = [];
    while (q.length) {
      const x = q.pop(); members.push(x);
      for (const y of army) if (!seen.has(y) && y.owner === x.owner && Math.abs(y.x - x.x) <= 192 && Math.abs(y.y - x.y) <= 192) { seen.add(y); q.push(y); }
    }
    squads.push(members);
  }
  return { army, created, patrols, squads };
}

test("early missions have no strong air, air squads stay small, scouts patrol and squads differ in size (T119)", { skip: !enabled }, () => {
  const keep = path.join(LOCAL_WS, "..", "placement-t119");
  fs.rmSync(keep, { recursive: true, force: true });
  const out = execFileSync("dotnet", [SCXTOOL, "check-pool-missions", REPO_MAPS, keep], { encoding: "utf8" });
  assert.match(out, /중 문제 0개/);
  let missions = 0, withPatrol = 0;
  const sizes = new Set();
  for (const f of fs.readdirSync(keep).filter(f => /^CHECK_.*_\d{4}\.scx$/.test(f))) {
    const n = +f.match(/_(\d{4})\.scx$/)[1], tier = n % 4 + 1;
    const m = mission(path.join(keep, f));
    missions++;
    if (m.patrols.length > 0) withPatrol++;
    for (const sq of m.squads) sizes.add(sq.length);
    if (tier === 1) {
      assert.equal(m.army.filter(u => AIR.has(u.id)).length, 0, `${f}: air units at tier 1`);
      assert.equal(m.created.filter(id => AIR.has(id)).length, 0, `${f}: air units in tier 1 waves`);
    }
    if (tier <= 2) {
      assert.equal(m.army.filter(u => STRONG.has(u.id)).length, 0, `${f}: strong air at tier ${tier}`);
      assert.equal(m.created.filter(id => STRONG.has(id)).length, 0, `${f}: strong air in tier ${tier} waves`);
      for (const sq of m.squads) {
        const air = sq.filter(u => AIR.has(u.id)).length;
        assert.ok(air <= 2, `${f}: an air squad of ${air} at tier ${tier}`);
      }
    }
  }
  assert.ok(missions >= 150, `${missions} missions`);
  assert.ok(withPatrol >= missions * 0.6, `patrols in ${withPatrol} of ${missions} missions`);
  assert.ok(sizes.size >= 6, `squad sizes ${[...sizes].sort((a, b) => a - b)}`);
});
