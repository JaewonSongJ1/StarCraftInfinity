// T149: on a map whose starts are not joined on the ground (Neo Hall of Valhalla 2.0: cliffs close every main), the
// computer runs the melee script, whose island program builds transports and air units, instead of the campaign
// insane script, which has none; and at its attack times air units made at its main fly at the player's start.
// Maps joined on the ground get no air waves. T187: they run the melee script too (every level from 2).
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
  const r = scxTool("build-ladder-match", MAPS, map, DIR, name, ...args, "--clock=off");   // T184: no test clock in what the tests read
  assert.equal(r.status, 0, r.out);
  return { out: r.out, ...triggers(path.join(DIR, name)) };
}

const baseScript = m => m.trig.flatMap(t => t.acts).find(a => a.type === 16 && /^[TZP](MC|SU)x$/.test(a.script)).script;
const AIR = new Set([8, 12, 43, 44, 47, 62, 70]);
// an air wave flying alone: made, then sent to attack (T156: a wave at a drop's time flies with the drop instead)
const waves = m => m.trig.filter(t => t.acts.length === 2 && t.acts[0].type === 44 && AIR.has(t.acts[0].u) && t.acts[1].type === 46 && t.acts[1].n === 2);
// T156: the drops' send triggers (a drop switch set, transports made), the first spot's for each time. T187: the drops
// of the game's course (raids) apart: their send triggers keep the transports flying at once to a cap (Command at most)
const isRaid = t => t.conds.some(c => c.type === 2 && c.cmp === 1 && (c.u === 11 || c.u === 69));
function sends(m, raids = false) {
  const byTime = new Map();
  for (const t of m.trig) {
    if (!t.acts.some(a => a.type === 13 && a.g2 >= 202) || !t.acts.some(a => a.type === 44 && (a.u === 11 || a.u === 69))) continue;
    if (isRaid(t) !== raids) continue;
    const at = t.conds.find(c => c.type === 12 && c.cmp === 0).amt;
    if (!byTime.has(at)) byTime.set(at, t);
  }
  return byTime;
}

test("on Neo Hall of Valhalla the computer runs the melee script's island program; terran gets no made air units (T149, T158)", { skip: !enabled }, () => {
  const m = build("neo_hall_of_valhalla.scx", "T149_v6.scx", ["Zerg", "SW", "Terran", "NE", "6", "standard", "결승 1세트", "--ai-name=임요환", "--player-name=홍진호"]);
  assert.match(m.out, /\[섬\] P2: 플레이어와 지상으로 이어지지 않음 → AI TMCx/);
  assert.equal(baseScript(m), "TMCx");
  // T158: the user found Wraiths flying in early too much: no trigger-made fighting air unit, alone or with a drop
  assert.equal(waves(m).length, 0);
  assert.ok(m.trig.every(t => !t.acts.some(a => a.type === 44 && AIR.has(a.u))), "a made air unit");
  // the drops still come at the attack times from 9:00, each made at the computer's start while its main stands and
  // the player has nothing there, within five minutes, before a gg
  const attacks = m.trig.filter(t => t.acts.some(a => a.type === 15 && a.script === "Suic")).map(t => t.conds[0].amt);
  assert.deepEqual([...sends(m).keys()], attacks.filter(t => t >= 540));
  // T187: terran drops through the game as well, never before 8:00 nor within 1:30 of an island drop
  const raids = [...sends(m, true).keys()];
  assert.ok(raids.length >= 3, JSON.stringify(raids));
  assert.ok(raids.every(r => r >= 480 && attacks.filter(t => t >= 540).every(t => Math.abs(t - r) >= 90)), JSON.stringify(raids));
  for (const [at, t] of sends(m)) {
    const ship = t.acts.find(a => a.type === 44 && a.u === 11);
    assert.equal(t.players[1], 1, "the computer's trigger");
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.cmp === 0 && c.amt === 1 && c.loc === ship.loc));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === ship.loc));
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === at + 300));
    assert.ok(t.conds.some(c => c.type === 11 && c.sw === GG && c.cmp === 3));
  }
});

test("zerg keeps its air waves from 12:00 only; protoss none; none below level 4; a ground map has no air waves (T149, T158, T187)", { skip: !enabled }, () => {
  const z = build("neo_hall_of_valhalla.scx", "T149_z8.scx", ["Terran", "NW", "Zerg", "SE", "8"]);
  assert.equal(baseScript(z), "ZMCx");
  // level 8: 6 Mutalisks, from 15:00 2 Guardians and a Devourer; nothing before 12:00
  const byTime = {};
  for (const t of waves(z)) (byTime[t.conds.find(c => c.type === 12 && c.cmp === 0).amt] ??= []).push([t.acts[0].u, t.acts[0].n]);
  const times = Object.keys(byTime).map(Number);
  assert.ok(times.length > 0 && times.every(t => t >= 720), JSON.stringify(times));
  for (const t of times) assert.deepEqual(byTime[t], t >= 900 ? [[43, 6], [44, 2], [62, 1]] : [[43, 6]], `at ${t}`);
  const p = build("neo_hall_of_valhalla.scx", "T149_p5.scx", ["Zerg", "SW", "Protoss", "NE", "5"]);
  assert.equal(baseScript(p), "PMCx");
  assert.equal(waves(p).length, 0);
  assert.ok(sends(p).size > 0 && [...sends(p).values()].every(t => !t.acts.some(a => a.type === 44 && AIR.has(a.u))), "protoss Scouts made");
  const low = build("neo_hall_of_valhalla.scx", "T149_z3.scx", ["Terran", "SW", "Zerg", "NE", "3"]);
  assert.equal(baseScript(low), "ZMCx");
  assert.equal(waves(low).length, 0);
  // joined on the ground: no air waves (T187: the melee script on every level)
  const j = build("neo_jungle_story.scx", "T149_j7.scx", ["Zerg", "SW", "Terran", "NE", "7"]);
  assert.equal(baseScript(j), "TMCx");
  assert.equal(waves(j).length, 0);
  assert.doesNotMatch(j.out, /\[섬\]/);
});
