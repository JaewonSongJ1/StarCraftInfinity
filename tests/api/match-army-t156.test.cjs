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
  const r = scxTool("build-ladder-match", MAPS, map, DIR, name, ...args, "--clock=off");   // T184: no test clock in what the tests read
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
// T187: a drop of the game's course keeps the transports flying at once to a cap (Command at most)
const isRaid = t => t.conds.some(c => c.type === 2 && c.cmp === 1 && (c.u === 11 || c.u === 69));
const landings = m => m.trig.filter(t => t.conds.some(c => c.type === 11 && c.sw >= 202 && c.cmp === 2));

// T158: the share of the full group the first, second and later groups bring (rounded up)
const GROWTH = [0.5, 0.75, 1];
const grown = (full, i) => Object.fromEntries(Object.entries(full).map(([u, n]) => [u, Math.ceil(n * GROWTH[Math.min(i, 2)])]));

test("on a ground map each attack time from 7:00 brings a mixed group from the computer's main, growing to the level's size (T156, T158)", { skip: !enabled }, () => {
  const m = build("neo_jungle_story.scx", "T156_j7.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "결승", "--ai-name=상대"]);
  const sq = squads(m);
  assert.deepEqual(sq.map(at), suicides(m).filter(t => t >= 420), "one group at each all-out attack from 7:00");
  sq.forEach((t, i) => {
    const made = t.acts.filter(a => a.type === 44), home = made[0].loc;
    const counts = Object.fromEntries(made.map(a => [a.u, a.n]));
    // level 7 terran: 12 Marines, 3 Siege Tanks, 3 Medics, and 3 Goliaths from 15:00; half of it first, then three quarters
    assert.deepEqual(counts, grown(at(t) >= 900 ? { 0: 12, 5: 3, 34: 3, 3: 3 } : { 0: 12, 5: 3, 34: 3 }, i), `at ${at(t)}`);
    // every kind sent to attack the player's start
    for (const a of made) assert.ok(t.acts.some(o => o.type === 46 && o.u === a.u && o.loc === home && o.g2 !== home && o.n === 2));
    // only while its main stands, the player has nothing there, within five minutes, before a gg
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.cmp === 0 && c.amt === 1 && c.loc === home));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === home));
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === at(t) + 300));
    assert.ok(sw(t, GG, false));
  });
  assert.deepEqual(sq.slice(0, 2).map(t => Object.fromEntries(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n]))), [{ 0: 6, 5: 2, 34: 2 }, { 0: 9, 5: 3, 34: 3 }]);
  // T187: and the insane AI's early attack: 16 Marines at 6:00 on level 7 (the same trigger kind, two actions)
  const rush = m.trig.filter(t => t.players[1] === 1 && t.acts.length === 2 && t.acts[0].type === 44 && t.acts[1].type === 46 && t.acts[1].n === 2 && !t.conds.some(c => c.type === 11 && c.sw >= 202));
  assert.deepEqual(rush.map(t => [at(t), t.acts[0].u, t.acts[0].n]), [[360, 0, 16]]);
  assert.match(m.out, new RegExp(`\\[조합\\] P2: 공격 때마다 조합 병력 ${sq.length + 1}번`));
  assert.ok(sends(m).every(isRaid), "only the drops of the game's course on a ground map without start transports");

  // zerg and protoss groups; the 4:30 and 7:00 rush attacks bring none (its own units only); levels 1-3 have none
  const z = squads(build("neo_jungle_story.scx", "T156_z8.scx", ["Terran", "SW", "Zerg", "NE", "8", "rush"]));
  const zc = t => Object.fromEntries(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n]));
  assert.ok(z.every(t => at(t) >= 570), "no group before 9:30 (T176)");
  assert.deepEqual(zc(z[0]), { 37: 8, 38: 5, 103: 2 });
  assert.deepEqual(zc(z.find(t => at(t) >= 900)), { 37: 16, 38: 10, 103: 3, 39: 4 });
  const p = squads(build("neo_jungle_story.scx", "T156_p6.scx", ["Terran", "SW", "Protoss", "NE", "6"]));
  assert.deepEqual(zc(p[p.length - 1]), { 65: 5, 66: 5, 68: 1 });
  assert.equal(squads(build("neo_jungle_story.scx", "T156_t3.scx", ["Zerg", "SW", "Terran", "NE", "3"])).length, 0);
});

test("attacks are fewer and bigger: level 8 every four minutes, a rush attack never within 2:30 of another (T156)", { skip: !enabled }, () => {
  const m = build("neo_jungle_story.scx", "T156_l8.scx", ["Zerg", "SW", "Terran", "NE", "8", "rush"]);
  const times = suicides(m);
  assert.deepEqual(times, [270, 420, 570, 810, 1050, 1290, 1530, 1770, 2010, 2250]);
  const six = suicides(build("neo_jungle_story.scx", "T156_l6r.scx", ["Zerg", "SW", "Terran", "NE", "6", "rush"]));
  assert.deepEqual(six.slice(0, 3), [270, 450, 720], "7:00 left out next to 7:30");
  for (const t of [times, six]) for (let i = 1; i < t.length; i++) assert.ok(t[i] - t[i - 1] >= 150, JSON.stringify(t));
});

test("on an island map the attacks from 9:00 are drops into the player's main, without escort, growing from 2 transports; each transport that arrives brings its load (T156, T158)", { skip: !enabled }, () => {
  const m = build("neo_hall_of_valhalla.scx", "T156_v6.scx", ["Zerg", "NW", "Terran", "SE", "6", "standard", "결승", "--ai-name=상대"]);
  assert.match(m.out, /\[드랍\] P2: 드랍 \d+번\(게임 내내 \d+번\), 내릴 자리 4곳/);
  const human = m.all.find(u => u.owner === 0 && u.id === 131), ai = m.all.find(u => u.owner === 1 && u.id === 106);
  const resources = m.all.filter(u => [176, 177, 178, 188].includes(u.id));
  const s = sends(m).filter(t => !isRaid(t)), l = landings(m);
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
  const times = [...new Set(s.map(at))];
  assert.deepEqual(times, suicides(m).filter(t => t >= 540), "a drop at each attack time from 9:00");
  const raids = new Set(sends(m).filter(isRaid).map(at)).size;
  assert.match(m.out, new RegExp(`드랍 ${times.length + raids}번\\(게임 내내 ${raids}번\\)`));
  for (const t of s) {
    const T = at(t), k = times.indexOf(T), ships = t.acts.find(a => a.type === 44 && a.u === 11), home = ships.loc;
    // 2 transports first, one more each drop, up to 3, from 15:00 4 (level 6)
    assert.equal(ships.n, Math.min(2 + k, T >= 900 ? 4 : 3), `at ${T}`);
    const go = t.acts.find(a => a.type === 46 && a.u === 11 && a.loc === home);
    assert.equal(go.n, 0, "the transports move, not attack");
    // T158: no escort: nothing else made
    assert.deepEqual(t.acts.filter(a => a.type === 44).map(a => a.u), [11], "an escort made");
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
      // the transports fly home with the last load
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
  assert.ok(sends(p).length > 0 && sends(p).every(t => t.acts.some(a => a.type === 44 && a.u === 69)));
  assert.ok(!sends(p).some(isRaid), "protoss gets no drops of the game's course (T187)");
});

test("gifts: two Dropships made at the computer's main at 8:00 while it stands, and one small drop with them at 9:00, on any map (T158)", { skip: !enabled }, () => {
  for (const [map, corners] of [["neo_jungle_story.scx", ["SW", "NE"]], ["neo_legacy_of_char.scx", ["SE", "NW"]], ["neo_hall_of_valhalla.scx", ["NW", "SE"]]]) {
    const m = build(map, `T158_g_${map}`, ["Zerg", corners[0], "Terran", corners[1], "7", "standard", "결승", "--ai-name=임요환", "--gifts=480:11x2"]);
    assert.match(m.out, /\[지원\] P2: 8:00에 유닛 11 2기/);
    const ai = m.all.find(u => u.owner === 1 && u.id === 106);
    assert.equal(m.all.filter(u => u.owner === 1 && u.id === 11).length, 0, `${map}: a dropship at the start`);
    // made by the computer's trigger at its main, from 8:00 for five minutes, while its main stands, the player has
    // nothing there, before a gg
    const gift = m.trig.filter(t => t.acts.some(a => a.type === 44 && a.u === 11) && !t.acts.some(a => a.type === 13));
    assert.equal(gift.length, 1, map);
    const [g] = gift, make = g.acts.find(a => a.type === 44);
    assert.equal(g.players[1], 1);
    assert.equal(make.n, 2);
    const b = loc(m.s.MRGN, make.loc);
    assert.ok(Math.hypot((b.l + b.r) / 2 - ai.x, (b.t + b.b) / 2 - ai.y) <= 2 * 32, "at the computer's start");
    assert.equal(at(g), 480);
    assert.ok(g.conds.some(c => c.type === 12 && c.cmp === 1 && c.amt === 780));
    assert.ok(g.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.cmp === 0 && c.amt === 1 && c.loc === make.loc));
    assert.ok(g.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === make.loc));
    assert.ok(sw(g, GG, false));
    // the drop: its own transports (from Anywhere), a minute later, while it has one
    const own = sends(m).filter(t => t.acts.some(a => a.type === 46 && a.u === 11 && a.loc === ANYWHERE));
    assert.equal(own.length, 3, `${map}: one per spot`);
    for (const t of own) {
      assert.equal(at(t), 540);
      assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 11 && c.amt === 1 && c.cmp === 0));
      assert.ok(!t.acts.some(a => a.type === 44), "no transport made: its own fly");
      const mine = t.acts.find(a => a.type === 13).g2;
      const lands = landings(m).filter(x => sw(x, mine, true));
      assert.equal(lands.length, 2);
      // a small load each that the player can hold: 3 Marines and a Medic
      for (const x of lands) assert.deepEqual(Object.fromEntries(x.acts.filter(a => a.type === 44).map(a => [a.u, a.n])), { 0: 3, 34: 1 });
    }
  }
  // without gifts: no dropship at the start and no gift drop on a ground map; T187: the drops of the game's course only
  const none = build("neo_jungle_story.scx", "T158_g_none.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "결승", "--ai-name=임요환"]);
  assert.equal(none.all.filter(u => u.owner === 1 && u.id === 11).length, 0);
  assert.ok(sends(none).length > 0 && sends(none).every(isRaid));
  assert.ok(sends(none).every(t => at(t) >= 600), "none before 10:00 without a gift drop");
});

test("the match data gives the dropships at 8:00 to the final's six matches against the Terran champion, by a data field (T156, T158)", () => {
  const def = JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", "starleague_2001", "scenario.json"), "utf8"));
  const champion = def.players.Terran.name;
  for (const [race, route] of Object.entries(def.routes))
    for (const m of route.matches) {
      assert.ok(!("startUnits" in m.strength), `${m.id}: the old field`);
      const g = m.strength.gifts || [];
      if (m.stage === "final" && m.opponent.name === champion && race !== "Terran")
      {
        assert.deepEqual(g.map(u => [u.atSeconds, u.unitId, u.count]), [[480, 11, 2]], m.id);
        // T187: drops through the game more often than the other terrans (by level: 3:45 from the final)
        assert.equal(m.strength.dropEverySeconds, 150, m.id);
      }
      else { assert.equal(g.length, 0, `${m.id} has gifts`); assert.ok(!("dropEverySeconds" in m.strength), `${m.id} drop interval`); }
    }
  // the code knows no player
  for (const f of ["tools/ScxTool/LadderMatch.cs", "tools/ScxTool/MissionSpecBuilder.cs", "tools/ScxTool/Server/Api/TournamentEndpoints.cs", "tools/ScxTool/Tournament/TournamentModels.cs"])
    assert.ok(!fs.readFileSync(path.join(ROOT, f), "utf8").includes(champion), `${f} names the player`);
  assert.match(fs.readFileSync(path.join(ROOT, "tools/ScxTool/Server/Api/TournamentEndpoints.cs"), "utf8"), /match\.Strength\.Gifts/);
  assert.match(fs.readFileSync(path.join(ROOT, "docs/TOURNAMENT_SCENARIO.md"), "utf8"), /`gifts`\(선택, T158\)/);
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

test("the final's sets 2 and 3 attack 2:30 later: the first mixed group at 10:00 and 9:30, a rush attack before it brings none; set 1 and the semi final stay (T176)", { skip: !enabled }, () => {
  // set 2 (level 7, standard) and set 3 (level 8, rush), the races of the user's T158 test maps
  const two = build("neo_jungle_story.scx", "T176_l7.scx", ["Terran", "SW", "Zerg", "NE", "7", "standard", "결승", "--ai-name=홍진호"]);
  assert.deepEqual(suicides(two), [600, 840, 1080, 1320, 1560, 1800, 2040]);
  assert.deepEqual(squads(two).map(at), [600, 840, 1080, 1320, 1560, 1800, 2040]);
  const three = build("neo_legacy_of_char.scx", "T176_l8.scx", ["Terran", "SE", "Zerg", "NW", "8", "rush", "결승", "--ai-name=홍진호"]);
  assert.deepEqual(suicides(three).slice(0, 4), [270, 420, 570, 810]);
  const g = squads(three);
  assert.equal(at(g[0]), 570, "the first group at 9:30, not with the 7:00 rush attack");
  const zc = t => Object.fromEntries(t.acts.filter(a => a.type === 44).map(a => [a.u, a.n]));
  // half, three quarters, then full with the heavy units from the third (17:30)
  assert.deepEqual(g.slice(0, 3).map(zc), [{ 37: 8, 38: 5, 103: 2 }, { 37: 12, 38: 8, 103: 3 }, { 37: 16, 38: 10, 103: 3, 39: 4 }]);
  // set 1 (level 6, rush) and the semi final (level 5, rush) as before
  assert.deepEqual(squads(build("neo_jungle_story.scx", "T176_l6.scx", ["Terran", "SW", "Zerg", "NE", "6", "rush"])).map(at).slice(0, 2), [450, 720]);
  assert.equal(at(squads(build("neo_jungle_story.scx", "T176_l5.scx", ["Zerg", "SW", "Terran", "NE", "5", "rush"]))[0]), 420);
});
