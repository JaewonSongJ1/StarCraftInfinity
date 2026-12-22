// T021: the official map pool. The real tournament maps are never in the repository or on test machines,
// so these tests stand in for them with our own original maps:
//   - "ScxTool import-official-maps" keeps a usable map once and rejects the rest with a reason
//   - a server whose workspace has work/base_maps/official takes mission maps from it and logs the pool
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const zlib = require("node:zlib");
const { spawn, execFileSync } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const USER = { "X-User-Id": "officialpool" };

// A zip with stored (uncompressed) entries: enough for System.IO.Compression to read.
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

test("import keeps a usable map once and says why it left out the others", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "official-import");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const four = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  const three = fs.readFileSync(path.join(REPO_MAPS, "(3)Original_Desert_Triangle128.scx"));
  const zip = path.join(dir, "maps.zip");
  writeZip(zip, [
    ["2010/(4)Jungle Story(Ob).scx", four],     // observer copy of the next map: same terrain
    ["2010/(4)Jungle Story.scx", four],          // the plain release wins
    ["2011/(2)Two Player Name.scx", three],      // 3 start locations under a "(2)" name
    ["2012/(3)Desert Run.scx", three],
    ["2012/(4)Broken.scx", Buffer.from("not a map")],
    ["2013/(4)Old Classic.scm", four],
    ["readme.doc", Buffer.from("x")]
  ]);
  const out = path.join(dir, "official");
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, zip], { stdio: "pipe" });

  const files = fs.readdirSync(out).filter(f => f.endsWith(".scx")).sort();
  assert.equal(files.length, 2, files.join(", "));
  assert.match(files[0], /^\(3\)Desert_Run_[0-9a-f]{6}\.scx$/);
  assert.match(files[1], /^\(4\)Jungle_Story_[0-9a-f]{6}\.scx$/);

  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  assert.equal(report.Scanned, 6);
  assert.equal(report.Imported, 2);
  const why = name => report.Rejected.find(r => r.includes(name)) || "";
  assert.match(why("Jungle Story(Ob)"), /같은 지형/);
  assert.match(why("Two Player Name"), /인원과 다름/);
  assert.match(why("Broken"), /열 수 없음/);
  assert.match(why("Old Classic"), /\.scm/);
  assert.equal(report.SourceOf[files[1]], "maps.zip/2010/(4)Jungle Story.scx");

  const catalog = JSON.parse(fs.readFileSync(path.join(out, "catalog.json"), "utf8"));
  assert.deepEqual(catalog.maps.map(m => m.file).sort(), files);
  assert.equal(catalog.maps.find(m => m.file === files[1]).startLocations, 4);
});

let proc, B, WS, logFile;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

async function startServer() {
  WS = path.join(LOCAL_WS, "..", "ws-official");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // map-pick.test.cjs rewrites ws-local's original catalog for a moment while it runs; take the repo's.
  fs.copyFileSync(path.join(REPO_MAPS, "catalog.json"), path.join(WS, "base_maps", "original", "catalog.json"));
  // A small stand-in pool: three of our own maps under new names, with their catalog entries.
  const pool = path.join(WS, "work", "base_maps", "official");
  fs.mkdirSync(pool, { recursive: true });
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(REPO_MAPS, "catalog.json"), "utf8"));
  const picks = ["(4)Original_Jungle.scx", "(4)Original_Desert.scx", "(4)Original_Twilight.scx"];
  const maps = picks.map((f, i) => {
    const name = `(4)Pool_Map_${i}_abcdef.scx`;
    fs.copyFileSync(path.join(REPO_MAPS, f), path.join(pool, name));
    return { ...repoCatalog.maps.find(m => m.file === f), file: name };
  });
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...repoCatalog, maps }, null, 2));
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({
    installDir: path.join(WS, "no-starcraft"), mapsDir: path.join(WS, "no-starcraft", "Maps"),
    replaysDir: path.join(WS, "no-starcraft", "Maps", "Replays"), deployFolderName: "TestCampaign", aiProvider: "none"
  }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  logFile = path.join(WS, "..", "ws-official.log");
  const log = fs.openSync(logFile, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("official-pool test server did not start");
}

test.after(() => { if (proc && proc.exitCode === null) proc.kill(); });

test("missions take their map from the official pool when there is one, and the log says so", { skip: !enabled }, async () => {
  await startServer();
  const bm = await call(B, "GET", "/api/base-maps");
  assert.match(bm.json.baseMapsDir, /work[\\/]base_maps[\\/]official$/);
  assert.equal(bm.json.count, 3);

  for (const race of ["Terran", "Zerg"]) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
    const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race, missionLimit: 10 } });
    assert.equal(r.status, 200, r.text);
    assert.match(r.json.baseMap, /^\(4\)Pool_Map_\d_abcdef\.scx$/);
  }
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  // The server log is in the console code page; the pool folder path is ASCII.
  assert.match(fs.readFileSync(logFile, "latin1"), /work[\\/]base_maps[\\/]official \(3/);
});

// Only on a machine that has imported the real pool (never on CI): every catalogued map is there, opens
// as a Brood War map with the standard VCOD table and has the start locations the catalog says.
const REAL_POOL = path.resolve(__dirname, "..", "..", "work", "base_maps", "official");
const hasRealPool = fs.existsSync(path.join(REAL_POOL, "catalog.json"));
test("the imported official pool matches its catalog", { skip: !hasRealPool && "no imported official pool on this machine" }, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(REAL_POOL, "catalog.json"), "utf8"));
  assert.ok(catalog.maps.length > 0);
  for (const m of catalog.maps) {
    assert.ok(fs.existsSync(path.join(REAL_POOL, m.file)), `${m.file} is in the catalog but not in the folder`);
    assert.ok(m.startLocations >= 2 && m.startLocations <= 8, `${m.file}: ${m.startLocations} start locations`);
    assert.match(m.file, /^\(\d\)[A-Za-z0-9._-]+_[0-9a-f]{6}\.scx$/, "file names stay ASCII for Storage keys");
  }
});

// A protected map that StarCraft opens but our reader cannot (bogus CHK section size, like Arcadia II
// 2.02) must not end mission making with a 500: an original map of the same tileset stands in.
test("an unreadable pool map gives way to an original map instead of a 500", { skip: !enabled }, async () => {
  assert.ok(B, "the pool server from the test above is not running");
  const pool = path.join(WS, "work", "base_maps", "official");
  const catalog = JSON.parse(fs.readFileSync(path.join(pool, "catalog.json"), "utf8"));
  for (const f of fs.readdirSync(pool).filter(f => f.endsWith(".scx"))) fs.rmSync(path.join(pool, f));
  const bad = "(4)Protected_Map_ffffff.scx";
  const buf = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  // Our maps keep scenario.chk uncompressed after the 32-byte header: give its last section (STRx) a size
  // that runs past the end, the way protected maps do.
  let p = 32;
  while (p + 8 <= buf.length && buf.toString("latin1", p, p + 4) !== "STRx") p += 8 + buf.readInt32LE(p + 4);
  assert.equal(buf.toString("latin1", p, p + 4), "STRx");
  buf.writeInt32LE(0x7ffffff0, p + 4);
  fs.writeFileSync(path.join(pool, bad), buf);
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...catalog, maps: [{ ...catalog.maps[0], file: bad, tileset: "Jungle" }] }, null, 2));

  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.baseMap, /^\(\d\)Original_Jungle/);
  assert.match(r.json.baseMapReason, /Protected_Map_ffffff/);
  assert.ok(r.json.scxSizeBytes > 1000);
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
});
