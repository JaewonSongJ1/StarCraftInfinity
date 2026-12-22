// T021: the official map pool. The real tournament maps are never in the repository or on test machines,
// so these tests stand in for them with our own original maps:
//   - "ScxTool import-official-maps" takes exactly the maps of a list in the form of
//     StarCraftInfinity-MapGenerator/data/official_maps_distinct.json, checks each one's SHA-256 and says
//     why it left any out
//   - a server whose workspace has work/base_maps/official takes mission maps from it, higher tiers first
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const USER = { "X-User-Id": "officialpool" };
const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");

// A zip with stored (uncompressed) entries: enough for System.IO.Compression to read. A name given as a
// Buffer is written as is without the UTF-8 flag, the way Korean zip tools store CP949 names.
function writeZip(file, entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const legacy = Buffer.isBuffer(name);
    const nameBuf = legacy ? name : Buffer.from(name, "utf8");
    const flags = legacy ? 0 : 0x0800;
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(flags, 8);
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

test("import takes exactly the listed maps, checks their SHA-256 and says why it left any out", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "official-import");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "resources"), { recursive: true });
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  const four = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  const three = fs.readFileSync(path.join(REPO_MAPS, "(3)Original_Desert_Triangle128.scx"));
  const broken = Buffer.from("not a map");
  // "2010/(4)정글 맵.scx" in CP949, as the real zips store it.
  const koreanName = Buffer.concat([Buffer.from("2010/(4)"), Buffer.from([0xC1, 0xA4, 0xB1, 0xDB, 0x20, 0xB8, 0xCA]), Buffer.from(".scx")]);
  const zipEntries = [
    [koreanName, four],                        // 0
    ["2011/(3)Desert Run.scx", three],          // 1
    ["2012/(4)Broken.scx", broken],             // 2
    ["2013/(4)Old Classic.scm", four],          // 3
    ["2014/(4)Tampered.scx", four],             // 4: the list has another SHA-256
    ["2015/(4)Not Listed.scx", four]            // 5: not in the list, never imported
  ];
  writeZip(path.join(dir, "resources", "maps.zip"), zipEntries);

  const item = (index, entryName, data, file, tier, extra = {}) => ({
    title: file.replace(/_[0-9a-f]{10}\.sc[xm]$/, ""), format: file.endsWith(".scm") ? "scm" : "scx", status: "ok",
    sha256: sha256(data), source: { archive: "resources/maps.zip", entryIndex: index, entryName },
    tileset: "Jungle", startLocations: 4, tier, file, suggestedMissions: [],
    starts: [{ slot: 1, xPx: 100, yPx: 100, quadrant: "NW", minerals: 9000, gas: 5000, patches: 8, naturalTiles: 30 }],
    fourCorners: true, allGroundConnected: true, equalMainResources: true, ...extra
  });
  const list = {
    version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: "cp949",
    maps: [
      item(0, "2010/(4)정글 맵.scx", four, "(4)정글 맵_aaaaaaaaaa.scx", "primary", { suggestedMissions: ["annihilation", "resource_quota"] }),
      item(9, "2011/(3)Desert Run.scx", three, "(3)Desert Run_bbbbbbbbbb.scx", "extended"), // wrong index: found by name
      item(2, "2012/(4)Broken.scx", broken, "(4)Broken_cccccccccc.scx", "unranked"),
      item(3, "2013/(4)Old Classic.scm", four, "(4)Old Classic_dddddddddd.scm", "unranked"),
      { ...item(4, "2014/(4)Tampered.scx", four, "(4)Tampered_eeeeeeeeee.scx", "primary"), sha256: "0".repeat(64) },
      item(6, "2016/(4)Missing.scx", four, "(4)Missing_ffffffffff.scx", "extended")
    ]
  };
  const listPath = path.join(dir, "data", "official_maps_distinct.json");
  fs.writeFileSync(listPath, JSON.stringify(list, null, 2));
  const zipBefore = sha256(fs.readFileSync(path.join(dir, "resources", "maps.zip")));

  const out = path.join(dir, "official");
  fs.mkdirSync(out, { recursive: true });
  // A map of the last import (in its catalog) goes away; a file the last import did not make stays (T026).
  fs.writeFileSync(path.join(out, "(4)Old_Pool_Map_abcdef.scx"), four);
  fs.writeFileSync(path.join(out, "catalog.json"), JSON.stringify({ version: 1, maps: [{ file: "(4)Old_Pool_Map_abcdef.scx" }] }));
  fs.writeFileSync(path.join(out, "(4)Someone Elses Map.scx"), four);
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, listPath], { stdio: "pipe" });

  const files = ["(3)Desert Run_bbbbbbbbbb.scx", "(4)정글 맵_aaaaaaaaaa.scx"];
  assert.deepEqual(fs.readdirSync(out).filter(f => /\.sc[xm]$/i.test(f)).sort(), [...files, "(4)Someone Elses Map.scx"].sort());
  assert.equal(sha256(fs.readFileSync(path.join(out, "(4)정글 맵_aaaaaaaaaa.scx"))), sha256(four));
  assert.equal(sha256(fs.readFileSync(path.join(dir, "resources", "maps.zip"))), zipBefore, "the zip was changed");

  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  assert.equal(report.Listed, 6);
  assert.equal(report.Imported, 2);
  assert.deepEqual(report.ImportedByTier, { primary: 1, extended: 1 });
  const why = name => report.Rejected.find(r => r.includes(name)) || "";
  assert.match(why("Broken"), /열 수 없음/);
  assert.match(why("Old Classic"), /\.scm/);
  assert.match(why("Tampered"), /SHA-256/);
  assert.match(why("Missing"), /찾지 못함/);
  assert.equal(report.Rejected.length, 4);
  assert.ok(!JSON.stringify(report).includes("Not Listed"));
  assert.equal(report.SourceOf["(4)정글 맵_aaaaaaaaaa.scx"], "resources/maps.zip/2010/(4)정글 맵.scx");

  const catalog = JSON.parse(fs.readFileSync(path.join(out, "catalog.json"), "utf8"));
  assert.deepEqual(catalog.maps.map(m => m.file).sort(), files);
  const jungle = catalog.maps.find(m => m.file === "(4)정글 맵_aaaaaaaaaa.scx");
  assert.equal(jungle.tier, "primary");
  assert.deepEqual(jungle.suggestedMissions, ["annihilation", "resource_quota"]);
  assert.equal(jungle.startLocations, 4);
  assert.equal(jungle.starts[0].quadrant, "NW");
  assert.equal(jungle.sha256, sha256(four));
  assert.equal(jungle.listTitle, "(4)정글 맵");
  assert.ok(jungle.title, "a title, the map's own or else the list's");
  assert.equal(catalog.maps.find(m => m.file.startsWith("(3)")).tier, "extended");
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
  // The original-map catalog as committed, whatever the copied workspace holds.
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

// The list ranks maps primary > extended > unranked. A mission takes the highest tier that has a map not
// used in the last three missions; inside a tier the usual score and rotation decide.
test("missions take higher-tier maps first and move down a tier when those were just used", { skip: !enabled }, async () => {
  assert.ok(B, "the pool server from the test above is not running");
  const pool = path.join(WS, "work", "base_maps", "official");
  const catalogPath = path.join(pool, "catalog.json");
  const original = fs.readFileSync(catalogPath, "utf8");
  const catalog = JSON.parse(original);
  const tierOf = { "(4)Pool_Map_0_abcdef.scx": "unranked", "(4)Pool_Map_1_abcdef.scx": "primary", "(4)Pool_Map_2_abcdef.scx": "extended" };
  // The unranked map gets everything else going for it: the tier must still win.
  for (const m of catalog.maps) {
    m.tier = tierOf[m.file];
    m.tags = m.tier === "unranked" ? ["open", "rich", "choke", "fortress"] : ["small", "scarce"];
    m.suggestedMissions = m.tier === "unranked" ? ["annihilation", "resource_quota", "survival", "timed_raid"] : [];
  }
  fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
  try {
    for (let i = 0; i < 3; i++) {
      await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
      const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.baseMap, "(4)Pool_Map_1_abcdef.scx", r.json.baseMapReason);
      assert.match(r.json.baseMapReason, /primary/);
    }
    // Next missions: primary was just used, so extended; then both, so unranked.
    const played = ["(4)Pool_Map_1_abcdef.scx"];
    for (const want of ["(4)Pool_Map_2_abcdef.scx", "(4)Pool_Map_0_abcdef.scx"]) {
      const qs = new URLSearchParams({ scenarioId: "taros_iv", debugWin: "true", missionLimit: "10" });
      const win = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: "taros_iv", outcome: "victory", mode: "analyze", missionLimit: 10 } });
      assert.equal(win.status, 200, win.text);
      const st = await call(B, "GET", "/api/scenario-state?scenarioId=taros_iv", { headers: USER });
      const target = st.json.worldState.selectedNodeId;
      const nq = new URLSearchParams({ scenarioId: "taros_iv", nodeId: target, missionLimit: "10", enableVoice: "false" });
      const next = await call(B, "POST", `/api/generate-next-mission?${nq}`, { headers: USER, body: { scenarioId: "taros_iv", nodeId: target, missionLimit: 10, enableVoice: false } });
      assert.equal(next.status, 200, next.text);
      assert.equal(next.json.baseMap, want, `after ${played.join(", ")}: ${next.json.baseMapReason}`);
      played.push(next.json.baseMap);
    }
  } finally {
    fs.writeFileSync(catalogPath, original);
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  }
});

// The list suggests mission types for a map; a map suggested for the mission's type gets 10 points (T026).
test("a map suggested for the mission type wins over an otherwise equal map", { skip: !enabled }, async () => {
  assert.ok(B, "the pool server from the test above is not running");
  const catalogPath = path.join(WS, "work", "base_maps", "official", "catalog.json");
  const original = fs.readFileSync(catalogPath, "utf8");
  const catalog = JSON.parse(original);
  const allTypes = ["annihilation", "resource_quota", "survival", "timed_raid", "commando", "assassination", "three_way_choice", "ally_rescue_defense"];
  for (const suggested of [0, 2]) {
    const file = catalog.maps[suggested].file;
    for (const m of catalog.maps) {
      m.tier = "extended"; m.tileset = "Jungle"; m.tags = ["open"];
      m.suggestedMissions = m.file === file ? allTypes : [];
    }
    fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2));
    try {
      await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
      const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.baseMap, file, `map ${suggested}: ${r.json.baseMapReason}`);
      assert.match(r.json.baseMapReason, /이 미션 종류에 추천된 맵/);
    } finally {
      fs.writeFileSync(catalogPath, original);
    }
  }
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
});

// Only on a machine that has imported the real pool (never on CI): every catalogued map is there, is the
// file the list names (same SHA-256) and has a tier and the start locations the catalog says.
const REAL_POOL = path.resolve(__dirname, "..", "..", "work", "base_maps", "official");
const hasRealPool = fs.existsSync(path.join(REAL_POOL, "catalog.json"));
test("the imported official pool matches its catalog", { skip: !hasRealPool && "no imported official pool on this machine" }, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(REAL_POOL, "catalog.json"), "utf8"));
  assert.ok(catalog.maps.length > 0);
  for (const m of catalog.maps) {
    assert.ok(fs.existsSync(path.join(REAL_POOL, m.file)), `${m.file} is in the catalog but not in the folder`);
    assert.ok(m.startLocations >= 2 && m.startLocations <= 8, `${m.file}: ${m.startLocations} start locations`);
    assert.match(m.file, /^\(\d\).+_[0-9a-f]{10}\.scx$/, "file names come from the official map list");
    assert.ok(["primary", "extended", "unranked"].includes(m.tier), `${m.file}: tier ${m.tier}`);
    assert.equal(sha256(fs.readFileSync(path.join(REAL_POOL, m.file))), m.sha256, `${m.file}: not the listed file`);
    // Observer start locations on empty ground (no minerals) are not counted as player starts (T026).
    assert.equal(m.starts.filter(s => s.minerals > 0).length, m.startLocations, `${m.file}: listed starts with minerals`);
  }
});

// A protected map that StarCraft opens but our reader cannot (bogus CHK section size, like Arcadia II
// 2.02) must not end mission making with a 500: an original map of the same tileset stands in.
test("an unreadable pool map gives way to an original map instead of a 500, and is not picked again", { skip: !enabled }, async () => {
  assert.ok(B, "the pool server from the test above is not running");
  const pool = path.join(WS, "work", "base_maps", "official");
  const catalog = JSON.parse(fs.readFileSync(path.join(pool, "catalog.json"), "utf8"));
  for (const f of fs.readdirSync(pool).filter(f => f.endsWith(".scx") && f !== catalog.maps[1].file)) fs.rmSync(path.join(pool, f));
  const good = catalog.maps[1];
  const bad = "(4)Protected_Map_ffffff.scx";
  const buf = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  // Our maps keep scenario.chk uncompressed after the 32-byte header: give its last section (STRx) a size
  // that runs past the end, the way protected maps do.
  let p = 32;
  while (p + 8 <= buf.length && buf.toString("latin1", p, p + 4) !== "STRx") p += 8 + buf.readInt32LE(p + 4);
  assert.equal(buf.toString("latin1", p, p + 4), "STRx");
  buf.writeInt32LE(0x7ffffff0, p + 4);
  fs.writeFileSync(path.join(pool, bad), buf);
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...catalog, maps: [{ ...catalog.maps[0], file: bad, tileset: "Jungle", tier: "primary" }, { ...good, tier: "unranked" }] }, null, 2));

  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.baseMap, /^\(\d\)Original_Jungle/);
  assert.match(r.json.baseMapReason, /Protected_Map_ffffff/);
  assert.ok(r.json.scxSizeBytes > 1000);

  // T026: the server remembers the map it could not read and picks the readable one from now on, though
  // the unreadable one is in a higher tier.
  for (let i = 0; i < 2; i++) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
    const again = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
    assert.equal(again.status, 200, again.text);
    assert.equal(again.json.baseMap, good.file, again.json.baseMapReason);
  }
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
});
