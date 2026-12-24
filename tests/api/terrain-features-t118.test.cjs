// T118 (second part): how much terrain a map has, and the verdict: normal, border (for the user to look at) or
// clear (next to no terrain). The tileset files are Blizzard's and never on test machines, so the test makes a tiny
// tileset of its own (as terrain-layers-t057.test.cjs does) and paints one of our original maps with it:
//   tile 0 low ground, tile 1 not walkable, tile 2 high ground, tile 3 ramp.
//   - flat.scx: all low ground: score 0, clear
//   - border.scx: a high strip and two walls: score 25-45, border
//   - rich.scx: half high, walls with ramps across the map: normal
//   - terrain-sheet: the listed maps' terrain minimaps on one page, no script
//   - the import leaves out the maps the user took out (the 14 clear ones), with the user's reason, and keeps a border map
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "terrain-t118") : "";
const TILES = DIR && path.join(DIR, "tileset");
const MAPS = DIR && path.join(DIR, "maps");
const BASE = path.join(REPO_MAPS, "(4)Original_Jungle.scx");

function scxTool(...args) {
  // Outside the repository, so a developer's work/tilesets is never picked up.
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8", cwd: DIR, env: { ...process.env, SCI_TILESET_DIR: TILES }, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
  return r.stdout;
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

function rows(csv) {
  const lines = fs.readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = lines[0].split(",");
  return Object.fromEntries(lines.slice(1).map(l => {
    const cells = l.match(/("[^"]*"|[^,]*)(?:,|$)/g).map(c => c.replace(/,$/, "").replace(/^"|"$/g, ""));
    const r = Object.fromEntries(head.map((k, i) => [k, cells[i]]));
    return [r.file, r];
  }));
}

test("terrain-stats measures heights, edges and open ground and sorts maps into normal, border and clear (T118)", { skip: !enabled }, () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(MAPS, { recursive: true });
  writeTileset(TILES);
  const paint = (name, ...steps) => scxTool("paint-terrain", BASE, path.join(MAPS, name), ...steps);
  paint("flat.scx", "fill:0");
  paint("border.scx", "fill:0", "rect:2:0:0:127:40", "rect:1:40:50:50:90", "rect:1:80:50:90:90");
  const walls = ["rect:1:20:0:22:127", "rect:1:40:0:42:127", "rect:1:84:0:86:127", "rect:1:104:0:106:127", "rect:1:0:40:127:42", "rect:1:0:84:127:86"];
  const ramps = ["rect:3:20:60:22:64", "rect:3:40:20:42:24", "rect:3:84:100:86:104"];
  paint("rich.scx", "fill:0", "rect:2:0:0:63:127", ...walls, ...ramps);
  const csv = path.join(DIR, "terrain.csv");
  scxTool("terrain-stats", MAPS, csv);
  const r = rows(csv);

  const flat = r["flat.scx"];
  assert.equal(+flat.walkPct, 100);
  assert.equal(+flat.levels, 1);
  assert.equal(+flat.topLevelPct, 100);
  assert.equal(+flat.edgesPer100, 0);
  assert.equal(+flat.openPct, 100);
  assert.equal(+flat.score, 0);
  assert.equal(flat.verdict, "clear");
  assert.match(flat.reason, /지형 점수 0 \(기준 25\)/);

  const border = r["border.scx"];
  assert.equal(+border.levels, 2);
  assert.ok(+border.highPct > 30 && +border.highPct < 40, border.highPct);
  assert.ok(+border.heightEdgesPer100 > 0);
  assert.ok(+border.score >= 25 && +border.score < 45, border.score);
  assert.equal(border.verdict, "border");

  const rich = r["rich.scx"];
  assert.ok(+rich.topLevelPct < 55, rich.topLevelPct);
  assert.ok(+rich.edgesPer100 > 5, rich.edgesPer100);
  assert.ok(+rich.openPct < 80, rich.openPct);
  assert.ok(+rich.score >= 45, rich.score);
  assert.equal(rich.verdict, "normal");
  assert.equal(rich.reason, "");
  // the score is the mean of its three parts, as the page says
  const part = x => Math.min(100, x);
  const want = (part((100 - +rich.topLevelPct) * 2) + part(+rich.edgesPer100 * 5) + (100 - +rich.openPct)) / 3;
  assert.ok(Math.abs(+rich.score - want) < 0.2, `${rich.score} vs ${want}`);
});

test("terrain-sheet puts the listed maps' terrain minimaps on one page (T118)", { skip: !enabled }, () => {
  const list = path.join(DIR, "list.txt");
  fs.writeFileSync(list, "# 분명\nflat.scx\n# 정상\nrich.scx\n");
  const out = path.join(DIR, "sheet.html");
  scxTool("terrain-sheet", MAPS, list, out);
  const html = fs.readFileSync(out, "utf8");
  assert.equal((html.match(/data:image\/png;base64,/g) || []).length, 2);
  assert.match(html, /<h2>분명<\/h2>/);
  assert.match(html, /지형 점수 0<br>/);
  assert.match(html, /청록 점: 미네랄 덩어리/);
  assert.doesNotMatch(html, /<script/i);
  const png = Buffer.from(html.match(/base64,([^"]+)"/)[1], "base64");
  assert.equal(png.readUInt32BE(0), 0x89504e47);
});

// A zip with stored (uncompressed) entries, UTF-8 names.
function writeZip(file, entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, end]));
}

test("the import leaves out the maps the user took out for their terrain (T118)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "terrain-import-t118");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ["resources", "data"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");
  const maps = [
    ["flatlands.scx", fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx")), "flatlands_9c87e3ff90.scx"],
    ["neo.scx", fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Ice.scx")), "Neo Nazi_0932378ed4.scx"],
    // a border map the user keeps
    ["fortress.scx", fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Desert.scx")), "(4)The Fortress SE2.0_bc4977042f.scx"]
  ];
  writeZip(path.join(dir, "resources", "maps.zip"), maps.map(([n, d]) => [n, d]));
  const list = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: null, maps: maps.map(([name, data, file], i) => ({
    title: name, format: "scx", status: "ok", sha256: sha256(data), tier: "unranked", file, suggestedMissions: [],
    source: { archive: "resources/maps.zip", entryIndex: i, entryName: name }
  })) };
  const listPath = path.join(dir, "data", "official_maps_distinct.json");
  fs.writeFileSync(listPath, JSON.stringify(list));
  const out = path.join(dir, "official");
  const r = spawnSync("dotnet", [SCXTOOL, "import-official-maps", out, listPath], { encoding: "utf8", cwd: dir });
  assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
  assert.deepEqual(fs.readdirSync(out).filter(f => f.endsWith(".scx")), ["(4)The Fortress SE2.0_bc4977042f.scx"]);
  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  for (const name of ["flatlands", "neo.scx"])
    assert.match(report.Rejected.find(x => x.includes(name)) || "", /지형 요소 부족 \(사용자 판단\)/, name);
});
