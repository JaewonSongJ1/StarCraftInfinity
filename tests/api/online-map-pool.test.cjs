// T022: the online service takes mission maps from the official pool in the private Storage bucket
// "base-maps". Runs its own online server against the fake Supabase (supabase-fake.cjs). Our own original
// maps stand in for the tournament maps, which are never on test machines.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { call, login } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
// Small fixed maps (and their catalog) the pool tests copy under pool names (T125)
const FIXTURES = path.resolve(__dirname, "..", "fixtures", "maps");
const repoPool = () => JSON.parse(fs.readFileSync(path.join(REPO_MAPS, "catalog.json"), "utf8").replace(/^\uFEFF/, "")).maps;
const isRepoMap = (file, tileset) => repoPool().some(m => m.file === file && (!tileset || m.tileset === tileset));
const SCENARIO = "taros_iv";

let fake, proc, B, WS, LOG;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  return env;
}

// A local pool folder like the one import-official-maps makes: one of our maps under a pool name.
function makePool(dir, source, name) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(FIXTURES, source), path.join(dir, name));
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(FIXTURES, "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  const entry = { ...repoCatalog.maps.find(m => m.file === source), file: name };
  fs.writeFileSync(path.join(dir, "catalog.json"), JSON.stringify({ ...repoCatalog, maps: [entry] }, null, 2));
}

// Asynchronous on purpose: the fake Supabase answers from this same process.
async function upload(dir, apply) {
  const args = [SCXTOOL, "upload-map-pool", dir];
  if (apply) args.push("--apply");
  const { stdout } = await promisify(execFile)("dotnet", args, { env: { ...cleanEnv(), SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key } });
  return stdout;
}

test.before(async () => {
  if (!enabled) return;
  fake = await startFakeSupabase();
  WS = path.join(ONLINE_WS, "..", "ws-mappool");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(ONLINE_WS, dir), path.join(WS, dir), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.copyFileSync(path.join(ONLINE_WS, "campaign", "settings.json"), path.join(WS, "campaign", "settings.json"));

  const env = { ...cleanEnv(), SCX_ONLINE_MODE: "true", SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key,
    SCX_MAP_POOL_REFRESH_SECONDS: "0", DOTNET_CLI_TELEMETRY_OPTOUT: "1" };
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-mappool.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("map-pool test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) await fake.close();
});

async function mission() {
  const u = await login(B);   // T106: online only accounts make missions
  const h = u.headers;
  const r = await call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  const dl = await call(B, "GET", r.json.downloadUrl, { headers: h, raw: true });
  assert.equal(dl.status, 200);
  return { ...r.json, user: u };
}

// The saved world state of an account's campaign (fake campaign_states table).
function savedWorld(user) {
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === user.userId && x.scenario_id === SCENARIO);
  assert.ok(row, "no saved campaign state");
  return typeof row.world_state_json === "string" ? JSON.parse(row.world_state_json) : row.world_state_json;
}

const mapGets = name => fake.state.calls.filter(c => c === `GET /storage/v1/object/base-maps/official/${name}`).length;
const log = () => fs.readFileSync(LOG, "latin1");

// The tests below run in order and build on each other's Storage state.
test("without a pool in Storage, missions use our original maps", { skip: !enabled }, async () => {
  const r = await mission();
  assert.ok(isRepoMap(r.baseMap), r.baseMap);
});

test("the upload command only counts files unless --apply is given", { skip: !enabled }, async () => {
  const dir = path.join(WS, "..", "pool-a");
  makePool(dir, "(4)Original_Jungle.scx", "(4)Pool_Jungle_aaaaaa.scx");
  const out = await upload(dir, false);
  assert.match(out, /1/);
  assert.equal(fake.buckets.has("base-maps"), false, "check mode created the bucket");
  await upload(dir, true);
  assert.equal(fake.buckets.get("base-maps").public, false, "the map bucket must be private");
  assert.deepEqual([...fake.buckets.get("base-maps").objects.keys()].sort(),
    ["official/(4)Pool_Jungle_aaaaaa.scx", "official/catalog.json"]);
});

test("with a pool, missions use it and a map is downloaded once, then read from disk", { skip: !enabled }, async () => {
  const first = await mission();
  assert.equal(first.baseMap, "(4)Pool_Jungle_aaaaaa.scx");
  const second = await mission();
  assert.equal(second.baseMap, "(4)Pool_Jungle_aaaaaa.scx");
  assert.equal(mapGets("(4)Pool_Jungle_aaaaaa.scx"), 1, "the map was downloaded more than once");
  assert.ok(fs.existsSync(path.join(WS, "work", "base_maps", "online-cache", "(4)Pool_Jungle_aaaaaa.scx")));
  assert.match(log(), /online-cache/);
});

test("a pool map that cannot be downloaded falls back to an original map", { skip: !enabled }, async () => {
  const dir = path.join(WS, "..", "pool-b");
  makePool(dir, "(4)Original_Desert.scx", "(4)Pool_Desert_bbbbbb.scx");
  await upload(dir, true);
  fake.buckets.get("base-maps").objects.delete("official/(4)Pool_Desert_bbbbbb.scx");
  const r = await mission();
  assert.ok(r.scxSizeBytes > 1000, "the mission was not built");
  // a stand-in of the same tileset from our base maps (base_maps/original)
  assert.ok(isRepoMap(r.baseMap, "Desert"), r.baseMap);
  assert.ok(log().includes("(4)Pool_Desert_bbbbbb.scx") && log().includes(r.baseMap), "the log names both maps");
  // T024: the response, the saved mission and the used-map list name the map really used.
  assert.match(r.baseMapReason, /Pool_Desert_bbbbbb/);
  const world = savedWorld(r.user);
  assert.equal(world.currentMission.baseMap, r.baseMap);
  assert.deepEqual(world.usedMaps, [r.baseMap]);

  // The race change remembers the map it really used too, and drops the one it could not get.
  const sw = await call(B, "POST", "/api/switch-race", { headers: r.user.headers, body: { scenarioId: SCENARIO, race: "Zerg", missionLimit: 10 } });
  assert.equal(sw.status, 200, sw.text);
  assert.ok(isRepoMap(sw.json.baseMap, "Desert"), sw.json.baseMap);
  const after = savedWorld(r.user);
  assert.equal(after.currentMission.baseMap, sw.json.baseMap);
  assert.ok(!after.usedMaps.includes("(4)Pool_Desert_bbbbbb.scx"), JSON.stringify(after.usedMaps));
  assert.equal(after.usedMaps.at(-1), sw.json.baseMap);

  // T025: next missions record the map they really used, and a run of failed downloads does not give
  // the same stand-in map again while other maps of the tileset remain (6 desert maps in base_maps/original).
  const seen = [sw.json.baseMap];
  for (let i = 0; i < 3; i++) {
    const next = await call(B, "POST", "/api/generate-next-mission", { headers: r.user.headers, body: { scenarioId: SCENARIO, missionLimit: 10 } });
    assert.equal(next.status, 200, next.text);
    assert.ok(isRepoMap(next.json.baseMap, "Desert"), "next mission still names the map that was not downloaded: " + next.json.baseMap);
    const w = savedWorld(r.user);
    assert.equal(w.currentMission.baseMap, next.json.baseMap);
    assert.equal(w.usedMaps.at(-1), next.json.baseMap);
    assert.ok(!w.usedMaps.includes("(4)Pool_Desert_bbbbbb.scx"), JSON.stringify(w.usedMaps));
    assert.ok(!seen.slice(-3).includes(next.json.baseMap), `stand-in ${next.json.baseMap} repeats one of ${seen.slice(-3)}`);
    seen.push(next.json.baseMap);
  }
});

// The official list keeps Korean map names; Storage keys take ASCII only, so the object gets '_' for those
// letters while the catalog and the disk keep the list's name (T021).
test("a map with a Korean name goes up under an ASCII key and comes back under its own name", { skip: !enabled }, async () => {
  const dir = path.join(WS, "..", "pool-k");
  const name = "(4)신 추풍령 2.1_a93998f146.scx";
  makePool(dir, "(4)Original_Ice.scx", name);
  await upload(dir, true);
  const keys = [...fake.buckets.get("base-maps").objects.keys()];
  assert.ok(keys.includes("official/(4)_ ___ 2.1_a93998f146.scx"), keys.join(", "));
  assert.ok(keys.every(k => /^[\x20-\x7e]+$/.test(k)), "a key is not ASCII");
  const r = await mission();
  assert.equal(r.baseMap, name);
  assert.ok(fs.existsSync(path.join(WS, "work", "base_maps", "online-cache", name)));
});

test("when the pool is taken out of Storage, missions go back to original maps", { skip: !enabled }, async () => {
  fake.buckets.get("base-maps").objects.clear();
  fs.rmSync(path.join(WS, "work", "base_maps", "online-cache"), { recursive: true, force: true });
  const r = await mission();
  assert.ok(isRepoMap(r.baseMap), r.baseMap);
});

test("catalog names that are not plain .scx files are left out of the pool (T024)", { skip: !enabled }, async () => {
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(FIXTURES, "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  const base = repoCatalog.maps.find(m => m.file === "(4)Original_Twilight.scx");
  const bad = [".", "..", "../escape.scx", "sub/inner.scx", "sub\\inner.scx", "C:evil.scx", "notes.txt", ".scx"];
  const good = "(4)Pool_Twilight_cccccc.scx";
  const objects = fake.buckets.get("base-maps").objects;
  objects.clear();
  fs.rmSync(path.join(WS, "work", "base_maps", "online-cache"), { recursive: true, force: true });
  objects.set("official/" + good, fs.readFileSync(path.join(FIXTURES, "(4)Original_Twilight.scx")));
  objects.set("official/catalog.json", Buffer.from(JSON.stringify({ ...repoCatalog, maps: [...bad, good].map(file => ({ ...base, file })) })));
  const before = fake.state.calls.length;

  for (let i = 0; i < 3; i++) assert.equal((await mission()).baseMap, good);
  const gets = fake.state.calls.slice(before).filter(c => c.startsWith("GET /storage/v1/object/base-maps/"));
  assert.deepEqual([...new Set(gets)].sort(), ["GET /storage/v1/object/base-maps/official/" + good, "GET /storage/v1/object/base-maps/official/catalog.json"]);
  const cached = fs.readdirSync(path.join(WS, "work", "base_maps", "online-cache"));
  assert.ok(!cached.some(f => bad.includes(f) || f === "escape.scx" || f === "inner.scx"), cached.join(", "));
  assert.ok(!fs.existsSync(path.join(WS, "work", "base_maps", "escape.scx")));
});

// T130: a Storage pool uploaded before the user's list (T118, MapTerrainStats.UserLeftOut) may still hold
// the maps the user left out; they are never picked, and a pool of only those gives way to our base maps.
test("maps the user left out are never picked from the Storage pool (T130)", { skip: !enabled }, async () => {
  const repoCatalog = JSON.parse(fs.readFileSync(path.join(FIXTURES, "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  const base = repoCatalog.maps.find(m => m.file === "(4)Original_Jungle.scx");
  const leftOut = "flatlands_9c87e3ff90.scx", good = "(4)Pool_Jungle_ffffff.scx";
  const objects = fake.buckets.get("base-maps").objects;
  const setPool = files => {
    objects.clear();
    fs.rmSync(path.join(WS, "work", "base_maps", "online-cache"), { recursive: true, force: true });
    for (const f of files) objects.set("official/" + f, fs.readFileSync(path.join(FIXTURES, "(4)Original_Jungle.scx")));
    objects.set("official/catalog.json", Buffer.from(JSON.stringify({ ...repoCatalog, maps: files.map(file => ({ ...base, file })) })));
  };
  setPool([leftOut, good]);
  const before = fake.state.calls.length;
  for (let i = 0; i < 3; i++) assert.equal((await mission()).baseMap, good);
  assert.ok(!fake.state.calls.slice(before).some(c => c.includes(leftOut)), "a left-out map was downloaded");

  setPool([leftOut]);
  const r = await mission();
  assert.ok(isRepoMap(r.baseMap), r.baseMap);
});

test("the upload refuses a map bucket that is public (T024)", { skip: !enabled }, async () => {
  const bucket = fake.buckets.get("base-maps");
  bucket.objects.clear();
  bucket.public = true;
  const dir = path.join(WS, "..", "pool-c");
  makePool(dir, "(4)Original_Ice.scx", "(4)Pool_Ice_dddddd.scx");
  await assert.rejects(upload(dir, true), err => err.code === 2 && String(err.stdout).includes("base-maps") /* ScxTool writes UTF-8 (T029 review) */);
  assert.equal(bucket.objects.size, 0, "something was uploaded to a public bucket");
  bucket.public = false;
});

test("the upload stops when the bucket answer has no public field (T025)", { skip: !enabled }, async () => {
  const bucket = fake.buckets.get("base-maps");
  bucket.objects.clear();
  bucket.public = undefined; // the fake then answers { id } with no "public"
  const dir = path.join(WS, "..", "pool-d");
  makePool(dir, "(4)Original_Ice.scx", "(4)Pool_Ice_eeeeee.scx");
  await assert.rejects(upload(dir, true), err => err.code === 2 && String(err.stdout).includes("base-maps"));
  assert.equal(bucket.objects.size, 0, "uploaded although the bucket's visibility was unknown");
  bucket.public = false;
});
