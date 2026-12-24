// T018: the local build reads folder settings with environment variables (%USERPROFILE%\...), deploys
// missions to the Maps folder for any signed-in account, and a reset deletes only the files that
// scenario deployed. Since T030 each scenario has its own Maps folder (SCInfinity_TarosIV, ...) and files are
// named EP01_Zerg_Assassination.scx. Runs its own local server, because it changes settings.json and needs its own
// environment variable (the shared local server is used by other test files at the same time).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DEV = { "X-User-Id": "devtester" };

let proc, B, WS, home, mapsDir;
// The scenario's Maps folder (T030). The old shared "deployFolderName" setting below is no longer used.
const folderOf = { taros_iv: "SCInfinity_TarosIV", earth_invasion: "SCInfinity_EarthInvasion" };
const dirOf = id => path.join(mapsDir, folderOf[id]);
let deployDir;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-deploy");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // A stand-in for the player's profile folder, reached only through an environment variable,
  // the same way the screen's default "%USERPROFILE%\Documents\StarCraft\Maps" is.
  home = path.join(WS, "profile");
  fs.mkdirSync(path.join(home, "StarCraft", "Maps"), { recursive: true });
  mapsDir = path.join(home, "StarCraft", "Maps");
  deployDir = dirOf("taros_iv");
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({
    installDir: "%SCI_T018_HOME%\\StarCraft",
    mapsDir: "%SCI_T018_HOME%\\StarCraft\\Maps",
    replaysDir: "%SCI_T018_HOME%\\StarCraft\\Maps\\Replays",
    deployFolderName: "TestCampaign",
    aiProvider: "none"
  }, null, 2));

  const env = { ...process.env, SCI_T018_HOME: home };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-deploy.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("local-deploy test server did not start");
});

test.after(() => { if (proc && proc.exitCode === null) proc.kill(); });

async function start(scenarioId, race) {
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: DEV, body: { scenarioId, race, missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

test("a Maps folder written with an environment variable is found", { skip: !enabled }, async () => {
  const s = await call(B, "GET", "/api/settings");
  assert.equal(s.json.mapsDirExists, true, JSON.stringify(s.json.settings || s.json));
  assert.equal(s.json.installDirExists, true);
  const st = await call(B, "GET", "/api/state");
  assert.equal(st.json.mapsDirExists, true);
  // The stored value is kept as the player wrote it.
  const saved = JSON.parse(fs.readFileSync(path.join(WS, "campaign", "settings.json"), "utf8"));
  assert.equal(saved.mapsDir, "%SCI_T018_HOME%\\StarCraft\\Maps");
});

test("a signed-in account other than the default local user still gets the mission in Maps", { skip: !enabled }, async () => {
  const r = await start("taros_iv", "Terran");
  assert.equal(r.mapsDirMissing, false);
  assert.ok(!r.deployWarning, r.deployWarning);
  assert.ok(fs.existsSync(path.join(deployDir, r.fileName)), `mission not copied to ${deployDir}`);
});

test("reset deletes only the files that scenario deployed", { skip: !enabled }, async () => {
  const taros = await start("taros_iv", "Terran");
  const earth = await start("earth_invasion", "Zerg");
  assert.notEqual(taros.fileName, earth.fileName);
  const unrelated = path.join(deployDir, "players_own_map.scx");
  fs.writeFileSync(unrelated, "not ours");

  const reset = await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(reset.status, 200, reset.text);
  assert.equal(fs.existsSync(path.join(deployDir, taros.fileName)), false, "the reset scenario's mission is still there");
  assert.ok(fs.existsSync(path.join(dirOf("earth_invasion"), earth.fileName)), "another scenario's mission was deleted");
  assert.ok(fs.existsSync(unrelated), "a file the server did not deploy was deleted");

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(path.join(dirOf("earth_invasion"), earth.fileName)), false);
  assert.ok(fs.existsSync(unrelated));
});

// The files in a scenario's Maps folder; none when a reset removed the folder (T036).
const missionsIn = dir => fs.existsSync(dir) ? fs.readdirSync(dir) : [];

// Finds a file by name anywhere under a folder (the per-account mission store). A folder another test removes
// while this walks (a reset of its own account) is skipped (T035).
function findFile(dir, name) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const hit = findFile(p, name); if (hit) return hit; }
    else if (e.name === name) return p;
  }
  return null;
}

test("each scenario gets its own Maps folder and EP01_<race>_<type> names (T030)", { skip: !enabled }, async () => {
  const taros = await start("taros_iv", "Terran");
  const earth = await start("earth_invasion", "Terran");
  assert.match(taros.fileName, /^EP01_Terran_[A-Z][A-Za-z]+\.scx$/);
  assert.match(earth.fileName, /^EP01_Terran_[A-Z][A-Za-z]+\.scx$/);
  assert.equal(taros.deployFolder, "SCInfinity_TarosIV");
  assert.equal(earth.deployFolder, "SCInfinity_EarthInvasion");
  assert.equal(taros.deployPath, path.join(dirOf("taros_iv"), taros.fileName));
  const tarosFile = path.join(dirOf("taros_iv"), taros.fileName);
  const earthFile = path.join(dirOf("earth_invasion"), earth.fileName);
  assert.ok(fs.existsSync(tarosFile) && fs.existsSync(earthFile));
  assert.ok(!fs.existsSync(path.join(mapsDir, "TestCampaign")), "the old shared folder setting was used");

  // Each download still serves its own scenario's mission, even when both have the same name.
  const dl = await call(B, "GET", taros.downloadUrl, { headers: DEV, raw: true });
  assert.equal(dl.status, 200);
  assert.ok(dl.bytes.equals(fs.readFileSync(tarosFile)));
  const dlEarth = await call(B, "GET", earth.downloadUrl, { headers: DEV, raw: true });
  assert.ok(dlEarth.bytes.equals(fs.readFileSync(earthFile)));

  // The scenario list and the scenario state name the folder for the screen.
  const list = await call(B, "GET", "/api/scenarios", { headers: DEV });
  // war campaigns (a tournament, listed locally since T157, names its folder in its own state)
  for (const sc of list.json.scenarios.filter(s => s.type !== "tournament")) {
    const expected = "SCInfinity_" + sc.id.split("_").map(p => /^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i.test(p)
      ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1).toLowerCase()).join("");
    assert.equal(sc.deployFolder, expected, sc.id);
  }
  const st = await call(B, "GET", "/api/scenario-state?scenarioId=earth_invasion", { headers: DEV });
  assert.equal(st.json.deployFolder, "SCInfinity_EarthInvasion");

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(tarosFile), false);
  assert.ok(fs.existsSync(earthFile), "resetting one scenario deleted the other's first mission");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(earthFile), false);
});

test("missions saved under the old names (before T020, T020) still download", { skip: !enabled }, async () => {
  const r = await start("taros_iv", "Zerg");
  const stored = findFile(path.join(WS, "campaign"), r.fileName);
  assert.ok(stored, "mission not found in the account's mission store");
  for (const oldName of [r.fileName.replace(/^EP01_/, "EP01_M01_"), r.fileName.replace(/^EP01_/, "TAROS_IV_EP01_M01_")]) {
    fs.copyFileSync(stored, path.join(path.dirname(stored), oldName));
    const dl = await call(B, "GET", `/api/missions/download?scenarioId=taros_iv&file=${encodeURIComponent(oldName)}`, { headers: DEV, raw: true });
    assert.equal(dl.status, 200, oldName);
    assert.ok(dl.bytes.equals(fs.readFileSync(stored)));
  }
  const reset = await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(reset.status, 200, reset.text);
});

test("reset still deletes a scenario's missions deployed to the old shared folder", { skip: !enabled }, async () => {
  const r = await start("earth_invasion", "Zerg");
  const oldDir = path.join(mapsDir, "TarosIV_Campaign");
  fs.mkdirSync(oldDir, { recursive: true });
  const oldEarth = path.join(oldDir, "EARTH_INVASION_EP01_M01_Zerg_annihilation.scx");
  const oldTaros = path.join(oldDir, "TAROS_IV_EP01_M01_Zerg_annihilation.scx");
  fs.writeFileSync(oldEarth, "old earth");
  fs.writeFileSync(oldTaros, "old taros");
  // As the deploy record of a build before T030 has them.
  const logPath = path.join(WS, "campaign", "deployed_missions.json");
  const log = JSON.parse(fs.readFileSync(logPath, "utf8"));
  const mine = log.find(e => e.ScenarioId === "earth_invasion" && e.FileName === r.fileName);
  assert.ok(mine);
  log.push({ ...mine, DeployDir: oldDir, FileName: path.basename(oldEarth) });
  log.push({ ...mine, ScenarioId: "taros_iv", DeployDir: oldDir, FileName: path.basename(oldTaros) });
  fs.writeFileSync(logPath, JSON.stringify(log, null, 2));

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(oldEarth), false, "the old folder's mission of the reset scenario is still there");
  assert.equal(fs.existsSync(path.join(dirOf("earth_invasion"), r.fileName)), false);
  assert.ok(fs.existsSync(oldTaros), "another scenario's old mission was deleted");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(oldTaros), false);
});

// T018 review: a file name that two scenarios both recorded (possible for files deployed before T020)
// now holds the other scenario's mission, so resetting one scenario must leave it in place.
test("reset keeps a file another scenario also recorded under the same name", { skip: !enabled }, async () => {
  const taros = await start("taros_iv", "Terran");
  const file = path.join(deployDir, taros.fileName);
  assert.ok(fs.existsSync(file));
  const logPath = path.join(WS, "campaign", "deployed_missions.json");
  const log = JSON.parse(fs.readFileSync(logPath, "utf8"));
  const mine = log.find(e => e.FileName === taros.fileName && e.ScenarioId === "taros_iv");
  assert.ok(mine, "the deploy record does not list the mission");
  log.push({ ...mine, ScenarioId: "earth_invasion" });
  fs.writeFileSync(logPath, JSON.stringify(log, null, 2));

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.ok(fs.existsSync(file), "a file another scenario recorded was deleted");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(file), false, "the last scenario that recorded the file did not delete it");
});

// T035 review: the record is written to a temporary file and moved over the old one, so a PC that turned off
// mid-write leaves the record whole; a cut temporary file left by such a crash changes nothing.
test("the deploy record is replaced whole, and a cut temporary file left by a crash is ignored (T035)", { skip: !enabled }, async () => {
  const logPath = path.join(WS, "campaign", "deployed_missions.json");
  fs.writeFileSync(logPath + ".tmp", '[{"FileName": "EP01_cut');   // as a crash mid-write would leave it
  const r = await start("taros_iv", "Terran");
  const log = JSON.parse(fs.readFileSync(logPath, "utf8").replace(/^\uFEFF/, ""));
  assert.ok(log.some(e => e.FileName === r.fileName && e.ScenarioId === "taros_iv"), JSON.stringify(log));
  assert.equal(fs.existsSync(logPath + ".tmp"), false, "the temporary file was left next to the record");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(path.join(deployDir, r.fileName)), false, "reset did not delete the mission");
});

// The race change and the next mission name their files the same way as the start, in the same folder:
// a race change keeps the number (no victory yet), the next mission is EP02 (T030).
test("race change and next mission files are numbered on in the scenario's folder", { skip: !enabled }, async () => {
  await start("taros_iv", "Terran");
  const sw = await call(B, "POST", "/api/switch-race", { headers: DEV, body: { scenarioId: "taros_iv", race: "Protoss", missionLimit: 10 } });
  assert.equal(sw.status, 200, sw.text);
  assert.match(sw.json.fileName, /^EP01_Protoss_[A-Z][A-Za-z]+\.scx$/);
  assert.equal(sw.json.deployFolder, "SCInfinity_TarosIV");
  assert.ok(fs.existsSync(path.join(deployDir, sw.json.fileName)));

  const next = await call(B, "POST", "/api/generate-next-mission", { headers: DEV, body: { scenarioId: "taros_iv", missionLimit: 10 } });
  assert.equal(next.status, 200, next.text);
  assert.match(next.json.fileName, /^EP02_Protoss_[A-Z][A-Za-z]+\.scx$/);
  assert.equal(next.json.deployFolder, "SCInfinity_TarosIV");
  assert.ok(fs.existsSync(path.join(deployDir, next.json.fileName)));
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(missionsIn(deployDir).filter(f => /^EP\d\d_/.test(f)).length, 0, "the reset left missions in the scenario's folder");
});

// T030: the number is the mission's place in the campaign: one more than the victories so far, and a race
// change carries it on.
test("victories number the next missions EP02, EP03, and a race change carries the number on", { skip: !enabled }, async () => {
  const first = await start("taros_iv", "Terran");
  assert.match(first.fileName, /^EP01_Terran_/);
  const winAndNext = async () => {
    const qs = new URLSearchParams({ scenarioId: "taros_iv", debugWin: "true", missionLimit: "10" });
    const win = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: DEV, body: { scenarioId: "taros_iv", outcome: "victory", mode: "analyze", missionLimit: 10 } });
    assert.equal(win.status, 200, win.text);
    const st = await call(B, "GET", "/api/scenario-state?scenarioId=taros_iv", { headers: DEV });
    const nodeId = st.json.worldState.selectedNodeId;
    const next = await call(B, "POST", "/api/generate-next-mission", { headers: DEV, body: { scenarioId: "taros_iv", nodeId, missionLimit: 10, enableVoice: false } });
    assert.equal(next.status, 200, next.text);
    return next.json;
  };
  assert.match((await winAndNext()).fileName, /^EP02_Terran_[A-Z][A-Za-z]+\.scx$/);
  assert.match((await winAndNext()).fileName, /^EP03_Terran_[A-Z][A-Za-z]+\.scx$/);
  const sw = await call(B, "POST", "/api/switch-race", { headers: DEV, body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10 } });
  assert.equal(sw.status, 200, sw.text);
  assert.match(sw.json.fileName, /^EP03_Zerg_[A-Z][A-Za-z]+\.scx$/);
  assert.ok(fs.existsSync(path.join(deployDir, sw.json.fileName)));
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(missionsIn(deployDir).filter(f => /^EP\d\d_/.test(f)).length, 0);
});

// T036: a reset removes the scenario's Maps folder too when nothing but our missions is in it. With any other
// file in it the folder stays (only the missions go); another scenario's folder is never touched.
test("reset removes the scenario's Maps folder, unless something else is in it (T036)", { skip: !enabled }, async () => {
  for (const id of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: id } });
  fs.rmSync(dirOf("taros_iv"), { recursive: true, force: true });   // the earlier test's "players_own_map.scx"

  const taros = await start("taros_iv", "Terran");
  const earth = await start("earth_invasion", "Zerg");
  // A mission file no record lists (a build before the record) is ours too and goes with the folder.
  fs.copyFileSync(path.join(dirOf("taros_iv"), taros.fileName), path.join(dirOf("taros_iv"), "EP09_Terran_Annihilation.scx"));
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(dirOf("taros_iv")), false, "the reset scenario's folder is still there");
  assert.ok(fs.existsSync(path.join(dirOf("earth_invasion"), earth.fileName)), "another scenario's folder was touched");

  // Something of the player's in the folder: the folder and that file stay, our mission goes.
  const again = await start("taros_iv", "Protoss");
  const own = path.join(dirOf("taros_iv"), "my_notes.txt");
  fs.writeFileSync(own, "mine");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.ok(fs.existsSync(own), "the player's own file was deleted");
  assert.equal(fs.existsSync(path.join(dirOf("taros_iv"), again.fileName)), false, "our mission stayed");
  fs.rmSync(own);

  // Another account's mission recorded in the folder keeps it.
  const mine = await start("taros_iv", "Zerg");
  const other = { "X-User-Id": "otherplayer" };
  await call(B, "POST", "/api/reset-campaign", { headers: other, body: { scenarioId: "taros_iv" } });
  const o = await call(B, "POST", "/api/start-campaign", { headers: other, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
  assert.equal(o.status, 200, o.text);
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.ok(fs.existsSync(dirOf("taros_iv")), "another account's mission folder was removed");
  if (o.json.fileName !== mine.fileName) assert.equal(fs.existsSync(path.join(dirOf("taros_iv"), mine.fileName)), false);
  await call(B, "POST", "/api/reset-campaign", { headers: other, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(dirOf("taros_iv")), false, "the last account's reset left the folder");

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(dirOf("earth_invasion")), false);
});

// T035: when the deploy record cannot be read, nobody knows whose files are in a folder, so a reset deletes nothing
// and a new mission does not overwrite the record (that would lose every other account's entries).
test("reset deletes nothing while the deploy record cannot be read, and the record is not overwritten (T035)", { skip: !enabled }, async () => {
  const logPath = path.join(WS, "campaign", "deployed_missions.json");
  const r = await start("taros_iv", "Terran");
  const mission = path.join(dirOf("taros_iv"), r.fileName);
  assert.ok(fs.existsSync(mission));
  const good = fs.readFileSync(logPath, "utf8");
  const broken = good.slice(0, Math.floor(good.length / 2));   // cut short, as a crash mid-write leaves it
  fs.writeFileSync(logPath, broken);
  try {
    await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
    assert.ok(fs.existsSync(mission), "a mission was deleted with an unreadable record");
    assert.ok(fs.existsSync(dirOf("taros_iv")), "the folder was removed with an unreadable record");
    const again = await call(B, "POST", "/api/start-campaign", { headers: DEV, body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10 } });
    assert.equal(again.status, 200, again.text);
    assert.equal(fs.readFileSync(logPath, "utf8"), broken, "the unreadable record was overwritten");
  } finally {
    fs.writeFileSync(logPath, good);
  }
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  fs.rmSync(dirOf("taros_iv"), { recursive: true, force: true });   // the mission made while the record was broken
});

test("a scenario folder is kept when it holds a sub-folder, is the old shared folder, or the record cannot be read (T035)", { skip: !enabled }, () => {
  const { spawnSync } = require("node:child_process");
  const ws = path.join(WS, "..", "ws-folder-guard");
  fs.rmSync(ws, { recursive: true, force: true });
  fs.mkdirSync(path.join(ws, "campaign"), { recursive: true });
  const logPath = path.join(ws, "campaign", "deployed_missions.json");
  const remove = dir => {
    const p = spawnSync("dotnet", [SCXTOOL, "remove-scenario-folder", ws, dir], { encoding: "utf8" });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    return Number(p.stdout.trim().split(/\r?\n/).pop());
  };
  const folder = (name, extra) => {
    const d = path.join(ws, "Maps", name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "EP01_Terran_Annihilation.scx"), "x");
    if (extra) extra(d);
    return d;
  };
  // Only our mission files and no record pointing in: removed (the control case).
  const plain = folder("SCInfinity_Plain");
  assert.equal(remove(plain), 1);
  assert.equal(fs.existsSync(plain), false);
  // A sub-folder (the player's own things): kept, files too.
  const sub = folder("SCInfinity_Sub", d => fs.mkdirSync(path.join(d, "mine")));
  assert.equal(remove(sub), 0);
  assert.ok(fs.existsSync(path.join(sub, "EP01_Terran_Annihilation.scx")));
  // The folder every scenario shared before T030: kept.
  const shared = folder("TarosIV_Campaign");
  assert.equal(remove(shared), 0);
  assert.ok(fs.existsSync(path.join(shared, "EP01_Terran_Annihilation.scx")));
  // An unreadable record: kept, since another account's mission may be in it.
  const unknown = folder("SCInfinity_Unknown");
  fs.writeFileSync(logPath, "[{\"UserId\": \"other\", \"Scen");
  assert.equal(remove(unknown), 0);
  assert.ok(fs.existsSync(path.join(unknown, "EP01_Terran_Annihilation.scx")));
  // The same folder once the record reads again (empty): removed.
  fs.writeFileSync(logPath, "[]");
  assert.equal(remove(unknown), 1);
  fs.rmSync(ws, { recursive: true, force: true });
});
