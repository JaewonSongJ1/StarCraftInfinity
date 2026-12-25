// T021: the official map pool. The real tournament maps are never in the repository or on test machines,
// so these tests stand in for them with our own original maps:
//   - "ScxTool import-official-maps" takes exactly the maps of a list in the form of
//     StarCraftInfinity-MapGenerator/data/official_maps_distinct.json, checks each one's SHA-256 and says
//     why it left any out
//   - several lists (official and community) become one pool; a map an earlier list brought is left out
//   - a server whose workspace has work/base_maps/official takes mission maps from it, variety first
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
const REPO_MAPS = path.resolve(__dirname, "..", "fixtures", "maps");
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
  // Start spots come from the map, not from the list (T029): one per corner, each named by where it is.
  assert.equal(jungle.starts.length, 4);
  for (const st of jungle.starts)
    assert.equal(st.quadrant, (st.yPx < jungle.height * 16 ? "N" : "S") + (st.xPx < jungle.width * 16 ? "W" : "E"));
  assert.deepEqual(jungle.starts.map(st => st.quadrant).sort(), ["NE", "NW", "SE", "SW"]);
  assert.ok(jungle.starts.every(st => st.minerals >= 4), JSON.stringify(jungle.starts));
  assert.equal(jungle.sha256, sha256(four));
  assert.equal(jungle.listTitle, "(4)정글 맵");
  assert.ok(jungle.title, "a title, the map's own or else the list's");
  assert.equal(catalog.maps.find(m => m.file.startsWith("(3)")).tier, "extended");
});

// T028: the official and community lists become one pool. A map the first list already brought (same
// SHA-256, or same file name) is left out of the second; the report counts each list.
test("several lists make one pool, and a map an earlier list brought is not taken twice", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "multi-import");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ["resources", "external", "data"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const jungle = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  const desert = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Desert.scx"));
  const ice = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Ice.scx"));
  const twilight = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Twilight.scx"));
  writeZip(path.join(dir, "resources", "official.zip"), [["2010/(4)Jungle.scx", jungle], ["2011/(4)Desert.scx", desert]]);
  writeZip(path.join(dir, "external", "community.zip"), [
    ["(4)Jungle Again_1111111111.scx", jungle],        // same bytes as the official Jungle
    ["(4)Desert_2222222222.scx", ice],                   // file name the official list already uses
    ["(8)Snow § Field [v2]_3333333333.scx", twilight]   // new; characters Storage keys do not take
  ]);
  const entry = (archive, index, entryName, data, file, tier, extra = {}) => ({
    title: file, format: "scx", status: "ok", sha256: sha256(data), tier, file, suggestedMissions: [],
    source: { archive, entryIndex: index, entryName, ...extra }, starts: []
  });
  const official = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: "cp949", maps: [
    entry("resources/official.zip", 0, "2010/(4)Jungle.scx", jungle, "(4)Jungle_aaaaaaaaaa.scx", "primary"),
    entry("resources/official.zip", 1, "2011/(4)Desert.scx", desert, "(4)Desert_2222222222.scx", "extended")
  ] };
  const origin = { origin: "gitlab.com/scmaps.net/starcraft_brood_war_maps_archive" };
  const community = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: null, maps: [
    entry("external/community.zip", 0, "(4)Jungle Again_1111111111.scx", jungle, "(4)Jungle Again_1111111111.scx", "community", { ...origin, originPath: "x/(4)Jungle Again.scx" }),
    entry("external/community.zip", 1, "(4)Desert_2222222222.scx", ice, "(4)Desert_2222222222.scx", "community", { ...origin, originPath: "x/(4)Desert.scx" }),
    entry("external/community.zip", 2, "(8)Snow § Field [v2]_3333333333.scx", twilight, "(8)Snow § Field [v2]_3333333333.scx", "community", { ...origin, originPath: "x/(8)Snow § Field [v2].scx" })
  ] };
  const officialList = path.join(dir, "data", "official_maps_distinct.json");
  const communityList = path.join(dir, "data", "community_maps_distinct.json");
  fs.writeFileSync(officialList, JSON.stringify(official));
  fs.writeFileSync(communityList, JSON.stringify(community));

  const out = path.join(dir, "official");
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, officialList, communityList], { stdio: "pipe" });
  const files = fs.readdirSync(out).filter(f => f.endsWith(".scx")).sort();
  assert.deepEqual(files, ["(4)Desert_2222222222.scx", "(4)Jungle_aaaaaaaaaa.scx", "(8)Snow § Field [v2]_3333333333.scx"]);
  assert.equal(sha256(fs.readFileSync(path.join(out, "(4)Desert_2222222222.scx"))), sha256(desert), "the second list's map replaced the first's");

  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  assert.equal(report.Listed, 5);
  assert.equal(report.Imported, 3);
  assert.deepEqual(report.Lists.map(l => [path.basename(l.List), l.Listed, l.Imported]),
    [["official_maps_distinct.json", 2, 2], ["community_maps_distinct.json", 3, 1]]);
  const why = name => report.Rejected.find(r => r.includes(name)) || "";
  assert.match(why("Jungle Again"), /같은 맵\(SHA-256\)/);
  assert.match(why("external/community.zip/(4)Desert"), /같은 파일 이름/);

  const catalog = JSON.parse(fs.readFileSync(path.join(out, "catalog.json"), "utf8"));
  assert.deepEqual(catalog.maps.map(m => m.file).sort(), files);
  const snow = catalog.maps.find(m => m.file.startsWith("(8)Snow"));
  assert.equal(snow.tier, "community");
  assert.equal(snow.origin, origin.origin);
  assert.equal(snow.originPath, "x/(8)Snow § Field [v2].scx");
  assert.equal(catalog.maps.find(m => m.file.startsWith("(4)Jungle")).origin, undefined);
});

// T030: maps with endless or very rich resources look out of place in a scenario and are left out.
test("import leaves out maps with endless resources (minerals above 3,000 a field, start gas above 10,000)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "rich-import");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ["resources", "data", "maps"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const paint = (base, name, ...steps) => {
    const out = path.join(dir, "maps", name);
    execFileSync("dotnet", [SCXTOOL, "paint-terrain", path.join(REPO_MAPS, base), out, ...steps], { stdio: "pipe" });
    return fs.readFileSync(out);
  };
  const maps = [
    ["(4)Endless.scx", paint("(4)Original_Jungle.scx", "e.scx", "minerals:5000")],
    ["(4)Gas.scx", paint("(4)Original_Desert.scx", "g.scx", "gas:20000")],
    ["(4)Edge.scx", paint("(4)Original_Ice.scx", "x.scx", "minerals:3000", "gas:10000")],
    ["(4)Plain.scx", paint("(4)Original_Twilight.scx", "p.scx")]
  ];
  writeZip(path.join(dir, "resources", "maps.zip"), maps);
  const list = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: null, maps: maps.map(([name, data], i) => ({
    title: name, format: "scx", status: "ok", sha256: sha256(data), tier: "community", file: name.replace(".scx", `_${i}${i}${i}${i}${i}${i}${i}${i}${i}${i}.scx`),
    suggestedMissions: [], source: { archive: "resources/maps.zip", entryIndex: i, entryName: name, origin: "test", originPath: name }
  })) };
  const listPath = path.join(dir, "data", "community_maps_distinct.json");
  fs.writeFileSync(listPath, JSON.stringify(list));
  const out = path.join(dir, "official");
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, listPath], { stdio: "pipe" });
  assert.deepEqual(fs.readdirSync(out).filter(f => f.endsWith(".scx")).sort(), ["(4)Edge_2222222222.scx", "(4)Plain_3333333333.scx"]);
  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  const why = name => report.Rejected.find(r => r.includes(name)) || "";
  assert.match(why("Endless"), /무한·고자원 맵 \(미네랄 덩이당 평균 3,000 초과\)/);
  assert.match(why("Gas"), /무한·고자원 맵 \(시작 위치 가스 평균 10,000 초과\)/);
});

let proc, B, WS, logFile;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

const LEFT_OUT = "flatlands_9c87e3ff90.scx";

async function startServer() {
  WS = path.join(LOCAL_WS, "..", "ws-official");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // The original-map catalog as committed, whatever the copied workspace holds.
  fs.copyFileSync(path.resolve(__dirname, "..", "..", "base_maps", "original", "catalog.json"), path.join(WS, "base_maps", "original", "catalog.json"));
  // A small stand-in pool: three of our own (fixture) maps under new names, with their catalog entries.
  const pool = path.join(WS, "work", "base_maps", "official");
  fs.mkdirSync(pool, { recursive: true });
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(REPO_MAPS, "catalog.json"), "utf8"));
  const picks = ["(4)Original_Jungle.scx", "(4)Original_Desert.scx", "(4)Original_Twilight.scx"];
  const maps = picks.map((f, i) => {
    const name = `(4)Pool_Map_${i}_abcdef.scx`;
    fs.copyFileSync(path.join(REPO_MAPS, f), path.join(pool, name));
    return { ...repoCatalog.maps.find(m => m.file === f), file: name };
  });
  // T130: a map the user left out (T118 list) that an older import kept; it never reaches the pick
  fs.copyFileSync(path.join(REPO_MAPS, picks[0]), path.join(pool, LEFT_OUT));
  maps.push({ ...maps[0], file: LEFT_OUT });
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
  assert.ok(!bm.json.maps.includes(LEFT_OUT), "a map the user left out is in the pool (T130)");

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

// T028: variety first. The pool is picked from at random among every map that fits the player count and
// was not used in the last three missions; tiers no longer rank maps. A map suggested for the mission type
// (or of the city's tileset) is twice as likely. "ScxTool pick-base-maps" picks many times in one process.
function varietyPool(name, tiers, extra = () => ({})) {
  const dir = path.join(LOCAL_WS, "..", name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(REPO_MAPS, "catalog.json"), "utf8"));
  const base = repoCatalog.maps.find(m => m.file === "(4)Original_Jungle.scx");
  const maps = tiers.map((tier, i) => {
    const file = `(4)Variety_${i}_${tier}.scx`;
    fs.copyFileSync(path.join(REPO_MAPS, base.file), path.join(dir, file));
    return { ...base, file, tier, tags: ["open"], suggestedMissions: [], ...extra(i) };
  });
  fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ ...repoCatalog, maps }, null, 2));
  return dir;
}
function pickCounts(dir, times, missionType = "", used = [], tileset = "", missionNumber = 0, missionLimit = 10) {
  const out = execFileSync("dotnet", [SCXTOOL, "pick-base-maps", dir, String(times), missionType, used.join(","), tileset, String(missionNumber), String(missionLimit)], { encoding: "utf8" });
  return JSON.parse(out.trim().split(/\r?\n/).pop());
}

test("picking spreads over every tier instead of keeping to the top one", { skip: !enabled }, () => {
  const dir = varietyPool("variety-tiers", ["primary", "extended", "unranked", "unranked", "community", "community"]);
  const counts = pickCounts(dir, 1200);
  const files = fs.readdirSync(dir).filter(f => f.endsWith(".scx"));
  // 200 each expected; 120 is far below any real draw (about 9 standard deviations).
  for (const f of files) assert.ok((counts[f] || 0) >= 120, `${f} picked ${counts[f] || 0} of 1200: ${JSON.stringify(counts)}`);
  assert.ok(counts["(4)Variety_0_primary.scx"] <= 300, `primary still preferred: ${JSON.stringify(counts)}`);

  // The last three maps used are left out while others remain.
  const used = files.slice(0, 3);
  const later = pickCounts(dir, 300, "", used);
  for (const f of used) assert.equal(later[f] || 0, 0, `${f} was just used: ${JSON.stringify(later)}`);
});

test("a map suggested for the mission type or of the city's tileset is picked about twice as often", { skip: !enabled }, () => {
  const dir = varietyPool("variety-suggested", ["community", "community", "community"],
    i => (i === 0 ? { suggestedMissions: ["annihilation"] } : {}));
  const counts = pickCounts(dir, 1200, "annihilation");
  const [s, a, b] = ["(4)Variety_0_community.scx", "(4)Variety_1_community.scx", "(4)Variety_2_community.scx"].map(f => counts[f] || 0);
  // Expected 600 / 300 / 300.
  assert.ok(s > 1.5 * a && s > 1.5 * b && a > 0 && b > 0, JSON.stringify(counts));

  const ts = varietyPool("variety-tileset", ["community", "community", "community"], i => (i === 1 ? { tileset: "Desert" } : {}));
  const byTileset = pickCounts(ts, 1200, "", [], "Desert");
  const [x, d, y] = ["(4)Variety_0_community.scx", "(4)Variety_1_community.scx", "(4)Variety_2_community.scx"].map(f => byTileset[f] || 0);
  assert.ok(d > 1.5 * x && d > 1.5 * y && x > 0 && y > 0, JSON.stringify(byTileset));
});

// T037: early missions on small maps, big maps later. In a 10-mission campaign missions 1-3 take maps up to 128
// tiles, 4-6 up to 192, 7 on any; with fewer than 10 maps at a step, the next bigger step is allowed too.
const sized = (sizes) => i => ({ width: sizes[i], height: sizes[i] });
const sizeOf = f => Number(/_s(\d+)\.scx$/.exec(f)[1]);
function sizedPool(name, sizes) {
  const dir = varietyPool(name, sizes.map(() => "community"), sized(sizes));
  // Name each file by its size, for the counts below.
  const catalog = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
  catalog.maps = catalog.maps.map((m, i) => {
    const file = m.file.replace(".scx", `_s${sizes[i]}.scx`);
    fs.renameSync(path.join(dir, m.file), path.join(dir, file));
    return { ...m, file };
  });
  fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify(catalog, null, 2));
  return dir;
}
const bySize = counts => Object.entries(counts).reduce((a, [f, n]) => ({ ...a, [sizeOf(f)]: (a[sizeOf(f)] || 0) + n }), {});

test("early missions are played on small maps, big maps come later (T037)", { skip: !enabled }, () => {
  const dir = sizedPool("sized-pool", [...Array(12).fill(96), ...Array(12).fill(128), ...Array(12).fill(192), ...Array(12).fill(256)]);
  for (const m of [1, 2, 3]) {
    const s = bySize(pickCounts(dir, 400, "annihilation", [], "", m, 10));
    assert.deepEqual(Object.keys(s).map(Number).sort((a, b) => a - b), [96, 128], `mission ${m}: ${JSON.stringify(s)}`);
  }
  for (const m of [4, 6]) {
    const s = bySize(pickCounts(dir, 400, "annihilation", [], "", m, 10));
    assert.ok(!s[256] && s[192] > 0 && s[128] > 0, `mission ${m}: ${JSON.stringify(s)}`);
  }
  // T177: the late missions on big maps only; T178: no 256x256
  const late = bySize(pickCounts(dir, 400, "annihilation", [], "", 8, 10));
  assert.ok(!late[256] && late[192] > 0 && !late[128] && !late[96], JSON.stringify(late));
  // A 20-mission campaign: mission 6 is still early.
  assert.ok(!bySize(pickCounts(dir, 300, "", [], "", 6, 20))[192]);
  // An endless campaign (no limit) grows over its first 20 missions and then stays on every size (T035).
  assert.ok(!bySize(pickCounts(dir, 300, "", [], "", 3, "endless"))[192]);
  for (const m of [14, 21, 25, 41]) assert.ok(bySize(pickCounts(dir, 400, "", [], "", m, "endless"))[192] > 0, `endless mission ${m}`);
  // Without a mission number (old callers) every size up to 192 (T178).
  const any = bySize(pickCounts(dir, 400));
  assert.ok(!any[256] && any[192] > 0 && any[96] > 0, JSON.stringify(any));

  // Too few small maps (3): the first mission may take medium maps too, never the biggest.
  const few = sizedPool("sized-few", [...Array(3).fill(128), ...Array(12).fill(192), ...Array(12).fill(256)]);
  const first = bySize(pickCounts(few, 600, "", [], "", 1, 10));
  assert.ok(first[128] > 0 && first[192] > 0 && !first[256], JSON.stringify(first));
});

// T177: from 60% of the campaign on (its last size step) the missions take big maps: short side 128 and long side 192
// or more (a long thin 64x256 is not big), when at least 3 big maps not used in the last three missions are left.
// T178: no map wider than 192x192 (256 only with a short side of 128 or less).
const shaped = (shapes) => i => ({ width: shapes[i][0], height: shapes[i][1] });
function shapedPool(name, shapes) {
  const dir = varietyPool(name, shapes.map(() => "community"), shaped(shapes));
  const catalog = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
  catalog.maps = catalog.maps.map((m, i) => {
    const file = m.file.replace(".scx", `_${shapes[i][0]}x${shapes[i][1]}.scx`);
    fs.renameSync(path.join(dir, m.file), path.join(dir, file));
    return { ...m, file };
  });
  fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify(catalog, null, 2));
  return dir;
}
const byShape = counts => Object.entries(counts).reduce((a, [f, n]) => { const k = /_(\d+x\d+)\.scx$/.exec(f)[1]; return { ...a, [k]: (a[k] || 0) + n }; }, {});

test("late missions are played on big maps: 128x192, 192x192, 256x128, not 128x128 or 64x256 (T177), nor 256x256 (T178)", { skip: !enabled }, () => {
  const shapes = [...Array(10).fill([128, 128]), ...Array(4).fill([64, 256]), [128, 192], [192, 192], [256, 128], [256, 256], [192, 128], [128, 96]];
  const dir = shapedPool("big-late", shapes);
  const late = byShape(pickCounts(dir, 500, "annihilation", [], "", 7, 10));
  assert.deepEqual(Object.keys(late).sort(), ["128x192", "192x128", "192x192", "256x128"], JSON.stringify(late));
  // a five-mission campaign: missions 4 and 5 (60% on); mission 3 is in the middle step (192 at most)
  for (const m of [4, 5]) assert.ok(!byShape(pickCounts(dir, 300, "", [], "", m, 5))["128x128"], `short campaign mission ${m}`);
  assert.ok(byShape(pickCounts(dir, 300, "", [], "", 3, 5))["128x128"] > 0);
  // an endless campaign from its 13th mission on, for good; the 12th as before
  for (const m of [13, 30]) assert.ok(!byShape(pickCounts(dir, 300, "", [], "", m, "endless"))["128x128"], `endless mission ${m}`);
  assert.ok(byShape(pickCounts(dir, 300, "", [], "", 12, "endless"))["128x128"] > 0);
  // the last three maps used stay out while others remain
  const used = ["(4)Variety_14_community_128x192.scx", "(4)Variety_15_community_192x192.scx", "(4)Variety_16_community_256x128.scx"];
  assert.ok(Object.keys(pickCounts(dir, 300, "", used, "", 8, 10)).every(f => !used.includes(f)));

  // T178: 1-2 big maps left once the last three are left out: about half the late missions on them, the rest as
  // before; none left: as before
  const few = shapedPool("big-few", [...Array(10).fill([128, 128]), [192, 192], [192, 192], [192, 192], [192, 128], [256, 256], [256, 192]]);
  assert.ok(!byShape(pickCounts(few, 300, "", [], "", 8, 10))["128x128"], "4 big maps, none used lately");
  const fewUsed = ["(4)Variety_10_community_192x192.scx", "(4)Variety_11_community_192x192.scx", "(4)Variety_12_community_192x192.scx"];
  const half = byShape(pickCounts(few, 1000, "", fewUsed, "", 8, 10));
  // the one big map left: about 500 + 500/11 of 1000
  assert.ok(half["192x128"] > 400 && half["192x128"] < 680 && half["128x128"] > 320, JSON.stringify(half));
  assert.ok(!half["256x256"] && !half["256x192"], "too wide");
  const three = shapedPool("big-three", [...Array(10).fill([128, 128]), [192, 192], [192, 192], [192, 192]]);
  const none = byShape(pickCounts(three, 300, "", fewUsed, "", 8, 10));
  assert.ok(none["128x128"] > 250, JSON.stringify(none));
});

test("no new mission is played on a map wider than 192x192: 256x256 and 256x192 never, 256x128 yes; only when nothing else is left (T178)", { skip: !enabled }, () => {
  const dir = shapedPool("too-wide", [[128, 128], [192, 192], [256, 128], [128, 256], [256, 256], [256, 192], [192, 256]]);
  for (const [m, lim] of [[0, 10], [1, 10], [5, 10], [8, 10], [30, "endless"]]) {
    const s = byShape(pickCounts(dir, 300, "", [], "", m, lim));
    assert.ok(!s["256x256"] && !s["256x192"] && !s["192x256"], `mission ${m}: ${JSON.stringify(s)}`);
  }
  assert.ok(byShape(pickCounts(dir, 300, "", [], "", 8, 10))["256x128"] > 0);
  // only too wide maps: still a map
  const only = shapedPool("only-wide", [[256, 256], [256, 192]]);
  assert.equal(Object.values(pickCounts(only, 50, "", [], "", 8, 10)).reduce((a, b) => a + b, 0), 50);
});

// T037: a map packed with minerals (normal fields, far too many of them) is left out of missions and imports.
test("a map packed with minerals is never picked (T037)", { skip: !enabled }, () => {
  const dir = varietyPool("dense-pick", Array(6).fill("community"), i => ({
    starts: [0, 1, 2, 3].map(slot => ({ slot, xPx: 100 + slot, yPx: 100, quadrant: "NW", minerals: i === 0 ? 70 : i === 1 ? 9 : 9, gas: 1 })),
    mineralFields: i === 1 ? 800 : 76
  }));
  const counts = pickCounts(dir, 600);
  assert.equal(counts["(4)Variety_0_community.scx"] || 0, 0, `70 fields around each start: ${JSON.stringify(counts)}`);
  assert.equal(counts["(4)Variety_1_community.scx"] || 0, 0, `800 fields on a 128 map: ${JSON.stringify(counts)}`);
  for (const i of [2, 3, 4, 5]) assert.ok((counts[`(4)Variety_${i}_community.scx`] || 0) > 0, JSON.stringify(counts));
});

test("import leaves out maps packed with minerals (T037)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "dense-import");
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ["resources", "data", "maps"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const paint = (base, name, ...steps) => {
    const out = path.join(dir, "maps", name);
    execFileSync("dotnet", [SCXTOOL, "paint-terrain", path.join(REPO_MAPS, base), out, ...steps], { stdio: "pipe" });
    return fs.readFileSync(out);
  };
  const maps = [
    ["(4)Packed.scx", paint("(4)Original_Jungle.scx", "d.scx", "dense:40")],
    ["(4)Plain.scx", paint("(4)Original_Twilight.scx", "p.scx")]
  ];
  writeZip(path.join(dir, "resources", "maps.zip"), maps);
  const list = { version: 1, archiveRoot: "..", entryIndexBase: 0, zipLegacyEncoding: null, maps: maps.map(([name, data], i) => ({
    title: name, format: "scx", status: "ok", sha256: sha256(data), tier: "community", file: name.replace(".scx", `_${String(i).repeat(10)}.scx`),
    suggestedMissions: [], source: { archive: "resources/maps.zip", entryIndex: i, entryName: name, origin: "test", originPath: name }
  })) };
  const listPath = path.join(dir, "data", "community_maps_distinct.json");
  fs.writeFileSync(listPath, JSON.stringify(list));
  const out = path.join(dir, "official");
  execFileSync("dotnet", [SCXTOOL, "import-official-maps", out, listPath], { stdio: "pipe" });
  assert.deepEqual(fs.readdirSync(out).filter(f => f.endsWith(".scx")), ["(4)Plain_1111111111.scx"]);
  const report = JSON.parse(fs.readFileSync(path.join(out, "import_report.json"), "utf8"));
  assert.match(report.Rejected.find(r => r.includes("Packed")) || "", /자원 과밀 맵 \(시작 위치 근처 미네랄 덩이 평균/);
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
    assert.match(m.file, /_[0-9a-f]{10}\.scx$/, "file names come from the map lists");
    assert.ok(["primary", "extended", "unranked", "community"].includes(m.tier), `${m.file}: tier ${m.tier}`);
    if (m.tier === "community") assert.ok(m.origin && m.originPath, `${m.file}: community map without its origin`);
    assert.equal(sha256(fs.readFileSync(path.join(REAL_POOL, m.file))), m.sha256, `${m.file}: not the listed file`);
    // Start spots and their count are read from the map (T029); observer start locations on empty ground
    // are not player starts (T026).
    assert.equal(m.starts.length, m.startLocations, `${m.file}: start spots`);
    // With the tileset files at import every map has its placement grid (T029).
    assert.match(m.placement || "", /^v1:\d+x\d+:/, `${m.file}: no placement grid`);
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
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...catalog, maps: [{ ...catalog.maps[0], file: bad, tileset: "Jungle", tier: "community" }] }, null, 2));

  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  // a Jungle map of our base maps (base_maps/original) stands in (T125: those are now picked pool maps)
  const repoCatalog = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "..", "base_maps", "original", "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  assert.ok(repoCatalog.maps.some(m => m.file === r.json.baseMap && m.tileset === "Jungle"), r.json.baseMap);
  assert.match(r.json.baseMapReason, /Protected_Map_ffffff/);
  assert.ok(r.json.scxSizeBytes > 1000);

  // T026: the server remembers the map it could not read and from now on picks only the readable one,
  // though both are in the catalog.
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...catalog, maps: [{ ...catalog.maps[0], file: bad, tileset: "Jungle", tier: "community" }, { ...good, tier: "community" }] }, null, 2));
  for (let i = 0; i < 4; i++) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
    const again = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
    assert.equal(again.status, 200, again.text);
    assert.equal(again.json.baseMap, good.file, again.json.baseMapReason);
  }
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
});

// T037 on the real pool: the user's example map is never picked, big maps still are, and the first
// mission of a 10-mission campaign never gets a map bigger than 128.
test("on the real pool, maps packed with minerals are left out and the first missions get small maps", { skip: !hasRealPool && "no imported official pool on this machine" }, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(REAL_POOL, "catalog.json"), "utf8"));
  const size = Object.fromEntries(catalog.maps.map(m => [m.file, Math.max(m.width, m.height)]));
  // A pool imported since T037 leaves the example map out at import (T098 re-import); an older one keeps it
  // in the catalog, and picking must skip it.
  const sweet = catalog.maps.find(m => m.file.startsWith("shared my version(sweet)"));
  if (!sweet) {
    const report = JSON.parse(fs.readFileSync(path.join(REAL_POOL, "import_report.json"), "utf8"));
    assert.ok(report.Rejected.some(r => r.includes("shared my version(sweet)") && r.includes("자원 과밀 맵")),
      "the example map is neither in the pool nor left out as packed with minerals");
  }
  const first = pickCounts(REAL_POOL, 1500, "annihilation", [], "", 1, 10);
  for (const [f, n] of Object.entries(first)) assert.ok(size[f] <= 128, `${f} (${size[f]}) picked ${n} times for mission 1`);
  const any = pickCounts(REAL_POOL, 3000, "resource_quota");
  if (sweet) assert.equal(any[sweet.file] || 0, 0, "the example map packed with minerals was picked");
  assert.ok(Object.keys(any).some(f => size[f] > 192), "big maps are never picked at all");
});
