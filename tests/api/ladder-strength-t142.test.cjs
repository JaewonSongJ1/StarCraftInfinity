// T142: a 1:1 match's computer gets its next bases at set times (the campaign scripts hardly expand: the user found
// level 5 Terran far too slow). A trigger builds a town hall and workers at an expansion and runs the stock
// "Area Town" script there, only while the computer's main stands, the player has no unit round the spot and the
// computer has not built there itself. Levels 6-8 are the final's three sets, each harder into the late game.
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "ladder-strength-t142") : "";
const ANY_UNIT = 229, BUILDINGS = 231;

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
const loc = (mrgn, k) => { const o = (k - 1) * 20; return { l: mrgn.readUInt32LE(o), t: mrgn.readUInt32LE(o + 4), r: mrgn.readUInt32LE(o + 8), b: mrgn.readUInt32LE(o + 12) }; };

// TRIG: 16 conditions of 20 bytes, then 64 actions of 32 bytes, then flags and the players; 2400 bytes a trigger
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
      if (type) acts.push({ type, loc: trig.readUInt32LE(o), g1: trig.readUInt32LE(o + 16), script: trig.toString("latin1", o + 20, o + 24), g2: trig.readUInt32LE(o + 20), u: trig.readUInt16LE(o + 24), n: trig[o + 27] });
    }
    out.push({ conds, acts, players: [...trig.subarray(t + 2372, t + 2380)] });
  }
  return out;
}

function build(name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("build-ladder-match", REPO_MAPS, MAP, DIR, name, ...args, "--clock=off");   // T184: no test clock in what the tests read
  assert.equal(r.status, 0, r.out);
  const s = sections(path.join(DIR, name));
  return { out: r.out, s, trig: triggers(s.TRIG), all: units(s.UNIT) };
}

// T187: a base is the trigger that runs Area Town at the spot with a worker and the hall's price: the town builds its own
// hall (a hall made by trigger before the script brought a second one). Once, only when the hall's box is empty (T184);
// the workers come by another trigger once the hall stands. No town hall is made by trigger.
const expansions = m => m.trig.filter(t => t.acts.some(a => a.type === 16 && /^[TZP]ARx$/.test(a.script)));
const HALLS = [106, 131, 154];
const makers = m => m.trig.filter(t => t.acts.some(a => a.type === 44 && HALLS.includes(a.u)));
const CRITTERS = [89, 90, 93, 94, 95, 96];

test("a computer gets its natural and later bases by trigger, only where and when it fits (T142, T187)", { skip: !enabled }, () => {
  const m = build("T142_l8.scx", ["Zerg", "SW", "Terran", "NE", "8"]);
  const ex = expansions(m);
  assert.ok(ex.length >= 2, `${ex.length} bases on ${MAP}\n${m.out}`);
  const ai = m.all.find(u => u.owner === 1 && u.id === 106), human = m.all.find(u => u.owner === 0 && u.id === 131);
  const resources = m.all.filter(u => [176, 177, 178, 188].includes(u.id));
  // T187: the level's times two minutes later (the melee AI takes bases itself first)
  const times = [330, 630, 960, 1320];
  const spots = [];
  assert.equal(makers(m).length, 0, "no town hall made by trigger");
  ex.forEach((t, k) => {
    assert.equal(t.players[1], 1, "the computer's trigger");
    const at = t.conds.filter(c => c.type === 12);
    // its time and the five minutes after it
    assert.deepEqual(at.map(c => [c.amt, c.cmp]), [[times[k], 0], [times[k] + 300, 1]]);
    // the computer's main still stands: a building of its own in the location round its start
    const main = t.conds.find(c => c.type === 3 && c.grp === 1 && c.cmp === 0);
    assert.ok(main && main.u === BUILDINGS && main.amt === 1, JSON.stringify(t.conds));
    const ml = loc(m.s.MRGN, main.loc);
    assert.ok(ai.x > ml.l && ai.x < ml.r && ai.y > ml.t && ai.y < ml.b, "the main's location is not round the computer's start");
    // no unit of the player, and no building of the computer, round the spot
    const none = t.conds.find(c => c.type === 3 && c.grp === 0);
    const mine = t.conds.find(c => c.type === 3 && c.grp === 1 && c.cmp === 1);
    assert.ok(none && none.u === ANY_UNIT && none.cmp === 1 && none.amt === 0, JSON.stringify(t.conds));
    assert.ok(mine && mine.u === BUILDINGS && mine.amt === 0 && mine.loc === none.loc, JSON.stringify(t.conds));
    // T187: an SCV, the command center's price and Area Town (action 16, as the campaign maps) at the town hall's box,
    // only when nothing of any player stands in it, once (a switch); in each third of the window the spot cleared once
    // (critters removed, the computer's units sent to its main); the melee computer not when it holds that many halls
    const script = t.acts.find(a => a.type === 16), scv = t.acts.find(a => a.type === 44), price = t.acts.find(a => a.type === 26);
    assert.deepEqual([script.script, scv.g1, scv.u, scv.n, scv.loc], ["TARx", 1, 7, 1, script.loc]);
    assert.deepEqual([price.g1, price.g2], [1, 400]);
    const hall = script.loc;
    for (const slot of [0, 1]) assert.ok(t.conds.some(c => c.type === 3 && c.grp === slot && c.u === ANY_UNIT && c.cmp === 1 && c.amt === 0 && c.loc === hall), `empty of P${slot + 1}`);
    const made = t.conds.find(c => c.type === 11 && c.cmp === 3).sw;
    assert.ok(t.acts.some(a => a.type === 13 && a.g2 === made && a.n === 4), "the made switch set");
    assert.ok(!t.acts.some(a => a.type === 3), "run once");
    assert.ok(t.conds.some(c => c.type === 2 && c.grp === 1 && c.u === 106 && c.cmp === 1 && c.amt === k + 1), "the melee computer's halls counted");
    const clears = m.trig.filter(x => x.acts.some(a => a.type === 46 && a.u === 230 && a.loc === hall && a.g2 === main.loc && a.n === 0));
    assert.deepEqual(clears.map(x => x.conds.find(c => c.type === 12 && c.cmp === 0).amt), [times[k], times[k] + 100, times[k] + 200], "cleared once in each third");
    for (const x of clears) assert.deepEqual(x.acts.filter(a => a.type === 25).map(a => [a.g1, a.u, a.loc, a.n]), CRITTERS.map(c => [11, c, hall, 0]));
    // once a command center stands round the spot: six SCVs, once
    const staff = m.trig.find(x => x.conds.some(c => c.type === 11 && c.sw === made && c.cmp === 2) && x.acts.some(a => a.type === 44 && a.u === 7));
    assert.ok(staff.conds.some(c => c.type === 3 && c.grp === 1 && c.u === 106 && c.amt === 1 && c.cmp === 0 && c.loc === none.loc));
    assert.ok(!staff.acts.some(a => a.type === 3 || a.type === 16), "the workers come once, no second script");
    const workers = staff.acts.find(a => a.type === 44);
    assert.deepEqual([workers.g1, workers.u, workers.n, workers.loc], [1, 7, 6, hall]);
    const hq = { loc: hall };
    const big = loc(m.s.MRGN, hq.loc), area = loc(m.s.MRGN, none.loc);
    // T184: the town hall's 4 by 3 tiles and two tiles round them
    assert.deepEqual([big.r - big.l, big.b - big.t], [256, 224], "a town hall's 4 by 3 tiles and 2 round");
    const cx = (big.l + big.r) / 2, cy = (big.t + big.b) / 2;
    const box = { l: cx - 64, r: cx + 64, t: cy - 48, b: cy + 48 };
    assert.ok(area.l < box.l && area.r > box.r && area.t <= box.t && area.b > box.b, "the watched area is round the town hall");
    // an expansion: fields to mine close by, and the game's rule kept (a town hall 3 tiles off every resource)
    assert.ok(resources.filter(r => r.id !== 188 && r.amount > 64 && Math.hypot(r.x - cx, r.y - cy) <= 10 * 32).length >= 5, `no fields by ${cx},${cy}`);
    for (const r of resources) {
      const [hw, hh] = r.id === 188 ? [64, 32] : [32, 16];
      const gapX = Math.max(r.x - hw - box.r, box.l - (r.x + hw)), gapY = Math.max(r.y - hh - box.b, box.t - (r.y + hh));
      assert.ok(Math.max(gapX, gapY) >= 96, `the town hall at ${cx},${cy} is within 3 tiles of a resource at ${r.x},${r.y}`);
    }
    // on the computer's side, never at the player's door, and apart from the other bases
    assert.ok(Math.hypot(cx - ai.x, cy - ai.y) < Math.hypot(cx - human.x, cy - human.y), `base ${k + 1} is nearer the player`);
    assert.ok(spots.every(([x, y]) => Math.hypot(x - cx, y - cy) > 10 * 32), "two bases on one spot");
    spots.push([cx, cy]);
  });
  // the natural comes first: the nearest of them
  const d = spots.map(([x, y]) => Math.hypot(x - ai.x, y - ai.y));
  assert.equal(Math.min(...d), d[0]);
});

test("each race gets its own worker, price and Area Town script; level 1 gets none (T142, T187)", { skip: !enabled }, () => {
  // T187: a worker and the hall's price with the script (a drone becomes the hatchery); no hall made by trigger
  const zm = build("T142_z2.scx", ["Terran", "NW", "Zerg", "SE", "2"]), z = expansions(zm);
  assert.equal(z.length, 1);
  assert.equal(makers(zm).length, 0);
  assert.deepEqual(z[0].acts.filter(a => a.type === 44 || a.type === 26 || a.type === 16).map(a => a.type === 16 ? a.script : a.type === 26 ? ["$", a.g2] : [a.u, a.n]), [[41, 1], ["$", 300], "ZARx"]);
  assert.equal(z[0].conds.find(c => c.type === 12 && c.cmp === 0).amt, 390 + 120);
  const pm = build("T142_p3.scx", ["Zerg", "SW", "Protoss", "NE", "3"]), p = expansions(pm);
  assert.deepEqual(p[0].acts.filter(a => a.type === 44 || a.type === 26 || a.type === 16).map(a => a.type === 16 ? a.script : a.type === 26 ? ["$", a.g2] : [a.u, a.n]), [[64, 1], ["$", 400], "PARx"]);
  assert.equal(expansions(build("T142_t1.scx", ["Zerg", "SW", "Terran", "NE", "1"])).length, 0, "the melee AI expands itself");
});

test("the final's levels 6-8 each add income, bases and attacks into the late game, not an earlier first attack (T142)", { skip: !enabled }, () => {
  const lv = [5, 6, 7, 8].map(l => {
    const m = build(`T142_f${l}.scx`, ["Zerg", "SW", "Terran", "NE", String(l)]);
    const info = m.out.match(/분당 광물 (\d+) 가스 (\d+)/);
    const attacks = m.trig.filter(t => t.acts.some(a => a.type === 15 && a.script === "Suic")).map(t => t.conds.find(c => c.type === 12).amt).sort((a, b) => a - b);
    return { l, ore: Number(info[1]), gas: Number(info[2]), attacks, bases: expansions(m).length, planned: (m.out.match(/확장 ([\d: ]+)/)[1].trim().split(/\s+/)).length };
  });
  for (let i = 1; i < lv.length; i++) {
    const [a, b] = [lv[i - 1], lv[i]];
    assert.ok(b.ore > a.ore && b.gas > a.gas, `level ${b.l} income ${JSON.stringify(lv)}`);
    assert.ok(b.attacks.length > a.attacks.length, `level ${b.l} attacks ${JSON.stringify(lv)}`);
    assert.ok(b.planned >= a.planned, `level ${b.l} bases ${JSON.stringify(lv)}`);
    assert.ok(b.attacks[0] >= 420, `level ${b.l} attacks before 7:00`);
  }
  for (const f of lv.slice(1)) assert.ok(f.attacks.at(-1) >= 1800, `level ${f.l} stops attacking before 30:00`);
  // levels past 8 are level 8
  const top = build("T142_f9.scx", ["Zerg", "SW", "Terran", "NE", "9"]);
  assert.match(top.out, /8단계/);
});
