// T029: units go only where they can walk and buildings only where they can be built. The tile attributes
// (cv5, vf4) are Blizzard files that are never on test machines, so these tests make a tiny tileset of
// their own and paint our original maps with it ("ScxTool paint-terrain"):
//   tile 0x0000  walkable and buildable
//   tile 0x0001  not walkable (cliff)
//   tile 0x0010  walkable, not buildable (the tile group has the "unbuildable" flag)
// The grid is computed at import into catalog.json (the server has no tileset files) and used from there.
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
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "placement-terrain") : "";
const TILES = DIR && path.join(DIR, "tileset");
const NO_TILES = DIR && path.join(DIR, "no-tileset"); // never created: as on the server
const BASE = "(4)Original_Jungle.scx";

function scxTool(env, ...args) {
  // Run outside the repository, so a developer's work/tilesets is never picked up by accident.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], {
    encoding: "latin1", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: env }
  });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
// ScxTool writes UTF-8 whatever the console code page (T029 review).
const korean = s => Buffer.from(s, "latin1").toString("utf8");

function writeTileset(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cv5 = Buffer.alloc(52 * 2);
  cv5.writeUInt16LE(0x0000, 2);        // group 0: buildable
  cv5.writeUInt16LE(0, 20);            //   tile 0x0000 -> mega-tile 0
  cv5.writeUInt16LE(1, 22);            //   tile 0x0001 -> mega-tile 1
  cv5.writeUInt16LE(0x0080, 52 + 2);   // group 1: unbuildable
  cv5.writeUInt16LE(0, 52 + 20);       //   tile 0x0010 -> mega-tile 0
  const vf4 = Buffer.alloc(32 * 2);
  for (let i = 0; i < 16; i++) vf4.writeUInt16LE(1, i * 2); // mega-tile 0: all mini-tiles walkable
  for (const stem of ["badlands", "platform", "install", "ashworld", "jungle", "desert", "ice", "twilight"]) {
    fs.writeFileSync(path.join(dir, stem + ".cv5"), cv5);
    fs.writeFileSync(path.join(dir, stem + ".vf4"), vf4);
  }
}

function grid(map) {
  const r = scxTool(TILES, "placement-grid", map);
  assert.equal(r.status, 0, r.out);
  return JSON.parse(r.out.trim().split(/\r?\n/).pop());
}

function catalogOf(dir) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
  return c.maps || c.Maps;
}

// A pool folder holding one painted map; the catalog is made with or without the tileset files.
function pool(name, steps, tilesForCatalog) {
  const dir = path.join(DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  const map = path.join(dir, BASE);
  const r = scxTool(TILES, "paint-terrain", path.join(REPO_MAPS, BASE), map, ...steps);
  assert.equal(r.status, 0, r.out);
  assert.equal(scxTool(tilesForCatalog, "catalog-base-maps", dir).status, 0);
  return { dir, map };
}

// The four mission types the pool check builds, kept, then each read with the tileset files.
function buildAndCheck(p, tilesWhileBuilding) {
  const keep = path.join(p.dir, "built");
  fs.rmSync(keep, { recursive: true, force: true });
  scxTool(tilesWhileBuilding, "check-pool-missions", p.dir, keep);
  const files = fs.readdirSync(keep).filter(f => f.endsWith(".scx"));
  assert.equal(files.length, 4, `missions built: ${files}`);
  let problems = 0;
  for (const f of files) {
    const r = scxTool(TILES, "check-mission", path.join(keep, f), p.map);
    problems += korean(r.out).split("\n").filter(l => l.includes("곳에 있음")).length;
  }
  return problems;
}

// Tiles from each start toward the map's middle, where the generated squads and buildings go.
function blockedTowardMiddle(starts, width, height) {
  return starts.map(s => {
    const tx = s.xPx >> 5, ty = s.yPx >> 5;
    const dx = tx < width / 2 ? 1 : -1, dy = ty < height / 2 ? 1 : -1;
    const xs = [tx + 4 * dx, tx + 15 * dx].sort((a, b) => a - b), ys = [ty + 4 * dy, ty + 15 * dy].sort((a, b) => a - b);
    return `rect:1:${xs[0]}:${ys[0]}:${xs[1]}:${ys[1]}`;
  });
}

let starts = [];
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  writeTileset(TILES);
  const plain = pool("plain", ["fill:0"], TILES);
  starts = catalogOf(plain.dir)[0].starts;
});

test("the grid follows the tiles: cliffs, unbuildable groups, extra MTXM sections, sprites and doodads", { skip: !enabled }, () => {
  const total = 128 * 128;
  const plain = path.join(DIR, "plain", BASE);
  assert.deepEqual(grid(plain), { width: 128, height: 128, walkable: total, buildable: total });

  const p = pool("painted", ["fill:0", "rect:1:10:10:19:19", "rect:16:40:40:44:44"], TILES);
  assert.deepEqual(grid(p.map), { width: 128, height: 128, walkable: total - 100, buildable: total - 100 - 25 });

  // Protected maps add short MTXM sections; StarCraft writes each over the start of the tiles.
  const o = pool("overlay", ["fill:1", "overlay:0:300", "overlay:1:100"], TILES);
  assert.equal(grid(o.map).walkable, 200, "tiles 100-299 of the first overlay stay walkable");

  // A THG2 sprite blocks the tile under it.
  const s = pool("sprite", ["fill:0", "sprite:1000:1000"], TILES);
  assert.equal(grid(s.map).walkable, total - 1);

  // So does a DD2 doodad (its tiles are in MTXM too; the tile under it is blocked on top of that).
  const d = pool("doodad", ["fill:0", "doodad:1500:1500"], TILES);
  assert.equal(grid(d.map).walkable, total - 1);
});

test("import stores the grid and the start spots read from the map; without tileset files there is no grid", { skip: !enabled }, () => {
  const withTiles = catalogOf(path.join(DIR, "painted"))[0];
  assert.match(withTiles.placement, /^v1:128x128:/);
  assert.equal(withTiles.starts.length, withTiles.startLocations);
  assert.ok(withTiles.starts.every(s => s.minerals >= 4 && /^[NS][WE]$/.test(s.quadrant)), JSON.stringify(withTiles.starts));

  const noTiles = pool("no-grid", ["fill:0"], NO_TILES);
  assert.equal(catalogOf(noTiles.dir)[0].placement, undefined);
});

test("units and buildings move off cliffs near their base", { skip: !enabled }, () => {
  assert.equal(starts.length, 4);
  const steps = ["fill:0", ...blockedTowardMiddle(starts, 128, 128)];

  // The server has no tileset files: it uses the grid in the catalog.
  const p = pool("cliffs", steps, TILES);
  assert.equal(buildAndCheck(p, NO_TILES), 0, "units on cliffs with the catalog grid");

  // Without a grid anywhere, the same missions put units on the cliffs: the test above can fail.
  const old = pool("cliffs-old", steps, NO_TILES);
  assert.ok(buildAndCheck(old, NO_TILES) > 0, "the cliffs do not get in the way of the missions");
});

test("buildings stay off unbuildable ground", { skip: !enabled }, () => {
  const steps = ["fill:0", ...blockedTowardMiddle(starts, 128, 128).map(s => s.replace("rect:1:", "rect:16:"))];
  const p = pool("unbuildable", steps, TILES);
  assert.equal(buildAndCheck(p, NO_TILES), 0);
  const old = pool("unbuildable-old", steps, NO_TILES);
  assert.ok(buildAndCheck(old, NO_TILES) > 0, "no building wanted to stand on the unbuildable ground");
});

test("when nothing near the wanted spot is free, units go to free ground near their start", { skip: !enabled }, () => {
  // Only a 16x16 square around each start is ground; everything else is cliff.
  const steps = ["fill:1", ...starts.map(s => {
    const tx = s.xPx >> 5, ty = s.yPx >> 5;
    return `rect:0:${tx - 8}:${ty - 8}:${tx + 7}:${ty + 7}`;
  })];
  const p = pool("islands", steps, TILES);
  assert.equal(buildAndCheck(p, NO_TILES), 0);
});

test("the checks report units on terrain they cannot stand on", { skip: !enabled }, () => {
  const old = pool("report", ["fill:0", ...blockedTowardMiddle(starts, 128, 128)], NO_TILES);
  const keep = path.join(old.dir, "built");
  scxTool(NO_TILES, "check-pool-missions", old.dir, keep);
  const bad = fs.readdirSync(keep).map(f => scxTool(TILES, "check-mission", path.join(keep, f), old.map)).find(r => r.status !== 0);
  assert.ok(bad, "no mission was reported");
  assert.match(korean(bad.out), /P\d 유닛 \d+이 \(\d+,\d+\)에서 (걸을|지을) 수 없는 곳에 있음/);

  // The pool check says whether it looked at the terrain.
  assert.match(korean(scxTool(TILES, "check-pool-missions", old.dir).out), /지형 배치 점검 포함/);
  assert.match(korean(scxTool(NO_TILES, "check-pool-missions", old.dir).out), /지형 배치는 점검하지 않았습니다/);
});

// T030: units the map maker gave players 1-8 (turrets and heroes of UMS maps) are not part of our mission;
// neutral units stay.
function unitsOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  assert.equal(scxTool(TILES, "dump-chk", scx, out).status, 0);
  const b = fs.readFileSync(out);
  fs.rmSync(out);
  let unit = null;
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    if (name === "UNIT") unit = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  const list = [];
  for (let o = 0; unit && o + 36 <= unit.length; o += 36)
    list.push({ x: unit.readUInt16LE(o + 4), y: unit.readUInt16LE(o + 6), id: unit.readUInt16LE(o + 8), owner: unit[o + 16] });
  return list;
}

test("the map maker's units of players 1-8 are left out of the mission, neutral ones stay", { skip: !enabled }, () => {
  const steps = ["fill:0", "unit:124:0:2000:2000", "unit:20:5:2100:2100", "unit:90:11:2200:2200"];
  const p = pool("map-units", steps, TILES);
  const keep = path.join(p.dir, "built");
  const r = scxTool(TILES, "check-pool-missions", p.dir, keep);
  assert.equal(r.status, 0, korean(r.out));
  for (const f of fs.readdirSync(keep)) {
    const units = unitsOf(path.join(keep, f));
    assert.ok(!units.some(u => u.x === 2000 && u.y === 2000 && u.id === 124), `${f}: player 1's turret is still there`);
    assert.ok(!units.some(u => u.x === 2100 && u.y === 2100 && u.id === 20), `${f}: player 6's unit is still there`);
    assert.ok(units.some(u => u.x === 2200 && u.y === 2200 && u.id === 90 && u.owner === 11), `${f}: the neutral critter is gone`);
    assert.ok(units.some(u => u.id >= 176 && u.id <= 178), `${f}: the minerals are gone`);
  }
  // The check finds such units when they are left in: the base map itself has two.
  const self = scxTool(TILES, "check-mission", p.map, p.map);
  assert.notEqual(self.status, 0);
  assert.match(korean(self.out), /원본 맵의 플레이어 유닛이 2개 남음/);
});
