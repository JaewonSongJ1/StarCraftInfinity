// T187: the user played T184's test maps and chose the melee AI (its units handled better), but found the insane AI's
// early attack sharper, wanted the terran champion's drops all game long, more defense where it is needed (zerg mostly
// sunken, protoss cannons at the bases) and no second town hall at a terran or protoss base.
//   - the early attack: the insane scripts' first attack, made at the computer's main (gone in T189: no units given)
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

// T189: what the computer gets by trigger on a ground map: defenses (at an empty spot), a bunker's Marines, a base's
// workers, Dropships (the gift and the drops) and the drops' loads (landing at a spot once a Dropship is in). Nothing
// given for an attack: the user found units given to rush too hard for beginners
const DEFENSE = [124, 125, 144, 146, 156, 162], WORKER = [7, 41, 64];
function givenOtherwise(m) {
  const odd = [];
  for (const t of m.trig)
    for (const a of t.acts) {
      if (a.type !== 44 || a.g1 !== 1) continue;
      const ok = DEFENSE.includes(a.u) && t.conds.some(c => c.type === 3 && c.u === 229 && c.cmp === 1 && c.amt === 0 && c.loc === a.loc)
        || a.u === 0 && t.conds.some(c => c.type === 3 && c.u === 125 && c.cmp === 0 && c.loc === a.loc)
        || WORKER.includes(a.u)
        || a.u === 11
        || t.conds.some(c => c.type === 11 && c.sw >= 202 && c.cmp === 2) && t.conds.some(c => c.type === 3 && c.u === 11 && c.cmp === 0);
      if (!ok) odd.push(`${a.u}x${a.n} at ${at(t)}`);
    }
  return odd;
}

test("the computer gets no units to attack with: only defenses, bunker Marines, base workers, the gift and the drops (T189)", { skip: !enabled }, () => {
  for (const race of ["Terran", "Zerg", "Protoss"])
    for (const [level, style, extra] of [["2", "standard", []], ["8", "rush", race === "Terran" ? ["--gifts=480:11x2", "--drop-every=150"] : []]]) {
      const m = build("neo_jungle_story.scx", `t189_${race}${level}.scx`, [race === "Zerg" ? "Terran" : "Zerg", "SW", race, "NE", level, style, "x", ...extra]);
      assert.deepEqual(givenOtherwise(m), [], `${race} level ${level}`);
      assert.equal(rushes(m).length, 0, `${race} level ${level}: an early attack`);
      assert.doesNotMatch(m.out, /\[조합\]/);
      // the trigger still makes what it should: defenses, and on the final the drops
      assert.ok(m.trig.some(t => t.acts.some(a => a.type === 44 && DEFENSE.includes(a.u))), race);
      if (race === "Terran" && level === "8") assert.ok(raids(m).length >= 5);
    }
  // the old early attack is not kept by the insane comparison either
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

// T187 review: the defenses read back from a built map: each one is a Create of a defense at a location with "nothing
// there" as its condition; the location is its empty-spot box
const FOOT = { 124: [2, 2], 125: [3, 2], 144: [2, 2], 146: [2, 2], 156: [2, 2], 162: [2, 2] };
function defenses(file) {
  const chk = file + ".chk";
  assert.equal(tool("dump-chk", file, chk).status, 0);
  const b = fs.readFileSync(chk), s = {};
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); s[n] = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  const W = s["DIM "].readUInt16LE(0) * 32, H = s["DIM "].readUInt16LE(2) * 32;
  const box = n => { const o = (n - 1) * 20; return { l: s.MRGN.readUInt32LE(o), t: s.MRGN.readUInt32LE(o + 4), r: s.MRGN.readUInt32LE(o + 8), b: s.MRGN.readUInt32LE(o + 12) }; };
  const list = [];
  for (const t of triggers(file))
    for (const a of t.acts) {
      if (a.type !== 44 || !FOOT[a.u] || !t.conds.some(c => c.type === 3 && c.u === 229 && c.cmp === 1 && c.amt === 0 && c.loc === a.loc)) continue;
      const bx = box(a.loc);
      list.push({ u: a.u, owner: a.g1, at: at(t), box: bx, x: (bx.l + bx.r) / 2, y: (bx.t + bx.b) / 2, w: FOOT[a.u][0] * 32, h: FOOT[a.u][1] * 32 });
    }
  return { list, W, H };
}

test("defenses stand: footprints apart, no other defense's middle in a box or on its edge, the box centred on the building, cannons powered (T187 review)", { skip: !enabled }, () => {
  const maps = [];
  for (const race of ["Terran", "Zerg", "Protoss"]) {
    for (const [map, hc, ac] of [["neo_jungle_story.scx", "SW", "NE"], ["neo_legacy_of_char.scx", "SE", "NW"], ["neo_legacy_of_char.scx", "NW", "SE"], ["ragnarok.scx", "NW", "SE"]]) {
      const name = `t187_d_${race}_${map.slice(0, 8)}_${ac}.scx`;
      build(map, name, [race === "Zerg" ? "Terran" : "Zerg", hc, race, ac, "8"]);
      maps.push([name, race, 8, 5]);
    }
  }
  // a tournament match whose computer had a pylon by the map's edge with no room for a cannon beside it
  tournament("Terran", "t2");
  maps.push(["t187_t2.scx", "Protoss", 5, 3]);
  for (const [name, race, least, leastCannons] of maps) {
    const { list, W, H } = defenses(path.join(DIR, name));
    assert.ok(list.length >= least, `${name}: ${list.length}`);
    for (const d of list) {
      // (c) the box's middle is the building's: the building on the tile grid there, the box inside the map
      assert.equal((d.x - d.w / 2) % 32, 0, `${name}: ${d.u} at ${d.x},${d.y} off the grid`);
      assert.equal((d.y - d.h / 2) % 32, 0, `${name}: ${d.u} at ${d.x},${d.y} off the grid`);
      assert.ok(d.box.l >= 0 && d.box.t >= 0 && d.box.r <= W && d.box.b <= H, `${name}: a box out of the map`);
      assert.ok(d.box.r - d.box.l >= d.w + 32 && d.box.b - d.box.t >= d.h + 32 || d.box.l === 0 || d.box.t === 0 || d.box.r === W || d.box.b === H, `${name}: a small box`);
    }
    for (const a of list) for (const b of list) {
      if (a === b || a.owner !== b.owner) continue;
      // (a) footprints apart
      assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2, `${name}: ${a.u}@${a.x},${a.y} on ${b.u}@${b.x},${b.y}`);
      // (b) no other defense's middle (pylons too) in the box or on its edge
      assert.ok(!(b.x >= a.box.l && b.x <= a.box.r && b.y >= a.box.t && b.y <= a.box.b), `${name}: ${b.u}@${b.x},${b.y} in the box of ${a.u}@${a.x},${a.y}`);
    }
    // (d) each cannon in the power of a pylon made no later; protoss gets cannons
    const cannons = list.filter(d => d.u === 162);
    if (race === "Protoss") assert.ok(cannons.length >= leastCannons, `${name}: ${cannons.length} cannons`);
    for (const c of cannons)
      assert.ok(list.some(y => y.u === 156 && y.owner === c.owner && y.at <= c.at && Math.abs(y.x - c.x) <= 6 * 32 && Math.abs(y.y - c.y) <= 4 * 32), `${name}: cannon ${c.x},${c.y} without power`);
  }
});

test("the docs give the drop and defense timetables and the melee AI as the starleague's (T187)", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs", "TOURNAMENT_SCENARIO.md"), "utf8");
  assert.match(doc, /T187/);
  assert.match(doc, /dropEverySeconds/);
  assert.match(doc, /밀리 AI/);
  assert.doesNotMatch(doc, /--expand=worker/);
});
