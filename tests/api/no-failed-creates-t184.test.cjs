// T184: the user saw the game's error text again and again on a T179 test map: a bunker made by trigger where it could
// not stand, tried again on every trigger run (Preserve Trigger).
//   - a building made by trigger waits until its spot is empty (no unit of any player, no critter of the map), is tried
//     made by one trigger a spot that runs once (cleared in each of three parts of its window); the mission check
//     refuses any other way
//   - a test map (build-ladder-match) shows the game time at the top: the countdown timer paused and set to the game
//     second; --clock=off leaves it out, and a mission the server makes never has it
//   - --defense=none: no defense made by trigger; the melee mode has none (the melee script builds its own)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const MAPS = path.join(ROOT, "scenarios", "starleague_2001", "maps");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "no-failed-creates-t184") : "";
const DEFENSE = [124, 125, 144, 146, 156, 162];
const HALLS = [106, 131, 154];

function tool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

function triggers(file) {
  const chk = file + ".chk";
  assert.equal(tool("dump-chk", file, chk).status, 0);
  const b = fs.readFileSync(chk);
  let trig = null;
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); if (n === "TRIG") trig = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  const out = [];
  for (let t = 0; t + 2400 <= trig.length; t += 2400) {
    const conds = [], acts = [];
    for (let c = 0; c < 16; c++) { const o = t + c * 20, type = trig[o + 15]; if (type) conds.push({ type, loc: trig.readUInt32LE(o), grp: trig.readUInt32LE(o + 4), amt: trig.readUInt32LE(o + 8), u: trig.readUInt16LE(o + 12), cmp: trig[o + 14] }); }
    for (let a = 0; a < 64; a++) { const o = t + 320 + a * 32, type = trig[o + 26]; if (type) acts.push({ type, loc: trig.readUInt32LE(o), time: trig.readUInt32LE(o + 12), u: trig.readUInt16LE(o + 24), script: trig.toString("latin1", o + 20, o + 24), n: trig[o + 27] }); }
    out.push({ conds, acts, players: [...trig.subarray(t + 2372, t + 2380)] });
  }
  return out;
}

function build(name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = tool("build-ladder-match", MAPS, "neo_jungle_story.scx", DIR, name, ...args);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /미션 점검 문제 없음/);
  return { out: r.out, trig: triggers(path.join(DIR, name)) };
}

test("a building made by trigger waits for an empty spot, one trigger a spot, never repeated (T184)", { skip: !enabled }, () => {
  const m = build("t184_make.scx", ["Zerg", "SW", "Terran", "NE", "8", "standard", "t", "--gifts=480:11x2", "--clock=off"]);
  const makes = m.trig.filter(t => t.acts.some(a => a.type === 44 && (DEFENSE.includes(a.u) || HALLS.includes(a.u))));
  assert.ok(makes.length >= 10, `${makes.length} building triggers`);
  const perSpot = {};
  for (const t of makes) {
    const c = t.acts.find(a => a.type === 44 && (DEFENSE.includes(a.u) || HALLS.includes(a.u)));
    assert.ok(!t.acts.some(a => a.type === 3), "a building create preserved");
    for (const slot of [0, 1]) assert.ok(t.conds.some(x => x.type === 3 && x.grp === slot && x.u === 229 && x.cmp === 1 && x.amt === 0 && x.loc === c.loc), `no empty check of P${slot + 1} for ${c.u}`);
    perSpot[c.loc] = (perSpot[c.loc] || 0) + 1;
  }
  assert.ok(Object.values(perSpot).every(n => n === 1), JSON.stringify(perSpot));
  // no trigger in the map repeats a Create Unit of a building
  assert.ok(!m.trig.some(t => t.acts.some(a => a.type === 3) && t.acts.some(a => a.type === 44 && (DEFENSE.includes(a.u) || HALLS.includes(a.u)))));
});

test("a test map's clock: the countdown timer paused and set to the game second; off with --clock=off and in the server's matches (T184)", { skip: !enabled }, () => {
  const m = build("t184_clock.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard"]);
  assert.match(m.out, /\[시계\]/);
  const clock = m.trig.filter(t => t.acts.some(a => a.type === 14));
  assert.equal(clock.length, 45 * 60 / 2, "every second second for 45 minutes");
  for (const t of clock) {
    const at = t.conds.find(c => c.type === 12 && c.cmp === 0).amt;
    assert.equal(t.conds.length, 1);
    assert.equal(t.acts.find(a => a.type === 14).time, at, "the timer shows the game second");
    assert.equal(t.players[0], 1, "the player's trigger");
    assert.ok(!t.acts.some(a => a.type === 3));
  }
  assert.ok(clock.find(t => t.conds[0].amt === 2).acts.some(a => a.type === 54), "the timer paused");
  const off = build("t184_noclock.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "--clock=off"]);
  assert.equal(off.trig.filter(t => t.acts.some(a => a.type === 14 || a.type === 54)).length, 0);
  // a match as the server makes it (build-tournament-match) has no clock
  const r = tool("build-tournament-match", ROOT, "starleague_2001", "Terran", "t1", DIR, "t184_server.scx");
  assert.equal(r.status, 0, r.out);
  assert.equal(triggers(path.join(DIR, "t184_server.scx")).filter(t => t.acts.some(a => a.type === 14 || a.type === 54)).length, 0);
});

test("--defense=none: no defense made by trigger (T184; T187: the melee AI is every level's, its defense made up by trigger)", { skip: !enabled }, () => {
  const m = build("t184_defense.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "t", "--clock=off", "--defense=none"]);
  assert.equal(m.trig.filter(t => t.acts.some(a => a.type === 44 && DEFENSE.includes(a.u))).length, 0);
  assert.ok(m.trig.some(t => t.acts.some(a => a.type === 16 && a.script === "TARx")), "the bases still come");
});
