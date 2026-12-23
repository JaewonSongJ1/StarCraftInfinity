// T058: placing and checking on the terrain layers v2. As in terrain-layers-t057.test.cjs, the test makes a tiny
// tileset of its own (the real files are Blizzard's) and paints one of our original maps with it:
//   tile 0x0000  low ground, walkable and buildable
//   tile 0x0001  not walkable (cliff)
//   tile 0x0002  high ground, walkable and buildable
//   tile 0x0003  ramp (middle height), walkable
// Two pools of one map each, catalogued with the tileset so each map has its .layers file:
//   "gap"    open ground split by a wall 4 tiles thick with a 3-tile ramp gap (one ground region)
//   "closed" the same wall with no gap (two ground regions: an island map for the starts on the other side)
//   "pockets" open ground with walled rings (12 x 12 tiles) all over it but the corners: closed pockets of
//            buildable ground the starts cannot walk to, where a placer without the region rule puts things
// What is checked:
//   - the pool check of both maps (five mission types, zerg, terran and protoss enemies in turn) finds nothing on the
//     layers: no overlaps, every protoss building powered, nothing on the wall, every ground
//     unit on its start's ground, waves with a ground path (the placer keeps to the layers)
//   - the check finds what is wrong, put into a built mission: an unpowered gateway, two depots on one spot, a depot
//     on the wall, a marine of the player beyond the wall of the closed map; sunken colonies far from any hatchery
//     are fine (T084: the game spreads creep under pre-placed zerg buildings)
//   - without the layers file the pool check works as before (the tile check)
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "placement-layers") : "";
const TILES = DIR && path.join(DIR, "tileset");
const BASE = "(4)Original_Jungle.scx";

function scxTool(tiles, env, ...args) {
  // Outside the repository, so a developer's work/tilesets is never picked up.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: tiles, SCI_POOL_ONLY: "", SCI_LAYERS: "", ...env }, maxBuffer: 64 * 1024 * 1024 });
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

// A pool folder holding the painted map, catalogued with the tileset (so with <map>.layers).
function pool(name, steps) {
  const dir = path.join(DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  const map = path.join(dir, BASE);
  let r = scxTool(TILES, {}, "paint-terrain", path.join(REPO_MAPS, BASE), map, ...steps);
  assert.equal(r.status, 0, r.out);
  r = scxTool(TILES, {}, "catalog-base-maps", dir);
  assert.equal(r.status, 0, r.out);
  assert.ok(fs.existsSync(path.join(dir, "(4)Original_Jungle.layers")), "layers file");
  return { dir, map, keep: path.join(DIR, name + "-missions") };
}

let gap, closed, pockets;

// rings 12 x 12 tiles (wall 1 tile) every 18 tiles, the corners (the starts) left open
function rings() {
  const steps = [];
  for (let y = 4; y + 12 <= 124; y += 18) for (let x = 4; x + 12 <= 124; x += 18) {
    if ((x < 30 || x > 90) && (y < 30 || y > 90)) continue;
    steps.push(`rect:1:${x}:${y}:${x + 11}:${y}`, `rect:1:${x}:${y + 11}:${x + 11}:${y + 11}`, `rect:1:${x}:${y}:${x}:${y + 11}`, `rect:1:${x + 11}:${y}:${x + 11}:${y + 11}`);
  }
  return steps;
}
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  writeTileset(TILES);
  gap = pool("gap", ["fill:0", WALL, GAP]);
  closed = pool("closed", ["fill:0", WALL]);
  pockets = pool("pockets", ["fill:0", ...rings()]);
});

function poolCheck(p, env = {}) {
  fs.mkdirSync(p.keep, { recursive: true });
  return scxTool(TILES, env, "check-pool-missions", p.dir, p.keep);
}

test("the pool check finds nothing on the layers: the placer keeps to them (T058)", { skip: !enabled }, () => {
  for (const p of [gap, closed, pockets]) {
    const r = poolCheck(p);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /문제 0개/, r.out);
    assert.doesNotMatch(r.out, /겹침|전원 밖|크립 밖|지을 수 없는|걸을 수 없는|이어지지 않은|자원 통로|자원 3타일|지상 길 없음/, r.out);
    assert.equal(fs.readdirSync(p.keep).filter(f => f.endsWith(".scx")).length, 5);
  }
});

// A built mission with units put in (paint-terrain keeps the mission's terrain and adds units), checked on the layers.
function checkWith(p, type, units) {
  const file = fs.readdirSync(p.keep).find(f => f.startsWith(`CHECK_${type}_`));
  assert.ok(file, `${type} mission of ${p.dir}`);
  const out = path.join(DIR, `${path.basename(p.dir)}-${type}-changed.scx`);
  const r = scxTool(TILES, {}, "paint-terrain", path.join(p.keep, file), out, ...units.map(u => "unit:" + u.join(":")));
  assert.equal(r.status, 0, r.out);
  return scxTool(TILES, {}, "check-mission", out, p.map).out;
}

test("the check finds overlaps, power, unbuildable ground and ground the start cannot reach, not creep (T058, T084)", { skip: !enabled }, () => {
  // the missions as built have none of it
  for (const p of [gap, closed]) for (const type of ["annihilation", "survival"]) {
    const out = scxTool(TILES, {}, "check-mission", path.join(p.keep, fs.readdirSync(p.keep).find(f => f.startsWith(`CHECK_${type}_`))), p.map).out;
    assert.doesNotMatch(out, /겹침|전원 밖|크립 밖|지을 수 없는|이어지지 않은/, out);
  }
  // annihilation is the first mission of the pool check: its enemy (player 2) is zerg
  const out = checkWith(gap, "annihilation", [
    [160, 1, 1024, 1040],                         // a gateway with no pylon anywhere near
    [109, 1, 3008, 1040], [109, 1, 3008, 1040],   // two depots on one spot
    [109, 1, 64 * 32, 30 * 32 + 16],              // a depot on the wall
    [146, 1, 1024, 3600], [146, 1, 3008, 3600], [146, 1, 1024, 400], [146, 1, 3008, 400]   // sunkens round the map
  ]);
  assert.match(out, /건물 160이 \(1024,1040\)에서 파일런 전원 밖/, out);
  assert.match(out, /겹침: P2 유닛 109\(3008,1040\)과 P2 유닛 109\(3008,1040\)/, out);
  assert.match(out, /유닛 109이 \(2048,976\)에서 지을 수 없는 곳/, out);
  assert.doesNotMatch(out, /크립/, out);
  // the closed map: a marine of the player on each side of the wall, one of them on ground its start cannot reach
  const human = checkWith(closed, "annihilation", [[0, 0, 1024, 2048], [0, 0, 3072, 2048]]);
  const beyond = human.match(/P1 유닛 0이 \((\d+),2048\)에서 시작점과 지상으로 이어지지 않은 곳/g) || [];
  assert.equal(beyond.length, 1, human);
});

test("without the layers file the pool check works as before (T058)", { skip: !enabled }, () => {
  fs.renameSync(path.join(gap.dir, "(4)Original_Jungle.layers"), path.join(DIR, "kept.layers"));
  try {
    const r = poolCheck({ ...gap, keep: path.join(DIR, "gap-v1-missions") });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /지형 배치 점검 포함/);
    assert.doesNotMatch(r.out, /겹침|크립 밖|이어지지 않은/, r.out);
  } finally {
    fs.renameSync(path.join(DIR, "kept.layers"), path.join(gap.dir, "(4)Original_Jungle.layers"));
  }
  // SCI_LAYERS=0 turns them off the same way (the comparison of the pool before and after T058)
  const off = poolCheck({ ...gap, keep: path.join(DIR, "gap-off-missions") }, { SCI_LAYERS: "0" });
  assert.equal(off.status, 0, off.out);
});
