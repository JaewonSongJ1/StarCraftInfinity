// T179: the user played the final's test maps: the computer's defense was far too thin, and its bases "appeared"
// (one did not, a critter in the way).
//   - defense at the computer's main and natural: bunkers with marines, missile turrets and siege tanks (terran),
//     sunken and spore colonies (zerg), photon cannons in a pylon's power (protoss), more each stage; each comes once
//     while the player sees nothing there and is tried again while its spot is taken
//   - a base's town hall is tried again while it is not there (critters removed, the computer's units sent home), its
//     workers come once it stands; "worker" mode lets the Area Town script build the hall, "melee" the melee script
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "match-defense-t179") : "";
const ANY_UNIT = 229, MEN = 230, BUILDINGS = 231, GG = 201;
const CRITTERS = [89, 90, 93, 94, 95, 96];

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
const DEFENSE = [124, 125, 144, 146, 156, 162];
// T184: every trigger that creates it (three tries a building, never repeated), and the first try of each spot
const creates = (m, uid) => m.trig.filter(t => t.acts.some(a => a.type === 44 && a.u === uid));
const firstOfEach = list => { const seen = new Set(); return list.filter(t => { const l = t.acts.find(a => a.type === 44).loc; if (seen.has(l)) return false; seen.add(l); return true; }); };
const makers = (m, uid) => firstOfEach(creates(m, uid));
const centre = (m, n) => { const b = loc(m.s.MRGN, n); return { x: (b.l + b.r) / 2, y: (b.t + b.b) / 2 }; };

test("defense at the computer's main grows each stage: the round of 16 one bunker and one turret, the final more with siege tanks (T179)", { skip: !enabled }, () => {
  const two = build("neo_jungle_story.scx", "T179_t2.scx", ["Zerg", "SW", "Terran", "NE", "2"]);
  assert.match(two.out, /\[방어\] P2: 본진 2\/2/);
  assert.equal(makers(two, 125).length, 1);
  assert.equal(makers(two, 124).length, 1);
  const eight = build("neo_jungle_story.scx", "T179_t8.scx", ["Zerg", "SW", "Terran", "NE", "8", "rush"]);
  const count = m => DEFENSE.reduce((n, u) => n + makers(m, u).length, 0);
  const five = build("neo_jungle_story.scx", "T179_t5.scx", ["Zerg", "SW", "Terran", "NE", "5"]);
  assert.ok(count(two) < count(five) && count(five) < count(eight), `${count(two)} ${count(five)} ${count(eight)}`);
  assert.ok(eight.trig.filter(t => t.acts.some(a => a.type === 44 && a.u === 30)).length >= 2, "siege tanks");
  assert.equal(build("neo_jungle_story.scx", "T179_t1.scx", ["Zerg", "SW", "Terran", "NE", "1"]).trig.filter(t => t.acts.some(a => a.type === 44 && DEFENSE.includes(a.u))).length, 0, "level 1 none");

  const ai = eight.all.find(u => u.owner === 1 && u.id === 106);
  for (const uid of [124, 125]) for (const t of makers(eight, uid)) {
    const make = t.acts.find(a => a.type === 44 && a.u === uid);
    // only while the player has nothing round that base, its main stands, before the gg; ten minutes from its time in
    // three parts, one try in each (T184)
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 0 && c.u === ANY_UNIT && c.amt === 0 && c.cmp === 1));
    assert.ok(t.conds.some(c => c.type === 3 && c.grp === 1 && c.u === BUILDINGS && c.amt === 1 && c.cmp === 0));
    const tries = creates(eight, uid).filter(x => x.acts.find(a => a.type === 44).loc === make.loc);
    assert.deepEqual(tries.map(x => [at(x), x.conds.find(c => c.type === 12 && c.cmp === 1).amt]), [0, 1, 2].map(i => [at(t) + 200 * i, at(t) + 200 * (i + 1)]));
    for (const x of tries) {
      // T184: made only when nothing of any player stands there, never repeated, nothing else done
      assert.deepEqual(x.acts.map(a => a.type), [44]);
      for (const slot of [0, 1]) assert.ok(x.conds.some(c => c.type === 3 && c.grp === slot && c.u === ANY_UNIT && c.amt === 0 && c.cmp === 1 && c.loc === make.loc), `empty of P${slot + 1}`);
    }
    // before each try the spot cleared once: critters removed, its own units sent home
    const clears = eight.trig.filter(x => x.acts.some(a => a.type === 46 && a.u === MEN && a.loc === make.loc && a.n === 0));
    assert.deepEqual(clears.map(x => at(x)), [0, 1, 2].map(i => at(t) + 200 * i));
    for (const x of clears) {
      assert.deepEqual(x.acts.filter(a => a.type === 25).map(a => [a.g1, a.u, a.loc]), CRITTERS.map(c => [11, c, make.loc]));
      assert.ok(x.conds.some(c => c.type === 3 && c.grp === 1 && c.u === uid && c.amt === 0 && c.cmp === 1 && c.loc === make.loc));
    }
    // once it stood, never again: its switch
    const stood = t.conds.find(c => c.type === 11 && c.cmp === 3).sw;
    assert.ok(stood >= 100 && stood < 200, `switch ${stood}`);
    const once = eight.trig.find(x => x.acts.some(a => a.type === 13 && a.g2 === stood && a.n === 4));
    assert.ok(once && once.conds.some(c => c.type === 3 && c.u === uid && c.amt === 1 && c.cmp === 0 && c.loc === make.loc) && !once.acts.some(a => a.type === 3));
    // a bunker gets four marines, sent in
    if (uid === 125) {
      assert.ok(once.acts.some(a => a.type === 44 && a.u === 0 && a.n === 4 && a.loc === make.loc));
      assert.ok(once.acts.some(a => a.type === 16 && a.script === "EnBk" && a.loc === make.loc));
    }
  }
  // the main's defense near its town hall (the natural's near the natural)
  const main = makers(eight, 125).map(t => centre(eight, t.acts.find(a => a.type === 44).loc)).filter(c => Math.hypot(c.x - ai.x, c.y - ai.y) <= 13 * 32);
  // (the third needs a spot in front the main may not have: Neo Jungle Story's main gives two)
  assert.ok(main.length >= 2, `bunkers at the main: ${main.length}`);
  assert.match(eight.out, /\[방어\] P2: 본진 [7-9]\/9, 앞마당 [4-6]\/6/);
  for (const c of main) assert.ok(Math.hypot(c.x - ai.x, c.y - ai.y) >= 3 * 32, "on the town hall");
});

test("zerg colonies stand within its creep, protoss cannons in a pylon's power that comes first; the natural only once its hall stands (T179)", { skip: !enabled }, () => {
  const z = build("neo_legacy_of_char.scx", "T179_z7.scx", ["Terran", "SE", "Zerg", "NW", "7"]);
  const hatch = z.all.find(u => u.owner === 1 && u.id === 131);
  const sunk = makers(z, 146), spore = makers(z, 144);
  assert.ok(sunk.length >= 3 && spore.length >= 3, `${sunk.length} sunken, ${spore.length} spore`);
  const halls = creates(z, 131).map(t => t.acts.find(a => a.type === 44).loc);
  for (const t of [...sunk, ...spore]) {
    const c = centre(z, t.acts.find(a => a.type === 44).loc);
    const natural = t.conds.find(x => x.type === 3 && x.u === 131 && x.cmp === 0);
    const hall = natural ? centre(z, natural.loc) : { x: hatch.x, y: hatch.y };
    if (natural) assert.ok(halls.includes(natural.loc), "the natural's hall box");
    assert.ok(Math.hypot(c.x - hall.x, c.y - hall.y) <= 7 * 32 + 32, `a colony ${Math.round(Math.hypot(c.x - hall.x, c.y - hall.y) / 32)} tiles from its hatchery`);
  }
  assert.ok([...sunk, ...spore].some(t => t.conds.some(x => x.type === 3 && x.u === 131 && x.cmp === 0)), "natural defense");

  const p = build("neo_legacy_of_char.scx", "T179_p8.scx", ["Terran", "SE", "Protoss", "NW", "8"]);
  const pylons = makers(p, 156), cannons = makers(p, 162);
  assert.ok(pylons.length >= 2 && cannons.length >= 4, `${pylons.length} pylons, ${cannons.length} cannons`);
  for (const t of cannons) {
    const c = centre(p, t.acts.find(a => a.type === 44).loc);
    const power = pylons.filter(y => at(y) <= at(t)).map(y => centre(p, y.acts.find(a => a.type === 44).loc));
    assert.ok(power.some(q => Math.abs(q.x - c.x) <= 6 * 32 && Math.abs(q.y - c.y) <= 4 * 32), `a cannon at ${c.x},${c.y} out of power`);
  }
});

test("a base's hall is made again while it is not there, workers once it stands; worker mode builds it with the Area Town script; melee mode (T179)", { skip: !enabled }, () => {
  const w = build("neo_jungle_story.scx", "T179_w.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "결승", "--expand=worker"]);
  const send = w.trig.filter(t => t.acts.some(a => a.type === 44 && a.u === 7 && a.n === 1) && t.acts.some(a => a.type === 16 && a.script === "TARx"));
  assert.ok(send.length >= 2, `${send.length} worker bases`);
  for (const t of send) {
    // one SCV, the command center's price, and the Area Town script at the spot
    assert.ok(t.acts.some(a => a.type === 26 && a.g1 === 1 && a.g2 === 400 && a.n === 8));
    const hall = t.acts.find(a => a.type === 44).loc;
    const made = w.trig.find(x => x.acts.some(a => a.type === 44 && a.u === 106 && a.loc === hall));
    assert.equal(at(made), at(t) + 150, "made after all only later");
  }
  const melee = build("neo_jungle_story.scx", "T179_m.scx", ["Zerg", "SW", "Terran", "NE", "7", "standard", "결승", "--ai=melee"]);
  const init = melee.trig.find(t => t.players[1] === 1 && t.acts.some(a => a.type === 16 && a.script === "TMCx"));
  assert.ok(init, "the melee script");
  assert.ok(init.acts.some(a => a.type === 26 && a.g2 === 450 && a.u === 0), "more to start with");
  const first = creates(melee, 106).map(at);
  // T184: the melee computer builds its own defense: none made by trigger
  assert.equal(DEFENSE.reduce((n, u) => n + creates(melee, u).length, 0), 0, "trigger defense in melee mode");
  assert.equal(Math.min(...first), 240 + 120, "trigger bases two minutes later");
  // the melee computer builds its own bases: none made once it holds as many town halls (k+1)
  const halls = makers(melee, 106).sort((a, b) => at(a) - at(b));
  halls.forEach((t, k) => assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 106 && c.cmp === 1 && c.amt === k + 1), "town halls held"));
  // the made way (the starleague's) has no such count: the insane zerg may make more hatcheries in its main
  assert.ok(!w.trig.some(t => t.conds.some(c => c.type === 2 && c.u === 106 && c.cmp === 1 && c.amt >= 1)));
});
