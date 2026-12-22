// T012: the local app reports whether the StarCraft Maps folder really exists, and never creates it.
// Runs its own local server, because it changes settings.json (the shared local server is used by
// other test files at the same time).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const SCENARIO = "taros_iv";

let proc, B, WS, missingSc;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-mapsdir");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // StarCraft "installed" nowhere: both folders point inside the workspace and do not exist.
  missingSc = path.join(WS, "no-starcraft");
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({
    installDir: missingSc,
    mapsDir: path.join(missingSc, "Maps"),
    replaysDir: path.join(missingSc, "Maps", "Replays"),
    deployFolderName: "TestCampaign",
    aiProvider: "none"
  }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-mapsdir.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("maps-dir test server did not start");
});

test.after(() => { if (proc && proc.exitCode === null) proc.kill(); });

async function startCampaign() {
  await call(B, "POST", "/api/reset-campaign", { body: { scenarioId: SCENARIO } });
  const r = await call(B, "POST", "/api/start-campaign", { body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

test("settings and state say when the Maps and install folders are missing", { skip: !enabled }, async () => {
  const s = await call(B, "GET", "/api/settings");
  assert.equal(s.json.mapsDirExists, false);
  assert.equal(s.json.installDirExists, false);
  const st = await call(B, "GET", "/api/state");
  assert.equal(st.json.mapsDirExists, false);
  assert.equal(st.json.installDirExists, false);
});

test("a mission is still made, but the missing Maps folder is not created", { skip: !enabled }, async () => {
  const r = await startCampaign();
  assert.equal(r.mapsDirMissing, true);
  assert.match(r.deployWarning || "", /Maps/);
  assert.ok(r.scxSizeBytes > 1000, "the mission file is still built");
  assert.equal(fs.existsSync(path.join(missingSc, "Maps")), false, "the server created the Maps folder");
  assert.equal(fs.existsSync(missingSc), false);
});

test("with a real Maps folder the campaign subfolder is created and nothing is reported", { skip: !enabled }, async () => {
  const sc = path.join(WS, "starcraft");
  fs.mkdirSync(path.join(sc, "Maps"), { recursive: true });
  const saved = await call(B, "POST", "/api/settings", {
    body: { installDir: sc, mapsDir: path.join(sc, "Maps"), replaysDir: path.join(sc, "Maps", "Replays"), deployFolderName: "TestCampaign", aiProvider: "none" }
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.json.mapsDirExists, true);
  assert.equal(saved.json.installDirExists, true);

  const r = await startCampaign();
  assert.equal(r.mapsDirMissing, false);
  assert.ok(!r.deployWarning, r.deployWarning);
  // The scenario's own folder (T030); the deployFolderName setting is no longer used.
  assert.equal(r.deployFolder, "SCInfinity_TarosIV");
  assert.ok(fs.existsSync(path.join(sc, "Maps", "SCInfinity_TarosIV", r.fileName)), "mission copied into Maps\\SCInfinity_TarosIV");
});

test("online, the server does not claim to know the player's folders", async () => {
  const B_ONLINE = baseUrl("SCI_ONLINE_BASE");
  const s = await call(B_ONLINE, "GET", "/api/settings");
  assert.equal(s.json.mapsDirExists, null);
  assert.equal(s.json.installDirExists, null);
});
