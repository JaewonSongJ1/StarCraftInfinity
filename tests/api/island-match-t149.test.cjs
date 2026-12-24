// T149: on a map whose starts are not joined on the ground (Neo Hall of Valhalla 2.0: cliffs close every main), the
// computer runs the melee script, whose island program builds transports and air units, instead of the campaign
// insane script, which has none; and at its attack times air units made at its main fly at the player's start.
// Maps joined on the ground keep the insane script and get no air waves.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const MAPS = path.resolve(__dirname, "..", "..", "scenarios", "starleague_2001", "maps");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "island-match-t149") : "";
const ANY_UNIT = 229, BUILDINGS = 231, GG = 201;

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

function triggers(file) {
  const chk = path.join(DIR, path.basename(file) + ".chk");
  assert.equal(scxTool("dump-chk", file, chk).status, 0);
  const b = fs.readFileSync(chk);
  let trig = null, mrgn = null;
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); if (n === "TRIG") trig = b.subarray(p + 8, p + 8 + z); if (n === "MRGN") mrgn = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  const out = [];
  for (let t = 0; t + 2400 <= trig.length; t += 2400) {
    const conds = [], acts = [];
    for (let c = 0; c < 16; c++) {
      const o = t + c * 20, type = trig[o + 15];
      if (type) conds.push({ type, loc: trig.readUInt32LE(o), grp: trig.readUInt32LE(o + 4), amt: trig.readUInt32LE(o + 8), u: trig.readUInt16LE(o + 12), cmp: trig[o + 14], sw: trig[o + 16] });
    }
    for (let a = 0; a < 64; a++) {
      const o = t + 320 + a * 32, type = trig[o + 26];
      if (type) acts.push({ type, loc: trig.readUInt32LE(o), g1: trig.readUInt32LE(o + 16), g2: trig.readUInt32LE(o + 20), script: trig.toString("latin1", o + 20, o + 24), u: trig.readUInt16LE(o + 24), n: trig[o + 27] });
    }
    out.push({ conds, acts, players: [...trig.subarray(t + 2372, t + 2380)] });
  }
  return { trig: out, mrgn };
}

function build(map, name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("build-ladder-match", MAPS, map, DIR, name, ...args);
  assert.equal(r.status, 0, r.out);
  return { out: r.out, ...triggers(path.join(DIR, name)) };
}

const baseScript = m => m.trig.flatMap(t => t.acts).find(a => a.type === 16 && /^[TZP](MC|SU)x$/.test(a.script)).script;
const waves = m => m.trig.filter(t => t.acts.some(a => a.type === 46));

test("on Neo Hall of Valhalla the computer runs the melee script's island program and sends air waves (T149)", { skip: !enabled }, () => {
  const m = build("neo_hall_of_valhalla.scx", "T149_v6.scx", ["Zerg", "SW", "Terran", "NE", "6", "standard", "결승 1세트", "--ai-name=임요환", "--player-name=홍진호"]);
  assert.match(m.out, /\[섬\] P2: 플레이어와 지상으로 이어지지 않음 → AI TMCx/);
  assert.equal(baseScript(m), "TMCx");
  // the stock all-out attacks stay at their times; each brings Wraiths, and from 15:00 a Battlecruiser
  const attacks = m.trig.filter(t => t.acts.some(a => a.type === 15 && a.script === "Suic")).map(t => t.conds[0].amt);
  const w = waves(m);
  const byTime = {};
  for (const t of w) {
    const [create, order] = t.acts;
    const at = t.conds.find(c => c.type === 12 && c.cmp === 0).amt;
    assert.equal(t.players[1], 1, "the computer's trigger");
    assert.deepEqual([create.type, create.g1], [44, 1]);
    // made at the computer's start, sent (attack) at the player's
    assert.deepEqual([order.type, order.g1, order.u, order.loc, order.n], [46, 1, create.u, create.loc, 2]);
    assert.notEqual(order.g2, order.loc);
    // only while the computer's main stands and the player has nothing there, within five minutes, before a gg
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.cmp === 0 && c.amt === 1 && c.loc === create.loc));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === create.loc));
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === at + 300));
    assert.ok(t.conds.some(c => c.type === 11 && c.sw === GG && c.cmp === 3));
    (byTime[at] ??= []).push([create.u, create.n]);
  }
  assert.deepEqual(Object.keys(byTime).map(Number).sort((a, b) => a - b), attacks);
  for (const at of attacks) assert.deepEqual(byTime[at], at >= 900 ? [[8, 3], [12, 1]] : [[8, 3]], `at ${at}`);
});

test("each race's island waves, none below level 4; a map joined on the ground keeps the insane script (T149)", { skip: !enabled }, () => {
  const z = build("neo_hall_of_valhalla.scx", "T149_z8.scx", ["Terran", "NW", "Zerg", "SE", "8"]);
  assert.equal(baseScript(z), "ZMCx");
  const zu = waves(z).map(t => t.acts[0]);
  assert.ok(zu.some(a => a.u === 43 && a.n === 5) && zu.some(a => a.u === 44 && a.n === 2), JSON.stringify(zu));
  const p = build("neo_hall_of_valhalla.scx", "T149_p5.scx", ["Zerg", "SW", "Protoss", "NE", "5"]);
  assert.equal(baseScript(p), "PMCx");
  assert.ok(waves(p).length > 0 && waves(p).every(t => t.acts[0].u === 70 && t.acts[0].n === 3));
  const low = build("neo_hall_of_valhalla.scx", "T149_t3.scx", ["Zerg", "SW", "Terran", "NE", "3"]);
  assert.equal(baseScript(low), "TMCx");
  assert.equal(waves(low).length, 0);
  // joined on the ground: as before
  const j = build("neo_jungle_story.scx", "T149_j7.scx", ["Zerg", "SW", "Terran", "NE", "7"]);
  assert.equal(baseScript(j), "TSUx");
  assert.equal(waves(j).length, 0);
  assert.doesNotMatch(j.out, /\[섬\]/);
});
