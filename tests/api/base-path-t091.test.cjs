// T091: the ground way to every base stays open, wave starting points and the support squad's spot stay clear of
// enemy buildings, and a mineral wall does not cut starts apart in the layers summary. As in
// choke-placement-t059.test.cjs the test makes a tiny tileset of its own (the real files are Blizzard's) and paints
// one of our original maps with it:
//   tile 0x0000  low ground, walkable and buildable
//   tile 0x0001  not walkable (cliff)
//   tile 0x0003  ramp (middle height), walkable
// What is checked:
//   - the pool check of a map whose corner starts are walled in with a 3-tile ramp each: no problems (the placer
//     keeps the ways open and the wave spots clear)
//   - the check finds a base whose ramp is closed by buildings, and an enemy building in a wave starting point
//   - a map split by a wall whose one gap is closed by mineral fields has its starts joined; with no gap, apart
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "base-path-t091") : "";
const TILES = DIR && path.join(DIR, "tileset");
const BASE = "(4)Original_Jungle.scx";

function scxTool(env, ...args) {
  // Outside the repository, so a developer's work/tilesets is never picked up.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: TILES, SCI_POOL_ONLY: "", SCI_LAYERS: "", SCI_T59: "", SCI_T91: "", ...env }, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

function writeTileset(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cv5 = Buffer.alloc(52);
  cv5.writeUInt16LE(5, 0);
  for (let i = 0; i < 4; i++) cv5.writeUInt16LE(i, 20 + i * 2);
  const vf4 = Buffer.alloc(32 * 4);
  const flags = [0x0001, 0x0000, 0x0001 | 0x0004, 0x0001 | 0x0002 | 0x0010];
  for (let mega = 0; mega < 4; mega++) for (let m = 0; m < 16; m++) vf4.writeUInt16LE(flags[mega], mega * 32 + m * 2);
  for (const stem of ["badlands", "platform", "install", "ashworld", "jungle", "desert", "ice", "twilight"]) {
    fs.writeFileSync(path.join(dir, stem + ".cv5"), cv5);
    fs.writeFileSync(path.join(dir, stem + ".vf4"), vf4);
  }
}

const WALL = "rect:1:62:0:65:127";   // tiles x 62..65, every row
const GAP = "rect:3:62:60:65:62";    // a ramp through it on rows 60..62

// a wall 4 tiles thick round each corner start, 30 tiles out, with a 3-tile ramp (columns rx..rx+2, rows wy..wy+3)
const RAMPS = [];
function mains() {
  const steps = [];
  for (const [x0, x1] of [[0, 33], [94, 127]]) for (const [y0, y1] of [[0, 33], [94, 127]]) {
    const wy = y0 === 0 ? 30 : 94, wx = x0 === 0 ? 30 : 94;
    const rx = x0 === 0 ? 14 : 112;
    RAMPS.push({ rx, wy });
    steps.push(`rect:1:${x0}:${wy}:${x1}:${wy + 3}`, `rect:1:${wx}:${y0}:${wx + 3}:${y1}`, `rect:3:${rx}:${wy}:${rx + 2}:${wy + 3}`);
  }
  return steps;
}

// mineral fields (2 x 1 tiles each) over the whole gap of the middle wall
function mineralWall() {
  const steps = [];
  for (let ty = 60; ty <= 62; ty++) for (const tx of [62, 64]) steps.push(`unit:176:11:${tx * 32 + 32}:${ty * 32 + 16}`);
  return steps;
}

function pool(name, maps) {
  const dir = path.join(DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, steps] of maps) {
    const r = scxTool({}, "paint-terrain", path.join(REPO_MAPS, BASE), path.join(dir, file), ...steps);
    assert.equal(r.status, 0, r.out);
  }
  const r = scxTool({}, "catalog-base-maps", dir);
  assert.equal(r.status, 0, r.out);
  return { dir, map: path.join(dir, maps[0][0]), keep: path.join(DIR, name + "-missions") };
}

function section(scx, name) {
  const chk = scx + ".chk";
  assert.equal(scxTool({}, "dump-chk", scx, chk).status, 0);
  const b = fs.readFileSync(chk);
  for (let p = 0; p + 8 <= b.length;) {
    const n = b.toString("latin1", p, p + 4), s = b.readInt32LE(p + 4);
    if (n === name) return b.subarray(p + 8, p + 8 + s);
    p += 8 + s;
  }
  return null;
}

let mainsPool, wallPool, poolRun;

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  writeTileset(TILES);
  fs.mkdirSync(path.join(DIR, "scenarios"), { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, "..", "..", "scenarios", "mission_difficulty_profiles.json"), path.join(DIR, "scenarios", "mission_difficulty_profiles.json"));
  mainsPool = pool("mains", [[BASE, ["fill:0", ...mains()]]]);
  wallPool = pool("wall", [["(4)Minerals.scx", ["fill:0", WALL, GAP, ...mineralWall()]], ["(4)Apart.scx", ["fill:0", WALL]]]);
  fs.mkdirSync(mainsPool.keep, { recursive: true });
  poolRun = scxTool({}, "check-pool-missions", mainsPool.dir, mainsPool.keep);
});

test("every base keeps its ground way open and the wave spots stay clear, with no problems (T091)", { skip: !enabled }, () => {
  assert.equal(poolRun.status, 0, poolRun.out);
  assert.match(poolRun.out, /문제 0개/, poolRun.out);
  assert.doesNotMatch(poolRun.out, /막힘|Wave_\d 자리/, poolRun.out);
  // the placer as before T091 (SCI_T91=0) closes a way or builds in a wave spot on this map
  const off = path.join(DIR, "mains-off-missions");
  fs.mkdirSync(off, { recursive: true });
  const before = scxTool({ SCI_T91: "0" }, "check-pool-missions", mainsPool.dir, off);
  assert.match(before.out, /막힘|Wave_\d 자리/, before.out);
});

test("the check finds a base whose ramp is closed by buildings (T091)", { skip: !enabled }, () => {
  const file = fs.readdirSync(mainsPool.keep).find(f => f.startsWith("CHECK_annihilation_"));
  assert.ok(file);
  // two depots (3 x 2 tiles) of player 2 across each ramp, at its top rows
  const steps = RAMPS.flatMap(({ rx, wy }) => [`unit:109:1:${rx * 32 + 48}:${wy * 32 + 32}`, `unit:109:1:${rx * 32 + 48}:${wy * 32 + 96}`]);
  const out = path.join(DIR, "ramps-closed.scx");
  let r = scxTool({}, "paint-terrain", path.join(mainsPool.keep, file), out, ...steps);
  assert.equal(r.status, 0, r.out);
  r = scxTool({}, "check-mission", out, mainsPool.map);
  assert.match(r.out, /P\d 본진\(\d+,\d+\)으로 가는 지상 길이 건물로 막힘/, r.out);
});

test("the check finds an enemy building in a wave starting point (T091)", { skip: !enabled }, () => {
  const file = fs.readdirSync(mainsPool.keep).find(f => f.startsWith("CHECK_survival_"));
  assert.ok(file);
  const mrgn = section(path.join(mainsPool.keep, file), "MRGN");
  const o = 8 * 20;   // location 9: Wave_1
  const cx = (mrgn.readUInt32LE(o) + mrgn.readUInt32LE(o + 8)) >> 1, cy = (mrgn.readUInt32LE(o + 4) + mrgn.readUInt32LE(o + 12)) >> 1;
  // an enemy: a computer not on the human's force
  const ownr = section(path.join(mainsPool.keep, file), "OWNR"), forc = section(path.join(mainsPool.keep, file), "FORC");
  const human = ownr.indexOf(6);
  const enemy = [...Array(8).keys()].find(s => ownr[s] === 5 && forc[s] !== forc[human]);
  assert.ok(enemy !== undefined);
  const out = path.join(DIR, "wave-built.scx");
  let r = scxTool({}, "paint-terrain", path.join(mainsPool.keep, file), out, `unit:109:${enemy}:${cx}:${cy}`);
  assert.equal(r.status, 0, r.out);
  r = scxTool({}, "check-mission", out, mainsPool.map);
  assert.match(r.out, new RegExp(`Wave_1 자리에 P${enemy + 1} 건물 109`), r.out);
});

test("a mineral wall does not cut the starts apart; a wall with no gap does (T091)", { skip: !enabled }, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(wallPool.dir, "catalog.json"), "utf8"));
  const layers = Object.fromEntries(catalog.maps.map(m => [m.file, m.layers]));
  assert.equal(layers["(4)Minerals.scx"].joinedStarts, layers["(4)Minerals.scx"].startCount, JSON.stringify(layers));
  assert.ok(layers["(4)Apart.scx"].joinedStarts < layers["(4)Apart.scx"].startCount, JSON.stringify(layers));
});
