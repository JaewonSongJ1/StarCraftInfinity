// T018: the local build reads folder settings with environment variables (%USERPROFILE%\...), deploys
// missions to the Maps folder for any signed-in account, and a reset deletes only the files that
// scenario deployed. Runs its own local server, because it changes settings.json and needs its own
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
