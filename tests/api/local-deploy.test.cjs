// T018: the local build reads folder settings with environment variables (%USERPROFILE%\...), deploys
// missions to the Maps folder for any signed-in account, and a reset deletes only the files that
// scenario deployed; mission file names carry the scenario (T020). Runs its own local server, because it changes settings.json and needs its own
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

let proc, B, WS, home, deployDir;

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
  deployDir = path.join(home, "StarCraft", "Maps", "TestCampaign");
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
  assert.ok(fs.existsSync(path.join(deployDir, earth.fileName)), "another scenario's mission was deleted");
  assert.ok(fs.existsSync(unrelated), "a file the server did not deploy was deleted");

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(path.join(deployDir, earth.fileName)), false);
  assert.ok(fs.existsSync(unrelated));
});

// Finds a file by name anywhere under a folder (the per-account mission store).
function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const hit = findFile(p, name); if (hit) return hit; }
    else if (e.name === name) return p;
  }
  return null;
}

test("the same first mission in two scenarios gets two files that stay apart (T020)", { skip: !enabled }, async () => {
  const taros = await start("taros_iv", "Terran");
  const earth = await start("earth_invasion", "Terran");
  assert.match(taros.fileName, /^TAROS_IV_EP01_M01_Terran_\w+\.scx$/);
  assert.match(earth.fileName, /^EARTH_INVASION_EP01_M01_Terran_\w+\.scx$/);
  const tarosFile = path.join(deployDir, taros.fileName);
  const earthFile = path.join(deployDir, earth.fileName);
  assert.ok(fs.existsSync(tarosFile) && fs.existsSync(earthFile));

  // Each download still serves its own scenario's mission.
  const dl = await call(B, "GET", taros.downloadUrl, { headers: DEV, raw: true });
  assert.equal(dl.status, 200);
  assert.ok(dl.bytes.equals(fs.readFileSync(tarosFile)));

  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(fs.existsSync(tarosFile), false);
  assert.ok(fs.existsSync(earthFile), "resetting one scenario deleted the other's first mission");
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "earth_invasion" } });
  assert.equal(fs.existsSync(earthFile), false);
});

test("a mission saved under the old name (before T020) still downloads", { skip: !enabled }, async () => {
  const r = await start("taros_iv", "Zerg");
  const stored = findFile(path.join(WS, "campaign"), r.fileName);
  assert.ok(stored, "mission not found in the account's mission store");
  const oldName = r.fileName.replace(/^TAROS_IV_/, "");
  fs.copyFileSync(stored, path.join(path.dirname(stored), oldName));
  const dl = await call(B, "GET", `/api/missions/download?scenarioId=taros_iv&file=${encodeURIComponent(oldName)}`, { headers: DEV, raw: true });
  assert.equal(dl.status, 200);
  assert.ok(dl.bytes.equals(fs.readFileSync(stored)));
  const reset = await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
  assert.equal(reset.status, 200, reset.text);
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

// T020 review: the race change and the next mission name their files the same way as the start.
test("race change and next mission files carry the scenario mark too", { skip: !enabled }, async () => {
  await start("taros_iv", "Terran");
  const sw = await call(B, "POST", "/api/switch-race", { headers: DEV, body: { scenarioId: "taros_iv", race: "Protoss", missionLimit: 10 } });
  assert.equal(sw.status, 200, sw.text);
  assert.match(sw.json.fileName, /^TAROS_IV_SW\d\d_M\d\d_Protoss_\w+\.scx$/);
  assert.ok(fs.existsSync(path.join(deployDir, sw.json.fileName)));

  const next = await call(B, "POST", "/api/generate-next-mission", { headers: DEV, body: { scenarioId: "taros_iv", missionLimit: 10 } });
  assert.equal(next.status, 200, next.text);
  assert.match(next.json.fileName, /^TAROS_IV_EP02_M\d\d_Protoss_\w+\.scx$/);
  assert.ok(fs.existsSync(path.join(deployDir, next.json.fileName)));
  await call(B, "POST", "/api/reset-campaign", { headers: DEV, body: { scenarioId: "taros_iv" } });
});
