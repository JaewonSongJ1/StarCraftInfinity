// T122: the map has the enemy sides of the mission's opponent composition (T121, P019).
//   - mirror: one enemy of the player's own race (a turncoat faction, in a color near its scenario color)
//   - ffa (1:1:1): two enemies, each in a force of its own, so they fight each other too; both must fall to win
//   - coalition (2:1): two enemies in one allied force (allied vision); both must fall to win
//   - with two sides each one's waves come from its own base, in turn
//   - opponentMix.strength scales the enemy (ffa 1.15, coalition 0.9), splits it, gives a coalition's player 1.2x
//     the army and the first wave a minute later; not in the early phase and the first mission (as easy as before)
//   - the pool check builds every composition on the repo's maps with no problems
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { baseUrl, call, forceableNode } = require("../helpers/api.cjs");
const { checkPoolInParts } = require("./pool-parts.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "multi-enemy-t122") : "";
const USER_ID = "multienemy122";
const USER = { "X-User-Id": USER_ID };
const SC = "taros_iv";
const GAME_COLORS = [[244, 4, 4], [12, 72, 204], [44, 180, 148], [136, 64, 156], [248, 140, 20], [112, 48, 20], [204, 224, 208], [252, 252, 56]];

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

function readMission(file) {
  const s = sections(fs.readFileSync(file));
  const human = [...s.OWNR].indexOf(6);
  const enemies = [...Array(8).keys()].filter(o => s.OWNR[o] === 5 && s.FORC[o] !== s.FORC[human]);
  const units = [];
  for (let o = 0; o + 36 <= s.UNIT.length; o += 36)
    units.push({ x: s.UNIT.readUInt16LE(o + 4), y: s.UNIT.readUInt16LE(o + 6), id: s.UNIT.readUInt16LE(o + 8), owner: s.UNIT[o + 16] });
  const waves = [];
  for (let t = 0; t + 2400 <= s.TRIG.length; t += 2400)
    for (let k = 0; k < 64; k++) {
      const a = t + 320 + k * 32;
      // Order: attack (wave), from its starting location
      if (s.TRIG[a + 26] === 46 && s.TRIG[a + 27] === 2) waves.push({ owner: s.TRIG.readUInt32LE(a + 16), loc: s.TRIG.readUInt32LE(a) });
    }
  const loc = n => { const o = (n - 1) * 20; return { x: (s.MRGN.readUInt32LE(o) + s.MRGN.readUInt32LE(o + 8)) / 2, y: (s.MRGN.readUInt32LE(o + 4) + s.MRGN.readUInt32LE(o + 12)) / 2 }; };
  return { s, human, enemies, units, waves, loc, side: o => s.SIDE[o], force: o => s.FORC[o], forceFlags: f => s.FORC[16 + f], color: o => s.COLR[o] };
}

function nearestColor(hex, taken) {
  const v = parseInt(hex.replace("#", ""), 16), w = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  return [...Array(8).keys()].filter(c => !taken.includes(c))
    .sort((a, b) => GAME_COLORS[a].reduce((t, x, i) => t + (x - w[i]) ** 2, 0) - GAME_COLORS[b].reduce((t, x, i) => t + (x - w[i]) ** 2, 0) || a - b)[0];
}

const plan = (tier, type, role, comp) =>
  JSON.parse(execFileSync("dotnet", [SCXTOOL, "difficulty-plan", String(tier), type, role || "-", ...(comp ? [comp] : [])], { encoding: "utf8", cwd: LOCAL_WS }));

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("opponentMix.strength scales the enemy, splits it and helps the player of a coalition", { skip: !enabled }, () => {
  for (const tier of [2, 3, 4]) {
    const base = plan(tier, "survival"), ffa = plan(tier, "survival", null, "ffa"), co = plan(tier, "survival", null, "coalition"), mirror = plan(tier, "survival", null, "mirror");
    const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `tier ${tier} ${what}: ${a} / ${b}`);
    close(mirror.Army.Max, base.Army.Max, "mirror army");
    close(ffa.Army.Min, base.Army.Min * 1.15, "ffa army");
    close(ffa.Buildings.Max, base.Buildings.Max * 1.15, "ffa buildings");
    assert.deepEqual(ffa.FactionSplit, [0.55, 0.45]);
    close(co.Army.Max, base.Army.Max * 0.9, "coalition army");
    assert.deepEqual(co.FactionSplit, [0.6, 0.4]);
    assert.equal(co.Player.Army, Math.round(base.Player.Army * 1.2));
    assert.equal(co.Waves.FirstAtSec, base.Waves.FirstAtSec + 60);
    assert.equal(ffa.Waves.FirstAtSec, base.Waves.FirstAtSec);
    assert.equal(ffa.Player.Army, base.Player.Army);
  }
});

test("the pool check builds mirror, ffa and coalition missions on every repo map with the sides they ask for", { skip: !enabled }, async () => {
  // the three compositions and their parts side by side (T136)
  const comps = ["mirror", "ffa", "coalition"];
  const keepOf = comp => path.join(DIR, `pool-${comp}`);
  const runs = await checkPoolInParts(SCXTOOL, comps.map(comp => ({ pool: REPO_MAPS, keep: keepOf(comp), env: { SCI_POOL_COMP: comp } })));
  for (const [i, comp] of comps.entries()) {
    const keep = keepOf(comp), r = runs[i];
    assert.ok(r.ok, `${comp}: ${r.problems.join("; ")}\n${r.out.split("\n").filter(l => /\.scx \/ /.test(l)).slice(0, 8).join("\n")}`);
    let n = 0;
    for (const f of fs.readdirSync(keep).filter(f => /^CHECK_.*\.scx$/.test(f) && !f.includes("ally_rescue"))) {
      const m = readMission(path.join(keep, f));
      n++;
      if (comp === "mirror") {
        assert.equal(m.enemies.length, 1, f);
        assert.equal(m.side(m.enemies[0]), m.side(m.human), `${f}: the enemy is of the player's race`);
        continue;
      }
      assert.equal(m.enemies.length, 2, f);
      const [a, b] = m.enemies;
      if (comp === "ffa") {
        assert.notEqual(m.force(a), m.force(b), `${f}: ffa enemies in one force`);
        for (const e of m.enemies) assert.equal(m.forceFlags(m.force(e)) & 0x02, 0, `${f}: an ffa enemy's force is allied`);
      } else {
        assert.equal(m.force(a), m.force(b), `${f}: coalition enemies in two forces`);
        assert.equal(m.forceFlags(m.force(a)), 0x0e, `${f}: coalition force not allied with shared vision`);
      }
      // both enemies have a main base of their own
      for (const e of m.enemies) assert.ok(m.units.some(u => u.owner === e && [106, 131, 132, 133, 154].includes(u.id)) || f.includes("commando"), `${f}: no base for player ${e + 1}`);
    }
    assert.ok(n >= 140, `${comp}: ${n} missions`);
  }
});

async function startWorld(race) {
  const B = baseUrl("SCI_LOCAL_BASE");
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
}

async function nextMission(comp, type) {
  const B = baseUrl("SCI_LOCAL_BASE");
  const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: "10" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(w.status, 200, w.text);
  const ws = (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState;
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId: SC, nodeId: forceableNode(ws), missionLimit: 10, enableVoice: false, debugMissionType: type, debugComposition: comp } });
  assert.equal(r.status, 200, r.text);
  const after = (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState;
  const offer = after.currentTurnPlan.missionOffers.find(o => o.nodeId === after.selectedNodeId);
  const specFile = path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", SC, "generated_specs", `${r.json.missionId}_Terran.json`);
  return { r: r.json, offer, specFile, spec: JSON.parse(fs.readFileSync(specFile, "utf8")) };
}

test("a campaign mission of each composition has its sides, forces, colors, victory and waves", { skip: !enabled }, async () => {
  const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", SC, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  await startWorld("Terran");
  // missions 2-4 of 10 are the early phase (no strength), mission 5 the middle
  for (const [comp, type] of [["mirror", "annihilation"], ["ffa", "survival"], ["coalition", "survival"], ["coalition", "survival"]]) {
    const { r, offer, spec, specFile } = await nextMission(comp, type);
    const num = +r.missionId.match(/M(\d+)$/)[1];
    assert.equal(spec.compositionStrength, num <= 4 ? "" : comp, `mission ${num}: strength ${spec.compositionStrength}`);
    assert.equal(offer.composition, comp, JSON.stringify(offer));
    assert.equal(spec.composition, comp);
    const enemies = spec.players.filter(p => p.type === "Computer" && p.force !== 0).sort((a, b) => a.slot - b.slot);
    const what = `${comp}: ${enemies.map(p => `${p.slot}:${p.race}:f${p.force}:c${p.color}`)} / slots ${JSON.stringify(offer.enemySlots)}`;
    assert.equal(enemies.length, offer.enemySlots.length, what);
    assert.deepEqual(r.briefingEnemySides, offer.enemySlots.map(s => s.name), what);
    enemies.forEach((p, i) => assert.equal(p.race, offer.enemySlots[i].race, what));
    // colors: none like the player's (purple), the support squad's (teal) or each other's; a turncoat near its own
    const colors = enemies.map(p => p.color);
    assert.ok(colors.every(c => ![3, 2, 4].includes(c)) && new Set(colors).size === colors.length, what);
    const taken = [3, 2, 4];
    offer.enemySlots.forEach((s, i) => {
      if (s.isTraitor) assert.equal(colors[i], nearestColor(scenario.traitorFactions.find(t => t.id === s.traitorId).color, taken), what);
      taken.push(colors[i]);
    });
    assert.deepEqual([...spec.typeConfig.victoryDestroyOwners].sort(), enemies.map(p => p.slot), what);
    if (comp === "mirror") {
      assert.equal(enemies[0].race, "Terran", what);
      continue;
    }
    if (comp === "ffa") {
      assert.deepEqual(enemies.map(p => p.force), [1, 2], what);
      assert.equal(spec.forces[1].allied, false);
    } else {
      assert.deepEqual(enemies.map(p => p.force), [1, 1], what);
      assert.equal(spec.forces[1].allied, true);
      assert.ok(spec.forces[1].name.includes(offer.enemySlots[0].name) && spec.forces[1].name.includes(offer.enemySlots[1].name), spec.forces[1].name);
      const p = plan(r.difficultyTier, "survival", offer.missionRole, num <= 4 ? null : "coalition");
      assert.equal(spec.typeConfig.waves[0].atSec, Math.max(60, p.Waves.FirstAtSec), `mission ${num}: the coalition's first wave (a minute later from the middle phase)`);
    }
    // waves: the two sides in turn, each from its own direction
    const waves = spec.typeConfig.waves;
    assert.ok(waves.length >= 4, `${comp}: ${waves.length} waves`);
    assert.equal(spec.typeConfig.wavesFromOwners, true);
    waves.forEach((w, i) => {
      assert.equal(w.owner, enemies[i % 2].slot, `${comp} wave ${i}`);
      assert.equal(w.direction, i % 2, `${comp} wave ${i}`);
    });
    // built again from the spec (the starts fall differently each time): each side's waves start nearer its own
    // main base than the other side's
    const out = path.join(DIR, comp);
    fs.mkdirSync(out, { recursive: true });
    for (let k = 0; k < 8; k++) {
      execFileSync("dotnet", [SCXTOOL, "build-spec", specFile, path.join(LOCAL_WS, "base_maps", "original"), out], { encoding: "utf8" });
      const m = readMission(path.join(out, spec.outputFile));
      const hq = o => m.units.filter(u => u.owner === o && [106, 131, 132, 133, 154].includes(u.id));
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const nearestHq = (o, at) => Math.min(...hq(o).map(u => dist(u, at)));
      assert.ok(m.waves.length >= 4, `${comp}: ${m.waves.length} wave orders`);
      for (const w of m.waves) {
        const other = enemies.map(p => p.slot).find(s => s !== w.owner);
        const at = m.loc(w.loc);
        assert.ok(nearestHq(w.owner, at) < nearestHq(other, at), `${comp} build ${k} on ${spec.baseMap}: player ${w.owner + 1}'s wave at (${at.x},${at.y}) is nearer the other side's base`);
      }
    }
  }
});

test.after(async () => {
  if (!enabled) return;
  await call(baseUrl("SCI_LOCAL_BASE"), "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
});
