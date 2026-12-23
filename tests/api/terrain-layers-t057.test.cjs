// T057: terrain layers v2. The tileset files are Blizzard's and never on test machines, so the test makes a tiny
// tileset of its own (as placement-terrain.test.cjs does) and paints one of our original maps with it:
//   tile 0x0000  low ground, walkable and buildable
//   tile 0x0001  not walkable (cliff)
//   tile 0x0002  high ground, walkable and buildable
//   tile 0x0003  ramp (middle height), walkable
// The map: open low ground split down the middle by a wall 4 tiles thick, with or without a 3-tile ramp gap.
//   - the layers file saves and loads back the same layers (round trip), its header names the map file's hash
//   - walk8, height, ramp and the DD2 rule are as painted
//   - with the gap: one ground region, every start reaches every other, distances are symmetric and no shorter
//     than the straight line; one choke at the gap, as wide as the gap, on a ramp, between two plateaus
//   - without the gap: two regions, starts on the other side cannot be reached
//   - the import writes <map>.layers and a "layers" summary into the catalog; without the tileset, neither;
//     the layers are read only for the map file they were made from (layers-check)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "terrain-layers") : "";
const TILES = DIR && path.join(DIR, "tileset");
const NO_TILES = DIR && path.join(DIR, "no-tileset"); // never created: as on the server
const BASE = "(4)Original_Jungle.scx";
const W = 128;

function scxTool(tiles, ...args) {
  // Outside the repository, so a developer's work/tilesets is never picked up.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: tiles }, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}
const lastJson = out => JSON.parse(out.trim().split(/\r?\n/).pop());

function writeTileset(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cv5 = Buffer.alloc(52);
  cv5.writeUInt16LE(5, 0);                                  // group 0: terrain type 5, buildable
  for (let i = 0; i < 4; i++) cv5.writeUInt16LE(i, 20 + i * 2); // tile 0x000i -> mega-tile i
  const vf4 = Buffer.alloc(32 * 4);
  const flags = [0x0001, 0x0000, 0x0001 | 0x0004, 0x0001 | 0x0002 | 0x0010];
  for (let mega = 0; mega < 4; mega++) for (let m = 0; m < 16; m++) vf4.writeUInt16LE(flags[mega], mega * 32 + m * 2);
  for (const stem of ["badlands", "platform", "install", "ashworld", "jungle", "desert", "ice", "twilight"]) {
    fs.writeFileSync(path.join(dir, stem + ".cv5"), cv5);
    fs.writeFileSync(path.join(dir, stem + ".vf4"), vf4);
  }
}

// Wall over tiles x 62..65, all rows; the gap (ramp tiles) on rows 60..62.
const WALL = "rect:1:62:0:65:127";
const GAP = "rect:3:62:60:65:62";
const HIGH = "rect:2:20:50:35:75";      // a high plateau on the left half, 16 x 26 tiles
const DOODAD = "doodad:3216:1616";       // tile (100, 50)

function paint(name, steps) {
  const dir = path.join(DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  const map = path.join(dir, BASE);
  const r = scxTool(TILES, "paint-terrain", path.join(REPO_MAPS, BASE), map, ...steps);
  assert.equal(r.status, 0, r.out);
  return { dir, map };
}

function layers(p) {
  const out = path.join(p.dir, "layers");
  const r = scxTool(TILES, "layers", p.map, out);
  assert.equal(r.status, 0, r.out);
  return { json: lastJson(r.out), file: path.join(out, path.basename(p.map, ".scx") + ".layers"), out };
}

let gap, closed;
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  writeTileset(TILES);
  gap = paint("gap", ["fill:0", WALL, GAP, HIGH, DOODAD]);
  closed = paint("closed", ["fill:0", WALL]);
});

test("the layers file loads back the same layers; its header names the map file", { skip: !enabled }, () => {
  const l = layers(gap);
  const info = scxTool(TILES, "layers-info", l.file);
  assert.equal(info.status, 0, info.out);
  assert.deepEqual(lastJson(info.out), l.json);
  assert.equal(l.json.mapSha256, crypto.createHash("sha256").update(fs.readFileSync(gap.map)).digest("hex"));
  for (const name of ["walk8", "height", "ramp", "build", "terrain", "region", "reserve", "plateau", "chokes", "plateaus", "info"])
    assert.ok(l.json.layers.includes(name), name);
  for (const png of ["walk8", "height", "ramp", "build", "region", "clearance", "startDist.0", "overview"])
    assert.ok(fs.existsSync(path.join(l.out, png + ".png")), png);
  // Inside a Git repository the pictures go under work/ only.
  const repo = scxTool(TILES, "layers", gap.map, path.resolve(__dirname, "..", "..", "docs", "layers-test"));
  assert.notEqual(repo.status, 0, repo.out);
  assert.equal(fs.existsSync(path.resolve(__dirname, "..", "..", "docs", "layers-test")), false);
});

test("walk8, height, ramp and the DD2 rule are as painted", { skip: !enabled }, () => {
  const { info, plateaus } = layers(gap).json;
  const wallTiles = 4 * 128 - 4 * 3, doodadTiles = 1;
  assert.equal(info.walkPct, +(100 * (W * W - wallTiles - doodadTiles) / (W * W)).toFixed(2));
  assert.equal(info.buildPct, +(100 * (W * W - wallTiles - doodadTiles) / (W * W)).toFixed(2));   // the ramp tiles are in a buildable group
  assert.equal(info.tileset, "Jungle");
  const high = plateaus.filter(p => p.height === 2);
  assert.equal(high.length, 1, JSON.stringify(plateaus));
  assert.ok(Math.abs(high[0].tiles - 16 * 26) <= 4, `high plateau ${high[0].tiles} tiles`);
});

test("with the gap: one region, every start reaches every other, one choke at the ramp", { skip: !enabled }, () => {
  const { info, starts, chokes } = layers(gap).json;
  assert.equal(starts.length, 4);
  assert.ok(info.regions >= 1);
  for (const s of starts) {
    assert.equal(s.region, 1, `start ${s.slot} in region ${s.region}`);
    assert.equal(s.atStart, 0);
  }
  starts.forEach((a, i) => starts.forEach((b, j) => {
    const d = a.toStarts[j], back = b.toStarts[i];
    assert.notEqual(d, 65535, `start ${a.slot} cannot reach ${b.slot}`);
    // The way out starts at the start's own mini-tile, the way back ends anywhere in its tile: up to one tile apart.
    assert.ok(Math.abs(d - back) <= 4, `${a.slot}->${b.slot} ${d}, back ${back}`);
    const straight = Math.hypot(a.xPx - b.xPx, a.yPx - b.yPx) / 8;
    // A diagonal step counts 11px (8 x 1.375, under 8 x 1.414): up to 3% under the straight line, plus a tile.
    assert.ok(d >= straight * 0.97 - 4, `${a.slot}->${b.slot} ${d} shorter than the straight line ${straight}`);
  }));
  // Starts on the two sides go round through the gap: longer than the straight line.
  const left = starts.filter(s => s.xPx < 62 * 32), right = starts.filter(s => s.xPx >= 66 * 32);
  assert.ok(left.length && right.length, JSON.stringify(starts.map(s => [s.xPx, s.yPx])));
  const atGap = chokes.filter(c => c.xPx >= 60 * 32 && c.xPx < 68 * 32 && c.yPx >= 58 * 32 && c.yPx < 65 * 32);
  assert.equal(atGap.length, 1, JSON.stringify(chokes));
  assert.ok(Math.abs(atGap[0].widthPx - 96) <= 16, `width ${atGap[0].widthPx}`);
  assert.equal(atGap[0].ramp, true);
  assert.ok(atGap[0].plateaus.length >= 2, JSON.stringify(atGap[0]));
});

test("without the gap: two regions, the other side cannot be reached", { skip: !enabled }, () => {
  const { info, starts } = layers(closed).json;
  assert.ok(info.regions >= 2);
  const sideOf = s => s.xPx < 62 * 32 ? "L" : "R";
  starts.forEach((a, i) => starts.forEach((b, j) => {
    if (sideOf(a) === sideOf(b)) { assert.notEqual(a.toStarts[j], 65535); assert.equal(a.region, b.region); }
    else { assert.equal(a.toStarts[j], 65535); assert.notEqual(a.region, b.region); }
  }));
});

test("the import writes <map>.layers and a catalog summary; without the tileset neither", { skip: !enabled }, () => {
  assert.equal(scxTool(TILES, "catalog-base-maps", gap.dir).status, 0);
  const file = path.join(gap.dir, "(4)Original_Jungle.layers");
  const entry = JSON.parse(fs.readFileSync(path.join(gap.dir, "catalog.json"), "utf8").replace(/^\uFEFF/, "")).maps[0];
  assert.ok(fs.existsSync(file));
  assert.equal(entry.layers.version, 3);
  assert.equal(entry.layers.file, "(4)Original_Jungle.layers");
  assert.equal(entry.layers.bytes, fs.statSync(file).size);
  assert.ok(entry.layers.chokes >= 1 && entry.layers.rampChokes >= 1 && entry.layers.plateaus >= 2);
  assert.ok(entry.placement, "v1 is still there");
  // The server reads it only for the map file it was made from.
  assert.equal(scxTool(NO_TILES, "layers-check", gap.map).out.trim(), "1");
  const other = paint("gap-changed", ["fill:0", WALL, GAP]);
  fs.copyFileSync(file, path.join(other.dir, "(4)Original_Jungle.layers"));
  assert.equal(scxTool(NO_TILES, "layers-check", other.map).out.trim(), "0");

  fs.rmSync(file);
  assert.equal(scxTool(NO_TILES, "catalog-base-maps", closed.dir).status, 0);
  const plain = JSON.parse(fs.readFileSync(path.join(closed.dir, "catalog.json"), "utf8").replace(/^\uFEFF/, "")).maps[0];
  assert.equal(plain.layers, undefined);
  assert.equal(fs.existsSync(path.join(closed.dir, "(4)Original_Jungle.layers")), false);
  // T057 review: one byte changed anywhere in a layer is refused too (the file ends with its SHA-256, version 3).
  fs.writeFileSync(file, fs.readFileSync(path.join(gap.dir, "..", "gap", "layers", "(4)Original_Jungle.layers")));
  assert.equal(scxTool(NO_TILES, "layers-check", gap.map).out.trim(), "1");
  const good = fs.readFileSync(file);
  for (const at of [60, Math.floor(good.length / 3), Math.floor(good.length / 2), good.length - 40, good.length - 1]) {
    const bad = Buffer.from(good);
    bad[at] ^= 0x01;
    fs.writeFileSync(file, bad);
    assert.equal(scxTool(NO_TILES, "layers-check", gap.map).out.trim(), "0", `byte ${at} changed`);
  }
  fs.writeFileSync(file, good);
  assert.equal(scxTool(NO_TILES, "layers-check", gap.map).out.trim(), "1");
  // A layers file that is not one is refused.
  fs.writeFileSync(path.join(DIR, "bad.layers"), "SCIL junk");
  assert.notEqual(scxTool(TILES, "layers-info", path.join(DIR, "bad.layers")).status, 0);
});
