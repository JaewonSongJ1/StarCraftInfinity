// T048 (P013): each continent of a campaign uses its own map file, scenarios/{id}/continents/NN.json.
// T133: the owners are drawn per campaign and continent (startLayout); each faction keeps the written count ±1.
//   - continent 0 is the scenario.json map, the same as before
//   - clearing a continent (20 victories in an endless campaign) moves the cities, routes and regions to the next
//     continent's file; the hero and the diplomacy go on, and the first battle is an enemy city on the border
//   - GET /api/scenarios/{id}/continents/{index}: the file, 404 for none, 400 for anything but an id and a number
//   - a missing or broken file keeps the scenario.json map and the campaign goes on; a campaign saved that way
//     (continent 1 with the first continent's cities) still works and takes the file map at its next continent
//   - the content check of the 58 files (tools/map_vectorizer/valkarion_continents.cjs --check) passes
// The server runs in its own workspace, as files are changed during the test.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO = path.resolve(__dirname, "..", "..");
const SC = "valkarion_sector";
const SECTOR = 20;   // victories per continent in an endless campaign (StrategicMapEngine.InfiniteSectorSize)

let WS, B, proc;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const contFile = i => path.join(WS, "scenarios", SC, "continents", `${String(i).padStart(2, "0")}.json`);

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-continents");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "none" }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-continents.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("continents test server did not start");
});

test.after(() => { if (proc && proc.exitCode === null) proc.kill(); });

const as = user => ({ "X-User-Id": user });

async function state(user) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: as(user) });
  assert.equal(st.status, 200, st.text);
  return st.json.worldState;
}

async function start(user) {
  await call(B, "POST", "/api/reset-campaign", { headers: as(user), body: { scenarioId: SC } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: as(user), body: { scenarioId: SC, race: "Terran", missionLimit: "infinite", enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function win(user) {
  const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: "infinite" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: as(user), body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: "infinite" } });
  assert.equal(w.status, 200, w.text);
  return w.json;
}

async function next(user) {
  const world = await state(user);
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: as(user), body: { scenarioId: SC, nodeId: world.selectedNodeId, missionLimit: "infinite", enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// Wins until the campaign moves to the next continent; returns the world just before the last victory and after it.
async function clearContinent(user) {
  let before;
  for (let i = 0; i < SECTOR; i++) {
    before = await state(user);
    const w = await win(user);
    if (w.sectorCleared) return { before, after: await state(user), result: w };
    await next(user);
  }
  assert.fail(`${user}: no continent cleared after ${SECTOR} victories`);
}

const ids = list => list.map(n => n.id).sort();
// T133: the drawn layout keeps each faction near the written count (±1), and the player holds a city.
function assertDrawnOwners(world, map, label) {
  const count = (list, f) => list.filter(n => n.owner === f).length;
  for (const f of new Set([...map.nodes, ...world.nodes].map(n => n.owner))) {
    const want = count(map.nodes, f), got = count(world.nodes, f);
    assert.ok(Math.abs(got - want) <= 1 || (f === world.playerFactionId && want === 0 && got === 1), `${label}: ${f} ${got} cities, written ${want}`);
  }
  assert.ok(count(world.nodes, world.playerFactionId) >= 1, `${label}: the player holds no city`);
}

function assertOnMap(world, map, label) {
  assert.deepEqual(ids(world.nodes), ids(map.nodes), `${label}: the cities are not the map's`);
  assertDrawnOwners(world, map, label);
  assert.deepEqual(Object.keys(world.territoryMap).sort(), Object.keys(map.territoryMap).sort(), `${label}: the regions are not the map's`);
  // The first battle: an enemy city next to one of the player's (continents 1~57 name no flashpoint).
  const fp = world.nodes.filter(n => n.flashpoint);
  assert.equal(fp.length, 1, `${label}: ${fp.length} flashpoints`);
  assert.equal(world.selectedNodeId, fp[0].id);
  assert.notEqual(fp[0].owner, world.playerFactionId, `${label}: the first battle is a city of the player`);
  const mine = new Set(world.nodes.filter(n => n.owner === world.playerFactionId).map(n => n.id));
  assert.ok(map.routes.some(([a, b]) => (a === fp[0].id && mine.has(b)) || (b === fp[0].id && mine.has(a))), `${label}: ${fp[0].id} is not on the player's border`);
}

test("a campaign starts on the scenario.json map, then each continent uses its own file (T048)", { skip: !enabled }, async () => {
  const sc = readJson(path.join(WS, "scenarios", SC, "scenario.json"));
  await start("contA");
  const w0 = await state("contA");
  assert.equal(w0.currentContinentIndex, 0);
  // Continent 0: the same cities, owners and regions as scenario.json (and file 00 is that map).
  assert.deepEqual(ids(w0.nodes), ids(sc.nodes));
  assertDrawnOwners(w0, sc, "continent 0");
  assert.deepEqual(Object.keys(w0.territoryMap).sort(), Object.keys(sc.territoryMap).sort());
  assert.deepEqual(readJson(contFile(0)).nodes, sc.nodes);

  const { before, after, result } = await clearContinent("contA");
  const map1 = readJson(contFile(1));
  assert.equal(after.currentContinentIndex, 1);
  assert.equal(after.currentContinentName, map1.continentName);
  assertOnMap(after, map1, "continent 1");
  // The hero and the diplomacy go on.
  assert.ok(after.activeHero.level >= before.activeHero.level && after.activeHero.level > 1, JSON.stringify(after.activeHero));
  assert.equal(after.activeHero.name, before.activeHero.name);
  assert.equal(after.diplomacy.length, before.diplomacy.length);
  assert.ok(after.diplomacy.length > 0);
  assert.match(result.message, new RegExp(map1.continentName));

  // The next mission is on the new continent's city, named from the file.
  const m = await next("contA");
  const w = await state("contA");
  assert.match(w.currentMission.nodeId, /^c01_/);
  const city = map1.nodes.find(n => n.id === w.currentMission.nodeId);
  assert.ok(city, w.currentMission.nodeId);
  assert.equal(w.currentMission.nodeName, city.name);
  assert.ok(m.downloadUrl, JSON.stringify(m).slice(0, 300));
});

test("GET /api/scenarios/{id}/continents/{index} serves the file, 404 for none, 400 for path tricks (T048)", { skip: !enabled }, async () => {
  const ok = await call(B, "GET", `/api/scenarios/${SC}/continents/1`);
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.json, readJson(contFile(1)));
  assert.equal(ok.json.geojson.type, "FeatureCollection");
  assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/0`)).json.index, 0);
  assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/58`)).status, 404);
  assert.equal((await call(B, "GET", "/api/scenarios/taros_iv/continents/0")).status, 404);   // no continent files
  assert.equal((await call(B, "GET", "/api/scenarios/no_such/continents/1")).status, 404);
  for (const bad of [`/api/scenarios/${SC}/continents/abc`, `/api/scenarios/${SC}/continents/-1`, `/api/scenarios/${SC}/continents/1.json`,
    `/api/scenarios/${SC}/continents/..%2F..%2Fscenario`, "/api/scenarios/..%2Fcampaign/continents/1", `/api/scenarios/${SC}/continents/`])
    assert.ok([400, 404].includes((await call(B, "GET", bad)).status), bad);
  assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/abc`)).status, 400);

  // A file that reads as JSON but is no usable map (a route to no city, a city without an owner, no cities) is not
  // used by the server either, so the screen gets none (404) and draws the scenario.json map like the server.
  const good5 = fs.readFileSync(contFile(5));
  const map5 = readJson(contFile(5));
  try {
    for (const [why, broken] of [
      ["route to no city", { ...map5, routes: [...map5.routes, [map5.nodes[0].id, "nowhere"]] }],
      ["city without an owner", { ...map5, nodes: map5.nodes.map((n, i) => i === 0 ? { ...n, owner: "" } : n) }],
      ["no cities", { ...map5, nodes: [] }],
    ]) {
      fs.writeFileSync(contFile(5), JSON.stringify(broken));
      assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/5`)).status, 404, why);
    }
  } finally {
    fs.writeFileSync(contFile(5), good5);
  }
  assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/5`)).status, 200);
});

test("a missing or broken continent file keeps the scenario.json map, and that save takes the file map at its next continent (T048)", { skip: !enabled }, async () => {
  const sc = readJson(path.join(WS, "scenarios", SC, "scenario.json"));
  const good1 = fs.readFileSync(contFile(1));
  fs.writeFileSync(contFile(1), '{"index": 1, "nodes": [');   // as a cut file
  try {
    await start("contB");
    const { after } = await clearContinent("contB");
    assert.equal(after.currentContinentIndex, 1);
    assert.deepEqual(ids(after.nodes), ids(sc.nodes), "a broken file did not keep the scenario.json map");
    assert.ok(after.selectedNodeId);
    await next("contB");   // the campaign goes on
    assert.equal((await call(B, "GET", `/api/scenarios/${SC}/continents/1`)).status, 404);
  } finally {
    fs.writeFileSync(contFile(1), good1);
  }
  // contB is now what a campaign saved before T048 looks like: continent 1 with the first continent's cities.
  // With the file back, it keeps those cities and goes on ...
  const w = await state("contB");
  assert.deepEqual(ids(w.nodes), ids(sc.nodes));
  await next("contB");
  const onFirstMap = (await state("contB")).currentMission.nodeId;
  assert.ok(sc.nodes.some(n => n.id === onFirstMap), onFirstMap);
  // ... and its next continent uses that continent's file.
  const { after } = await clearContinent("contB");
  assert.equal(after.currentContinentIndex, 2);
  assertOnMap(after, readJson(contFile(2)), "continent 2");
});

test("the 58 continent files pass the content check (T047)", { skip: !enabled }, () => {
  const r = spawnSync(process.execPath, [path.join(REPO, "tools", "map_vectorizer", "valkarion_continents.cjs"), "--check"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /58 continents.*0 failing/);
});

// The online server (Cloud Run) serves the files too, without signing in, like the scenario list.
test("the online server serves the continent files (T048)", { skip: !process.env.SCI_ONLINE_BASE }, async () => {
  const { baseUrl } = require("../helpers/api.cjs");
  const ON = baseUrl("SCI_ONLINE_BASE");
  const r = await call(ON, "GET", `/api/scenarios/${SC}/continents/1`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.index, 1);
  assert.equal((await call(ON, "GET", `/api/scenarios/${SC}/continents/99`)).status, 404);
});

// T052 item 7 (from the T048 review): the continent move and the ending of another account are saved to that
// account, so the default user's save files (campaign/scenarios/{id}/, the single-user local mode) stay as they are.
test("another account's continent move and ending leave the default user's save files as they are (T052)", { skip: !enabled }, async () => {
  // The default user: no X-User-Id.
  await call(B, "POST", "/api/reset-campaign", { body: { scenarioId: SC } });
  const r = await call(B, "POST", "/api/start-campaign", { body: { scenarioId: SC, race: "Terran", missionLimit: "infinite", enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const dir = path.join(WS, "campaign", "scenarios", SC);
  const snapshot = () => Object.fromEntries(fs.readdirSync(dir).filter(f => f.endsWith(".json")).sort().map(f => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
  const before = snapshot();
  assert.ok(before["world_state.json"], `no default save in ${dir}: ${Object.keys(before)}`);

  // Another account moves to the next continent ...
  await start("contOther");
  const { after } = await clearContinent("contOther");
  assert.equal(after.currentContinentIndex, 1);

  // ... and another sees the ending of a three-mission campaign.
  const user = "contEnding";
  await call(B, "POST", "/api/reset-campaign", { headers: as(user), body: { scenarioId: SC } });
  const s = await call(B, "POST", "/api/start-campaign", { headers: as(user), body: { scenarioId: SC, race: "Terran", missionLimit: 3, enableVoice: false } });
  assert.equal(s.status, 200, s.text);
  let ended = false;
  for (let i = 0; i < 6 && !ended; i++) {
    const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: "3" });
    const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: as(user), body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: 3 } });
    assert.equal(w.status, 200, w.text);
    const st = await state(user);
    if (st.endingReached) { ended = true; break; }
    const n = await call(B, "POST", "/api/generate-next-mission", { headers: as(user), body: { scenarioId: SC, nodeId: st.selectedNodeId, missionLimit: 3, enableVoice: false } });
    assert.equal(n.status, 200, n.text);
  }
  assert.ok(ended, `${user}: no ending in a three-mission campaign`);

  // The default user's files: the same files, byte for byte.
  const now = snapshot();
  assert.deepEqual(Object.keys(now), Object.keys(before));
  for (const f of Object.keys(before)) assert.equal(now[f], before[f], `${f} of the default user changed`);
});
