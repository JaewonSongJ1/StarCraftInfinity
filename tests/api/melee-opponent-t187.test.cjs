// T187: the user played T184's test maps and chose the melee AI (its units handled better), but found the insane AI's
// early attack sharper, wanted the terran champion's drops all game long, more defense where it is needed (zerg mostly
// sunken, protoss cannons at the bases) and no second town hall at a terran or protoss base.
//   - the early attack: the insane scripts' first attack, made at the computer's main at about its time, smaller lower
//   - terran drops through the game: two Dropships with troops, never before 8:00, more often for the champion (data),
//     rare low, a cap on the transports flying, none once crushed or after the gg, the spots tried in a turning order
//   - a base: the Area Town script builds its own hall (a made hall and the script after it brought a second)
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "melee-opponent-t187") : "";
const GG = 201;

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
  return out;
}

function build(map, name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = tool("build-ladder-match", MAPS, map, DIR, name, ...args, "--clock=off");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /미션 점검 문제 없음/);
  return { out: r.out, trig: triggers(path.join(DIR, name)) };
}

function tournament(race, id) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = tool("build-tournament-match", ROOT, "starleague_2001", race, id, DIR, `t187_${id}.scx`);
  assert.equal(r.status, 0, r.out);
  return { out: r.out, trig: triggers(path.join(DIR, `t187_${id}.scx`)) };
}

const at = t => (t.conds.find(c => c.type === 12 && c.cmp === 0) || {}).amt;
const isRaid = t => t.conds.some(c => c.type === 2 && c.cmp === 1 && c.u === 11);
// the send triggers of the drops of the game's course (a drop switch set, Dropships made)
const raids = m => m.trig.filter(t => isRaid(t) && t.acts.some(a => a.type === 13 && a.g2 >= 202 && a.n === 4) && t.acts.some(a => a.type === 44 && a.u === 11));
const raidTimes = m => [...new Set(raids(m).map(at))].sort((a, b) => a - b);
// the early attack: a made group sent at the player (two actions), not a drop's landing
const rushes = m => m.trig.filter(t => t.players[1] === 1 && t.acts.length === 2 && t.acts[0].type === 44 && t.acts[1].type === 46 && t.acts[1].n === 2
  && t.acts[1].u === t.acts[0].u && !t.conds.some(c => c.type === 11 && c.sw >= 202));

test("the insane AI's early attack on a ground map: by race at its time, half in the round of 16; not on an island map (T187)", { skip: !enabled }, () => {
  const want = { Terran: [360, 0, 16], Zerg: [270, 37, 20], Protoss: [330, 65, 10] };
  for (const [race, [time, uid, full]] of Object.entries(want)) {
    const m = build("neo_jungle_story.scx", `t187_r_${race}.scx`, ["Zerg", "SW", race, "NE", "7"]);
    assert.deepEqual(rushes(m).map(t => [at(t), t.acts[0].u, t.acts[0].n]), [[time, uid, full]], race);
    const t = rushes(m)[0];
    // only while its main stands and the player has nothing there, within five minutes, before a gg (the groups' rules)
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === time + 300));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === 231 && c.cmp === 0 && c.amt === 1));
    const low = build("neo_jungle_story.scx", `t187_r2_${race}.scx`, ["Zerg", "SW", race, "NE", "2"]);
    assert.deepEqual(rushes(low).map(t => t.acts[0].n), [Math.ceil(full / 2)], `${race} level 2`);
  }
  assert.equal(rushes(build("neo_jungle_story.scx", "t187_r1.scx", ["Zerg", "SW", "Terran", "NE", "1"])).length, 0, "level 1 none");
  assert.equal(rushes(build("neo_hall_of_valhalla.scx", "t187_ri.scx", ["Zerg", "SW", "Terran", "NE", "7"])).length, 0, "island none");
  // the old script stays for comparison only, without the early attack (its own came)
  assert.equal(rushes(build("neo_jungle_story.scx", "t187_rx.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "x", "--ai=insane"])).length, 0);
});

test("terran drops through the game: the champion's every 2:30 from the gift drop, others rarer by level; zerg and protoss none (T187)", { skip: !enabled }, () => {
  // the final's set 2 against the champion (the data's dropEverySeconds 150) and the semi-final's terran (level 5)
  const lim = tournament("Zerg", "z5"), semi = tournament("Zerg", "z3"), low = tournament("Zerg", "z1");
  const lt = raidTimes(lim), st = raidTimes(semi), ot = raidTimes(low);
  assert.equal(lt[0], 540 + 150, "the first after the gift drop");
  assert.ok(lt.every(t => t >= 480) && st.every(t => t >= 600) && ot.every(t => t >= 600), "none before 8:00 (10:00 without a gift)");
  assert.ok(lt.length > st.length && st.length > ot.length && ot.length >= 3, `${lt.length} ${st.length} ${ot.length}`);
  const gaps = lt.slice(1).map((t, i) => t - lt[i]);
  assert.ok(new Set(gaps).size >= 3 && gaps.every(g => g >= 120 && g <= 190), `not like a clock: ${gaps}`);
  assert.ok(lt.at(-1) <= 2400);
  for (const t of raids(lim)) {
    // two Dropships made at the computer's main, while it stands and has workers, under the cap, before the gg
    const ships = t.acts.find(a => a.type === 44 && a.u === 11);
    assert.equal(ships.n, 2);
    assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 11 && c.cmp === 1 && c.amt === 4), "at most six flying");
    assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 7 && c.cmp === 0 && c.amt === 3), "not once crushed");
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === 231 && c.cmp === 0 && c.amt === 1 && c.loc === ships.loc), "its main stands");
    assert.ok(t.conds.some(c => c.type === 11 && c.sw === GG && c.cmp === 3), "before the gg");
  }
  // the loads: 6 Marines and 2 Medics, from the final a Siege Tank with 2 Marines and 2 Medics in the second
  const loads = lim.trig.filter(t => t.conds.some(c => c.type === 11 && c.sw >= 202 && c.cmp === 2) && t.acts.some(a => a.type === 44))
    .map(t => Object.fromEntries(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n])));
  assert.ok(loads.some(l => l[0] === 6 && l[34] === 2) && loads.some(l => l[5] === 1 && l[0] === 2), JSON.stringify(loads.slice(0, 4)));
  // zerg and protoss opponents: no drops of the game's course
  for (const [race, id] of [["Terran", "t5"], ["Zerg", "z2"]]) assert.equal(raids(tournament(race, id)).length, 0, id);
});

test("a drop tries the spots from the next one each time, the player's natural among them (T187)", { skip: !enabled }, () => {
  const m = build("neo_jungle_story.scx", "t187_spots.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "x", "--drop-every=150"]);
  assert.match(m.out, /\[드랍\] P2: 드랍 \d+번\(게임 내내 \d+번\), 내릴 자리 4곳/);
  // the first spot each drop tries: its first send trigger in the map's order
  const firsts = [];
  for (const t of raidTimes(m)) {
    const first = m.trig.find(x => isRaid(x) && at(x) === t && x.acts.some(a => a.type === 44 && a.u === 11));
    const ships = first.acts.find(a => a.type === 44 && a.u === 11);
    firsts.push(first.acts.find(a => a.type === 46 && a.u === 11 && a.loc === ships.loc).g2);
  }
  assert.equal(new Set(firsts).size, 4, `the spots in turn: ${firsts}`);
  assert.notEqual(firsts[0], firsts[1]);
});

test("a base: the Area Town script with a worker builds the hall itself; no hall made by trigger, in every race (T187)", { skip: !enabled }, () => {
  for (const [race, hq, worker, script] of [["Terran", 106, 7, "TARx"], ["Protoss", 154, 64, "PARx"], ["Zerg", 131, 41, "ZARx"]]) {
    const m = build("neo_legacy_of_char.scx", `t187_b_${race}.scx`, ["Zerg", "SE", race, "NW", "8"]);
    assert.equal(m.trig.filter(t => t.acts.some(a => a.type === 44 && a.u === hq)).length, 0, `${race}: a town hall made`);
    const runs = m.trig.filter(t => t.acts.some(a => a.type === 16 && a.script === script));
    assert.ok(runs.length >= 2, race);
    for (const t of runs) {
      assert.deepEqual(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n]), [[worker, 1]]);
      assert.ok(!t.acts.some(a => a.type === 3), "once");
      assert.equal(m.trig.filter(x => x.acts.some(a => a.type === 16 && a.script === script && a.loc === t.acts.find(b => b.type === 16).loc)).length, 1, "the script once a spot");
    }
  }
});

test("the docs give the drop and defense timetables and the melee AI as the starleague's (T187)", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs", "TOURNAMENT_SCENARIO.md"), "utf8");
  assert.match(doc, /T187/);
  assert.match(doc, /dropEverySeconds/);
  assert.match(doc, /밀리 AI/);
  assert.doesNotMatch(doc, /--expand=worker/);
});
