// T098: a listed map that says VER 59 but TYPE "RAWB" (Brood War) is imported, as Circuit Breakers 1.0
// needs; a VER 59 map without "RAWB" is still left out. A mission is written as VER 206 either way.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");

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

// Our original maps keep scenario.chk uncompressed after the 32-byte MPQ header.
function withSections(base, ver, type) {
  const buf = Buffer.from(fs.readFileSync(path.join(REPO_MAPS, base)));
  let p = 32, sawVer = false, sawType = false;
  while (p + 8 <= buf.length && !(sawVer && sawType)) {
    const name = buf.toString("latin1", p, p + 4), size = buf.readInt32LE(p + 4);
    if (name === "VER ") { buf.writeUInt16LE(ver, p + 8); sawVer = true; }
    if (name === "TYPE") { buf.write(type, p + 8, 4, "latin1"); sawType = true; }
    p += 8 + size;
  }
  assert.ok(sawVer && sawType, `${base}: VER and TYPE sections`);
  return buf;
}

test("a VER 59 map marked TYPE RAWB is imported; without RAWB it is left out (T098)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "ver-import-t098");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ["resources", "data"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const maps = [
    ["(4)Rawb59.scx", withSections("(4)Original_Jungle.scx", 59, "RAWB"), "(4)Rawb59_1111111111.scx"],
    ["(4)Raws59.scx", withSections("(4)Original_Desert.scx", 59, "RAWS"), "(4)Raws59_2222222222.scx"]
  ];
  writeZip(path.join(dir, "resources", "maps.zip"), maps.map(([n, d]) => [n, d]));
  const list = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: null, maps: maps.map(([name, data, file], i) => ({
    title: name, format: "scx", status: "ok", sha256: sha256(data), tier: "unranked", file, suggestedMissions: [],
    source: { archive: "resources/maps.zip", entryIndex: i, entryName: name }
  })) };
  const listPath = path.join(dir, "data", "official_maps_distinct.json");
  fs.writeFileSync(listPath, JSON.stringify(list));
  const out = path.join(dir, "official");
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, listPath], { stdio: "pipe" });
  assert.deepEqual(fs.readdirSync(out).filter(f => f.endsWith(".scx")), ["(4)Rawb59_1111111111.scx"]);
  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  assert.match(report.Rejected.find(r => r.includes("Raws59")) || "", /Brood War 맵 정보가 아님 \(VER 59\)/);
  const catalog = JSON.parse(fs.readFileSync(path.join(out, "catalog.json"), "utf8"));
  assert.deepEqual(catalog.maps.map(m => m.file), ["(4)Rawb59_1111111111.scx"]);
});
