// T059: enemy placement with the chokes and plateaus of the terrain layers, and map picking with the layers summary.
// As in placement-layers-t058.test.cjs the test makes a tiny tileset of its own (the real files are Blizzard's) and
// paints one of our original maps with it:
//   tile 0x0000  low ground, walkable and buildable
//   tile 0x0001  not walkable (cliff)
//   tile 0x0003  ramp (middle height), walkable
// Pools:
//   "gap"      open ground split by a wall 4 tiles thick with a 3-tile ramp gap (the one way across is a choke), and
//              each corner start walled in with a ramp for its entrance
//   "critters" the gap map with a neutral critter (Bengalaas, player 12) every 8 tiles all over it
//   "pick"     the gap map and the same map with no gap (starts cut apart) side by side, for the map picker
// What is checked:
//   - the pool check of the gap map: no problems, defense clusters and squads at the choke on the way, more than
//     with the terrain plan off (SCI_T59=0)
//   - critters of the map are not built over (the placer sees them as taken, T058 review) and the check finds one that is
//   - build-layers fails (exit code not 0) with no tileset files or no maps (T058 review)
//   - missions that send the ground army against the enemy avoid maps whose starts the ground does not join
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "fixtures", "maps");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "choke-placement") : "";
const TILES = DIR && path.join(DIR, "tileset");
const BASE = "(4)Original_Jungle.scx";

function scxTool(tiles, env, ...args) {
  // Outside the repository, so a developer's work/tilesets is never picked up.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: tiles, SCI_POOL_ONLY: "", SCI_LAYERS: "", SCI_T59: "", ...env }, maxBuffer: 64 * 1024 * 1024 });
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

// a wall 4 tiles thick round each corner start (starts at tiles 15 and 113), 30 tiles out, with a 3-tile ramp in
// the side facing the middle row: each main base has one entrance on its ramp
function mains() {
  const steps = [];
  for (const [x0, x1] of [[0, 33], [94, 127]]) for (const [y0, y1] of [[0, 33], [94, 127]]) {
    const wy = y0 === 0 ? 30 : 94, wx = x0 === 0 ? 30 : 94;          // the wall's first row and column
    const rx = x0 === 0 ? 14 : 112;                                   // the ramp's first column
    steps.push(`rect:1:${x0}:${wy}:${x1}:${wy + 3}`, `rect:1:${wx}:${y0}:${wx + 3}:${y1}`, `rect:3:${rx}:${wy}:${rx + 2}:${wy + 3}`);
  }
  return steps;
}

// critters every 8 tiles, off the wall
function critters() {
  const steps = [];
  for (let ty = 4; ty < 128; ty += 8) for (let tx = 4; tx < 128; tx += 8) {
    if (tx >= 60 && tx <= 67) continue;
    steps.push(`unit:90:11:${tx * 32 + 16}:${ty * 32 + 16}`);
  }
  return steps;
}

// A pool folder holding painted maps, catalogued with the tileset (so with <map>.layers).
function pool(name, maps) {
  const dir = path.join(DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, steps] of maps) {
    const r = scxTool(TILES, {}, "paint-terrain", path.join(REPO_MAPS, BASE), path.join(dir, file), ...steps);
    assert.equal(r.status, 0, r.out);
  }
  const r = scxTool(TILES, {}, "catalog-base-maps", dir);
  assert.equal(r.status, 0, r.out);
  return { dir, map: path.join(dir, maps[0][0]), keep: path.join(DIR, name + "-missions") };
}

let gap, crit, pick;

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  writeTileset(TILES);
  // the difficulty rule table (defense clusters come from it), found from the working folder
  fs.mkdirSync(path.join(DIR, "scenarios"), { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, "..", "..", "scenarios", "mission_difficulty_profiles.json"), path.join(DIR, "scenarios", "mission_difficulty_profiles.json"));
  gap = pool("gap", [[BASE, ["fill:0", WALL, GAP, ...mains()]]]);
  crit = pool("critters", [[BASE, ["fill:0", WALL, GAP, ...critters()]]]);
  pick = pool("pick", [["(4)Joined.scx", ["fill:0", WALL, GAP]], ["(4)Apart.scx", ["fill:0", WALL]]]);
});

function poolCheck(p, env = {}, keep = p.keep) {
  fs.mkdirSync(keep, { recursive: true });
  return scxTool(TILES, env, "check-pool-missions", p.dir, keep);
}

function chokeLine(out) {
  const m = out.match(/방어 묶음 (\d+)개 중 길목\(경로 위, 8타일 안\) (\d+)개.*길목을 받은 것 (\d+)개, 길목 매복 병력군 (\d+)개/);
  assert.ok(m, out);
  return { clusters: +m[1], atChoke: +m[2], sites: +m[3], ambush: +m[4] };
}

test("defense clusters and squads wait at the choke on the way, with no problems (T059)", { skip: !enabled }, () => {
  const r = poolCheck(gap);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /문제 0개/, r.out);
  const on = chokeLine(r.out);
  assert.ok(on.sites > 0, r.out);
  assert.ok(on.atChoke + on.ambush > 0, r.out);
  // the terrain plan off: the clusters go where they went before T059
  const off = poolCheck(gap, { SCI_T59: "0" }, path.join(DIR, "gap-off-missions"));
  assert.equal(off.status, 0, off.out);
  const before = chokeLine(off.out);
  assert.equal(before.sites, 0, off.out);
  assert.equal(before.ambush, 0, off.out);
  assert.ok(on.atChoke + on.ambush > before.atChoke, `${JSON.stringify(on)} vs ${JSON.stringify(before)}`);
});

test("the map's critters are not built over, and the check finds one that is (T059, T058 review)", { skip: !enabled }, () => {
  const r = poolCheck(crit);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /문제 0개/, r.out);
  assert.doesNotMatch(r.out, /겹침/, r.out);
  const file = fs.readdirSync(crit.keep).find(f => f.startsWith("CHECK_annihilation_"));
  assert.ok(file);
  const out = path.join(DIR, "critter-covered.scx");
  // a depot of the enemy (player 2) right on the critter at tile (36, 36)
  let c = scxTool(TILES, {}, "paint-terrain", path.join(crit.keep, file), out, `unit:109:1:${36 * 32 + 16}:${36 * 32 + 16}`);
  assert.equal(c.status, 0, c.out);
  c = scxTool(TILES, {}, "check-mission", out, crit.map);
  assert.match(c.out, /겹침: P12 유닛 90\(1168,1168\)과 P2 유닛 109\(1168,1168\)/, c.out);
});

test("build-layers fails with no tileset files or no maps (T058 review)", { skip: !enabled }, () => {
  const empty = path.join(DIR, "no-tiles");
  fs.mkdirSync(empty, { recursive: true });
  let r = scxTool(empty, {}, "build-layers", gap.dir);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /타일셋 파일이 없습니다/, r.out);
  const noMaps = path.join(DIR, "no-maps");
  fs.mkdirSync(noMaps, { recursive: true });
  r = scxTool(TILES, {}, "build-layers", noMaps);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /맵이 없습니다/, r.out);
  r = scxTool(TILES, {}, "build-layers", gap.dir);
  assert.equal(r.status, 0, r.out);
});

test("ground attack missions avoid maps whose starts the ground does not join (T059)", { skip: !enabled }, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(pick.dir, "catalog.json"), "utf8"));
  const layers = Object.fromEntries(catalog.maps.map(m => [m.file, m.layers]));
  assert.equal(layers["(4)Joined.scx"].joinedStarts, layers["(4)Joined.scx"].startCount, JSON.stringify(layers));
  assert.ok(layers["(4)Apart.scx"].joinedStarts < layers["(4)Apart.scx"].startCount, JSON.stringify(layers));
  const picks = type => JSON.parse(scxTool(TILES, {}, "pick-base-maps", pick.dir, "40", type).out.trim().split("\n").pop());
  for (const type of ["annihilation", "timed_raid"]) assert.deepEqual(Object.keys(picks(type)), ["(4)Joined.scx"], type);
  assert.deepEqual(Object.keys(picks("survival")).sort(), ["(4)Apart.scx", "(4)Joined.scx"]);
  // T137: an island city may take a map whose starts are apart, but not on the first mission (no transport yet).
  const islandPicks = n => JSON.parse(scxTool(TILES, {}, "pick-base-maps", pick.dir, "40", "annihilation", "", "", String(n), "10", "", "island").out.trim().split("\n").pop());
  assert.deepEqual(Object.keys(islandPicks(1)), ["(4)Joined.scx"], "first mission on an island city");
  assert.deepEqual(Object.keys(islandPicks(2)).sort(), ["(4)Apart.scx", "(4)Joined.scx"], "second mission on an island city");
});
