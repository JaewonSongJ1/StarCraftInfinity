// T156: the user played the final's test maps: the computer came "one dropship at a time", Lim Yo-hwan should start
// with two dropships, and the gg came only once all but its gas buildings were gone.
//   - ground maps: each attack time brings a mixed group (front, firepower, support) made at the computer's main
//   - island maps: transports fly to a spot in the player's main the player has nothing in, and each one that
//     arrives brings its load there (one shot down brings nothing), with that time's air wave as escort
//   - strength.startUnits gives the computer extra start units (no player name in the code); transports among them
//     make one early drop, as the ground-map script never loads transports
//   - the gg also comes once the main has fallen and too little is left: no town hall, the main gone, no production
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "match-army-t156") : "";
const ANY_UNIT = 229, MEN = 230, BUILDINGS = 231, GG = 201, BUILT = 200, ANYWHERE = 64;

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

function triggers(trig) {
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

const loc = (mrgn, n) => { const o = (n - 1) * 20; return { l: mrgn.readUInt32LE(o), t: mrgn.readUInt32LE(o + 4), r: mrgn.readUInt32LE(o + 8), b: mrgn.readUInt32LE(o + 12) }; };
const units = b => { const u = []; for (let o = 0; o + 36 <= b.length; o += 36) u.push({ x: b.readUInt16LE(o + 4), y: b.readUInt16LE(o + 6), id: b.readUInt16LE(o + 8), owner: b[o + 16], amount: b.readUInt32LE(o + 20) }); return u; };

function build(map, name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("build-ladder-match", MAPS, map, DIR, name, ...args);
  assert.equal(r.status, 0, r.out);
  const s = sections(path.join(DIR, name));
  return { out: r.out, s, trig: triggers(s.TRIG), all: units(s.UNIT) };
}

const at = t => (t.conds.find(c => c.type === 12 && c.cmp === 0) || {}).amt;
const sw = (t, n, set) => t.conds.some(c => c.type === 11 && c.sw === n && c.cmp === (set ? 2 : 3));
const suicides = m => m.trig.filter(t => t.acts.some(a => a.type === 15 && a.script === "Suic")).map(at);
// a ground attack group: made at the computer's start and sent to attack, no Area Town, not waiting on a drop switch
const squads = m => m.trig.filter(t => t.players[1] === 1 && t.acts.length >= 4 && t.acts.every(a => a.type === 44 || (a.type === 46 && a.n === 2))
  && t.acts.some(a => a.type === 46) && !t.conds.some(c => c.type === 11 && c.sw >= 202));
const sends = m => m.trig.filter(t => t.acts.some(a => a.type === 13 && a.g2 >= 202 && a.n === 4));
const landings = m => m.trig.filter(t => t.conds.some(c => c.type === 11 && c.sw >= 202 && c.cmp === 2));

test("on a ground map each attack time brings a mixed group from the computer's main, sized by level (T156)", { skip: !enabled }, () => {
  const m = build("neo_jungle_story.scx", "T156_j7.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "결승", "--ai-name=상대"]);
  const sq = squads(m);
  assert.deepEqual(sq.map(at), suicides(m), "one group at each all-out attack");
  for (const t of sq) {
    const made = t.acts.filter(a => a.type === 44), home = made[0].loc;
    const counts = Object.fromEntries(made.map(a => [a.u, a.n]));
    // level 7 terran: 12 Marines, 3 Siege Tanks, 3 Medics, and 3 Goliaths from 15:00
    assert.deepEqual(counts, at(t) >= 900 ? { 0: 12, 5: 3, 34: 3, 3: 3 } : { 0: 12, 5: 3, 34: 3 }, `at ${at(t)}`);
    // every kind sent to attack the player's start
    for (const a of made) assert.ok(t.acts.some(o => o.type === 46 && o.u === a.u && o.loc === home && o.g2 !== home && o.n === 2));
    // only while its main stands, the player has nothing there, within five minutes, before a gg
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.cmp === 0 && c.amt === 1 && c.loc === home));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === home));
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === at(t) + 300));
    assert.ok(sw(t, GG, false));
  }
  assert.match(m.out, /\[조합\] P2: 공격 때마다 조합 병력 7번/);
  assert.equal(sends(m).length, 0, "no drop without start transports on a ground map");

  // zerg and protoss groups; an early (rush) attack brings half; levels 1-3 have none
  const z = squads(build("neo_jungle_story.scx", "T156_z8.scx", ["Terran", "SW", "Zerg", "NE", "8", "rush"]));
  const zc = t => Object.fromEntries(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n]));
  assert.deepEqual(zc(z.find(t => at(t) === 270)), { 37: 8, 38: 5, 103: 2 });
  assert.deepEqual(zc(z.find(t => at(t) >= 900)), { 37: 16, 38: 10, 103: 3, 39: 4 });
  const p = squads(build("neo_jungle_story.scx", "T156_p6.scx", ["Terran", "SW", "Protoss", "NE", "6"]));
  assert.deepEqual(zc(p.find(t => at(t) >= 900)), { 65: 5, 66: 5, 68: 1 });
  assert.equal(squads(build("neo_jungle_story.scx", "T156_t3.scx", ["Zerg", "SW", "Terran", "NE", "3"])).length, 0);
});

test("attacks are fewer and bigger: level 8 every four minutes, a rush attack never within 2:30 of another (T156)", { skip: !enabled }, () => {
  const m = build("neo_jungle_story.scx", "T156_l8.scx", ["Zerg", "SW", "Terran", "NE", "8", "rush"]);
  const times = suicides(m);
  assert.deepEqual(times, [270, 420, 660, 900, 1140, 1380, 1620, 1860, 2100]);
  const six = suicides(build("neo_jungle_story.scx", "T156_l6r.scx", ["Zerg", "SW", "Terran", "NE", "6", "rush"]));
  assert.deepEqual(six.slice(0, 3), [270, 450, 720], "7:00 left out next to 7:30");
  for (const t of [times, six]) for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 150, JSON.stringify(t));
});

test("on an island map the attacks are drops into the player's main; each transport that arrives brings its load (T156)", { skip: !enabled }, () => {
  const m = build("neo_hall_of_valhalla.scx", "T156_v6.scx", ["Zerg", "NW", "Terran", "SE", "6", "standard", "결승", "--ai-name=상대"]);
  assert.match(m.out, /\[드랍\] P2: 드랍 6번, 내릴 자리 3곳/);
  const human = m.all.find(u => u.owner === 0 && u.id === 131), ai = m.all.find(u => u.owner === 1 && u.id === 106);
  const resources = m.all.filter(u => [176, 177, 178, 188].includes(u.id));
  const s = sends(m), l = landings(m);
  // where each drop flies: its transports, made at the computer's start, move from there
  const goTo = t => { const ships = t.acts.find(a => a.type === 44 && a.u === 11); return t.acts.find(a => a.type === 46 && a.u === 11 && a.loc === ships.loc).g2; };
  const spots = [...new Set(s.map(goTo))];
  assert.equal(spots.length, 3);
  for (const n of spots) {
    const b = loc(m.s.MRGN, n), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2;
    // in the player's main: 7-15 tiles from its start (by ground; straight here), off the mineral line
    assert.ok(Math.hypot(cx - human.x, cy - human.y) <= 16 * 32, `spot ${n} far from the player's start`);
    assert.ok(resources.every(r => Math.hypot(r.x - cx, r.y - cy) >= 4 * 32), `spot ${n} by a resource`);
  }
  assert.deepEqual([...new Set(s.map(at))], suicides(m), "a drop at each attack time");
  for (const t of s) {
    const T = at(t), ships = t.acts.find(a => a.type === 44 && a.u === 11), home = ships.loc;
    // three transports from 15:00 four (level 6); escort Wraiths, a Battlecruiser from 15:00, waiting at the spot
    assert.equal(ships.n, T >= 900 ? 4 : 3);
    const go = t.acts.find(a => a.type === 46 && a.u === 11 && a.loc === home);
    assert.equal(go.n, 0, "the transports move, not attack");
    const escort = t.acts.filter(a => a.type === 44 && a.u !== 11).map(a => [a.u, a.n]);
    assert.deepEqual(escort, T >= 900 ? [[8, 3], [12, 1]] : [[8, 3]]);
    for (const [u] of escort) assert.ok(t.acts.some(a => a.type === 46 && a.u === u && a.loc === home && a.g2 === go.g2 && a.n === 0));
    // the spot only when the player has nothing round it; nothing appears in front of the player at the computer's main
    const watch = t.conds.find(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.loc !== home);
    assert.ok(watch && watch.amt === 0 && watch.cmp === 1);
    const wb = loc(m.s.MRGN, watch.loc), gb = loc(m.s.MRGN, go.g2);
    assert.ok(wb.l < gb.l && wb.r > gb.r && wb.t < gb.t && wb.b > gb.b, "the watched box is round the landing box");
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.loc === home && c.amt === 1 && c.cmp === 0));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.loc === home && c.amt === 0 && c.cmp === 1));
    assert.ok(sw(t, GG, false));
    // one drop takes one spot: it needs every spot's switch of its time clear and sets its own
    const mine = t.acts.find(a => a.type === 13).g2;
    assert.equal(t.conds.filter(c => c.type === 11 && c.sw >= 202 && c.cmp === 3).length, 3);
    // the landings of this spot: the k-th needs k transports in the box
    const lands = l.filter(x => sw(x, mine, true)).sort((a, b) => a.conds.find(c => c.type === 3).amt - b.conds.find(c => c.type === 3).amt);
    assert.equal(lands.length, ships.n);
    lands.forEach((x, i) => {
      const k = x.conds.find(c => c.type === 3 && c.u === 11);
      assert.deepEqual([k.grp, k.loc, k.amt, k.cmp], [1, go.g2, i + 1, 0]);
      const load = Object.fromEntries(x.acts.filter(a => a.type === 44).map(a => { assert.equal(a.loc, go.g2); return [a.u, a.n]; }));
      // a full load each: 6 Marines and 2 Medics, then a Siege Tank, 2 Marines and 2 Medics
      assert.deepEqual(load, i % 2 === 0 ? { 0: 6, 34: 2 } : { 5: 1, 0: 2, 34: 2 });
      for (const u of Object.keys(load).map(Number)) assert.ok(x.acts.some(a => a.type === 46 && a.u === u && a.loc === go.g2 && a.n === 2 && a.g2 !== go.g2));
      // the escort attacks with the first load; the transports fly home with the last
      if (i === 0) assert.ok(x.acts.some(a => a.type === 46 && a.u === 8 && a.loc === go.g2 && a.n === 2));
      if (i === lands.length - 1) assert.ok(x.acts.some(a => a.type === 46 && a.u === 11 && a.loc === go.g2 && a.g2 === home && a.n === 0));
      assert.ok(x.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === T + 300 + 240));
    });
  }
  // the computer's ground units are not made on an island map (they could not reach the player)
  assert.equal(squads(m).filter(t => t.acts.some(a => a.u === 0)).length, 0);
  assert.ok(ai, "the computer's command center");
  // protoss: Shuttles with Zealots, Dragoons, and an Archon with Zealots from 15:00
  const p = build("neo_hall_of_valhalla.scx", "T156_p7.scx", ["Zerg", "NW", "Protoss", "SE", "7"]);
  const late = landings(p).filter(x => at(x) >= 900).map(x => Object.fromEntries(x.acts.filter(a => a.type === 44).map(a => [a.u, a.n])));
  assert.ok(late.some(x => x[65] === 4) && late.some(x => x[68] === 1 && x[65] === 2), JSON.stringify(late.slice(0, 4)));
  assert.ok(sends(p).every(t => t.acts.some(a => a.type === 44 && a.u === 69)));
});

test("startUnits: two Dropships at the computer's start and one early drop with them, on any map (T156)", { skip: !enabled }, () => {
  for (const [map, corners] of [["neo_jungle_story.scx", ["SW", "NE"]], ["neo_legacy_of_char.scx", ["SE", "NW"]], ["neo_hall_of_valhalla.scx", ["NW", "SE"]]]) {
    const m = build(map, `T156_s_${map}`, ["Zerg", corners[0], "Terran", corners[1], "7", "standard", "결승", "--ai-name=임요환", "--start-units=11x2"]);
    const ai = m.all.find(u => u.owner === 1 && u.id === 106);
    const ships = m.all.filter(u => u.owner === 1 && u.id === 11);
    assert.equal(ships.length, 2, map);
    assert.ok(ships.every(u => Math.hypot(u.x - ai.x, u.y - ai.y) <= 12 * 32), "the dropships start at the computer's main");
    // the early drop: its own transports (from Anywhere), at 5:30, while it has one
    const own = sends(m).filter(t => t.acts.some(a => a.type === 46 && a.u === 11 && a.loc === ANYWHERE));
    assert.equal(own.length, 3, `${map}: one per spot`);
    for (const t of own) {
      assert.equal(at(t), 330);
      assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 11 && c.amt === 1 && c.cmp === 0));
      assert.ok(!t.acts.some(a => a.type === 44), "no transport made: its own fly");
      const mine = t.acts.find(a => a.type === 13).g2;
      const lands = landings(m).filter(x => sw(x, mine, true));
      assert.equal(lands.length, 2);
      // a small load each that the player can hold: 3 Marines and a Medic
      for (const x of lands) assert.deepEqual(Object.fromEntries(x.acts.filter(a => a.type === 44).map(a => [a.u, a.n])), { 0: 3, 34: 1 });
    }
  }
  // without start units: no extra unit and no early drop
  const none = build("neo_jungle_story.scx", "T156_s_none.scx", ["Zerg", "SW", "Terran", "NE", "7"]);
  assert.equal(none.all.filter(u => u.owner === 1 && u.id === 11).length, 0);
  assert.equal(sends(none).length, 0);
});

test("the match data gives the dropships to the final's six matches against the Terran champion, by a data field (T156)", () => {
  const def = JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", "starleague_2001", "scenario.tournament.json"), "utf8"));
  const champion = def.players.Terran.name;
  for (const [race, route] of Object.entries(def.routes))
    for (const m of route.matches) {
      const su = m.strength.startUnits || [];
      if (m.stage === "final" && m.opponent.name === champion && race !== "Terran")
        assert.deepEqual(su.map(u => [u.unitId, u.count]), [[11, 2]], m.id);
      else assert.equal(su.length, 0, `${m.id} has start units`);
    }
  // the code knows no player
  for (const f of ["tools/ScxTool/LadderMatch.cs", "tools/ScxTool/MissionSpecBuilder.cs", "tools/ScxTool/Server/Api/TournamentEndpoints.cs", "tools/ScxTool/Tournament/TournamentModels.cs"])
    assert.ok(!fs.readFileSync(path.join(ROOT, f), "utf8").includes(champion), `${f} names the player`);
  assert.match(fs.readFileSync(path.join(ROOT, "tools/ScxTool/Server/Api/TournamentEndpoints.cs"), "utf8"), /match\.Strength\.StartUnits/);
  assert.match(fs.readFileSync(path.join(ROOT, "docs/TOURNAMENT_SCENARIO.md"), "utf8"), /`startUnits`\(선택, T156\)/);
});

test("the gg also comes once the main has fallen: no town hall, the main gone, or no production, with little left (T156)", { skip: !enabled }, () => {
  const victory = m => m.trig.filter(t => t.acts.some(a => a.type === 1));
  const t = victory(build("neo_jungle_story.scx", "T156_gg_t.scx", ["Zerg", "SW", "Terran", "NE", "6", "standard", "결승", "--ai-name=임요환"]));
  const later = t.filter(x => sw(x, BUILT, true) && !x.conds.some(c => c.type === 2 && c.u === 7));
  assert.equal(later.length, 3);
  for (const x of later) {
    assert.ok(sw(x, GG, false) && x.conds.some(c => c.type === 12 && c.cmp === 0 && c.amt === 300), "built, 5:00, before the gg");
    assert.ok(x.conds.length <= 16);
  }
  const men = x => x.conds.find(c => c.type === 2 && c.u === MEN && c.cmp === 1)?.amt;
  const hall = later.find(x => x.conds.some(c => c.type === 2 && c.u === 106 && c.amt === 0 && c.cmp === 1));
  assert.equal(men(hall), 16, "no command center (a lifted one counts) and at most 16 Men");
  const main = later.find(x => x.conds.some(c => c.type === 3 && c.u === BUILDINGS));
  const mb = main.conds.find(c => c.type === 3 && c.u === BUILDINGS);
  assert.deepEqual([mb.grp, mb.amt, mb.cmp], [1, 2, 1], "at most two buildings at its main (a gas building)");
  assert.ok(main.conds.some(c => c.type === 3 && c.u === 106 && c.loc === mb.loc && c.amt === 0 && c.cmp === 1), "no command center at its main");
  assert.equal(men(main), 24);
  const prod = later.find(x => [111, 113, 114].every(u => x.conds.some(c => c.type === 2 && c.u === u && c.amt === 0 && c.cmp === 1)));
  assert.equal(men(prod), 16);
  // zerg: all three town halls, its fighting units each (not Men: larvae, eggs, overlords), no production rule
  const z = victory(build("neo_jungle_story.scx", "T156_gg_z.scx", ["Terran", "SW", "Zerg", "NE", "6", "standard", "결승", "--ai-name=홍진호"]));
  const zl = z.filter(x => sw(x, BUILT, true) && !x.conds.some(c => c.type === 2 && c.u === 41));
  assert.equal(zl.length, 2);
  for (const x of zl) {
    assert.ok([131, 132, 133].every(u => x.conds.some(c => c.u === u && c.amt === 0 && c.cmp === 1)));
    assert.ok(!x.conds.some(c => c.u === MEN));
    assert.ok(x.conds.some(c => c.type === 2 && c.u === 37 && c.amt === 8 && c.cmp === 1), "zerglings, twice the crushed rule's");
    assert.ok(x.conds.length <= 16);
  }
});
