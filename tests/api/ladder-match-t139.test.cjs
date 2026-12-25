// T139 (prototype): a 1:1 tournament match (ScxTool build-ladder-match). Each side starts with its main building on a
// start location, four workers and 50 minerals; the other starts stay empty; the map's terrain and resources stay as
// they are. The computer's strength comes from stock means only: its AI script, resources each minute, timed attacks.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const MAP = "(4)Avalon0.92_4002b1d9c8.scx";
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "ladder-match-t139") : "";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

function sections(file) {
  const chk = path.join(DIR, path.basename(file) + ".chk");
  assert.equal(scxTool("dump-chk", file, chk).status, 0);
  const b = fs.readFileSync(chk), s = {};
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); s[n] = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  return s;
}

const units = u => { const o = []; for (let i = 0; i + 36 <= u.length; i += 36) o.push({ x: u.readUInt16LE(i + 4), y: u.readUInt16LE(i + 6), id: u.readUInt16LE(i + 8), owner: u[i + 16], amount: u.readUInt32LE(i + 20) }); return o; };
const resources = list => list.filter(u => [176, 177, 178, 188].includes(u.id)).map(u => `${u.id},${u.x},${u.y},${u.amount}`).sort();

// every trigger action's type (TRIG: 16 conditions of 20 bytes, then 64 actions of 32 bytes, a trigger 2400 bytes)
function actionTypes(file) {
  const trig = sections(file).TRIG, out = [];
  for (let t = 0; t + 2400 <= trig.length; t += 2400)
    for (let a = 0; a < 64; a++) { const o = t + 320 + a * 32, type = trig[o + 26]; if (type) out.push(type); }
  return out;
}

function build(name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("build-ladder-match", REPO_MAPS, MAP, DIR, name, ...args, "--clock=off");   // T184: no test clock in what the tests read
  assert.equal(r.status, 0, r.out);
  return { file: path.join(DIR, name), out: r.out, verify: scxTool("verify", path.join(DIR, name)).out };
}

test("a 1:1 match starts each side with its main building, four workers and 50 minerals, the other starts empty (T139)", { skip: !enabled }, () => {
  const m = build("T139_match_l1.scx", ["Terran", "NW", "Zerg", "SE", "1"]);
  const s = sections(m.file), base = sections(path.join(REPO_MAPS, MAP));
  const all = units(s.UNIT);
  // two players only: human and computer
  assert.deepEqual([...s.OWNR.subarray(0, 4)], [6, 5, 0, 0]);
  const p1 = all.filter(u => u.owner === 0), p2 = all.filter(u => u.owner === 1);
  assert.ok(!all.some(u => u.owner >= 2 && u.owner < 8), "a unit of an unused player");
  assert.deepEqual(p1.map(u => u.id).sort((a, b) => a - b), [7, 7, 7, 7, 106, 214]);
  assert.deepEqual(p2.map(u => u.id).sort((a, b) => a - b), [41, 41, 41, 41, 42, 131, 214]);
  // the main building stands on the start location
  for (const [side, hq] of [[p1, 106], [p2, 131]]) {
    const start = side.find(u => u.id === 214), b = side.find(u => u.id === hq);
    assert.deepEqual([b.x, b.y], [start.x, start.y]);
  }
  // terrain and resources as on the map
  assert.ok(s.MTXM.equals(base.MTXM), "terrain changed");
  assert.deepEqual(resources(all), resources(units(base.UNIT)));
  // the melee AI, 50 minerals, win by destroying the computer's buildings, lose with none of one's own
  assert.match(m.verify, /RunAI\('ZMCx'/);
  assert.match(m.verify, /SetRes\(P1, 50, type=0\)/);
  assert.match(m.verify, /Victory/);
  assert.match(m.verify, /Defeat/);
  assert.doesNotMatch(m.verify, /Suic/);
  assert.doesNotMatch(m.verify, /c12\(/, "a level 1 computer gets nothing by the clock");
});

test("higher levels add resources each minute and timed attacks; a style shifts them; the melee script on every level (T139, T187)", { skip: !enabled }, () => {
  const l5 = build("T139_match_l5.scx", ["Zerg", "SW", "Terran", "NE", "5", "rush"]);
  // the base script runs at the computer's start (action 16); the attack script without a location (action 15),
  // as real maps run "Suic" (T139 review)
  // T187: the melee script on every level (the user's choice), with more to start with; --ai=insane keeps the old one
  assert.match(l5.verify, /RunAI\('TMCx', loc=\d+\)/);
  assert.match(l5.verify, /SetRes\(P2, 450, type=0\); SetRes\(P2, 100, type=1\); RunAI\('TMCx'/);
  const old = build("T139_match_l5i.scx", ["Zerg", "SW", "Terran", "NE", "5", "rush", "x", "--ai=insane"]);
  assert.match(old.verify, /RunAI\('TSUx', loc=\d+\)/);
  assert.match(l5.verify, /RunAI\('Suic'\)/);
  assert.doesNotMatch(l5.verify, /RunAI\('Suic', loc=/);
  const actions = actionTypes(l5.file);
  assert.ok(actions.includes(16) && actions.includes(15), JSON.stringify([...new Set(actions)]));
  const lines = l5.verify.split(/\r?\n/).filter(l => /Trig\[\d+\] P\[1\]/.test(l));
  // 45 minutes of bonus: one trigger a minute, minerals and gas
  const bonus = lines.filter(l => /c12\(grp=0,amt=\d+/.test(l) && /SetRes\(P2, 300, type=0\); SetRes\(P2, 120, type=1\)/.test(l));
  assert.equal(bonus.length, 45);
  // the attacks of level 5, with the rush style's two early ones
  const attacks = lines.filter(l => /Suic/.test(l)).map(l => Number(l.match(/amt=(\d+)/)[1]));
  assert.deepEqual(attacks, [270, 420, 660, 900, 1140, 1380]);
  // the macro style attacks three minutes later
  const macro = build("T139_match_l4m.scx", ["Protoss", "NW", "Terran", "SE", "4", "macro"]);
  assert.match(macro.verify, /RunAI\('TMCx'/);
  const late = macro.verify.split(/\r?\n/).filter(l => /Suic/.test(l)).map(l => Number(l.match(/amt=(\d+)/)[1]));
  assert.deepEqual(late, [720, 1020, 1320]);
  // stock triggers only: no EUD (death counts of unit ids beyond the unit table, memory conditions)
  assert.doesNotMatch(l5.verify + macro.verify, /EUD|Memory|c15\(/);
});
