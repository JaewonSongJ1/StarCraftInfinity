// Online mode with Supabase (T003, T004): runs its own online server against an in-memory fake
// Supabase (supabase-fake.cjs), so mission files in Storage can be checked without a real project.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call, newGuestId, looksLikeScx } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const SCENARIO = "taros_iv";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);

let fake, proc, B, WS;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

async function startServer(extraEnv = {}) {
  WS = path.join(ONLINE_WS, "..", "ws-supabase");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(ONLINE_WS, dir), path.join(WS, dir), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.copyFileSync(path.join(ONLINE_WS, "campaign", "settings.json"), path.join(WS, "campaign", "settings.json"));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, { SCX_ONLINE_MODE: "true", SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key, DOTNET_CLI_TELEMETRY_OPTOUT: "1" }, extraEnv);

  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-supabase.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("supabase-mode server did not start");
}

test.before(async () => {
  if (!enabled) return;
  fake = await startFakeSupabase();
  await startServer();
});

test.after(async () => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) await fake.close();
});

const guest = () => ({ "X-Guest-Id": newGuestId() });
const userOf = h => "guest-" + h["X-Guest-Id"];
const fileOf = r => new URL(r.downloadUrl, "http://x").searchParams.get("file");
const missions = () => fake.buckets.get("missions");
const storedFiles = h => [...(missions()?.objects.keys() || [])].filter(k => k.startsWith(`${userOf(h)}/${SCENARIO}/`));

async function start(h, race = "Terran") {
  const r = await call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId: SCENARIO, race, missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

function removeLocalCopies(h) {
  fs.rmSync(path.join(WS, "campaign", "users", userOf(h), "scenarios", SCENARIO, "missions"), { recursive: true, force: true });
}

test("a new mission goes to the private missions bucket under <user>/<scenario>/", { skip: !enabled }, async () => {
  const g = guest();
  const r = await start(g);
  assert.ok(missions(), "missions bucket was not created");
  assert.equal(missions().public, false, "bucket must be private");
  assert.deepEqual(storedFiles(g), [`${userOf(g)}/${SCENARIO}/${fileOf(r)}`]);
  assert.equal(missions().objects.get(storedFiles(g)[0]).length, r.scxSizeBytes);
});

test("the mission still downloads after this instance loses its copy", { skip: !enabled }, async () => {
  const g = guest();
  const r = await start(g);
  removeLocalCopies(g);
  const dl = await call(B, "GET", r.downloadUrl, { headers: g, raw: true });
  assert.equal(dl.status, 200);
  assert.equal(dl.bytes.length, r.scxSizeBytes);
  assert.ok(looksLikeScx(dl.bytes));
});

test("another player cannot download it, even knowing the path", { skip: !enabled }, async () => {
  const owner = guest();
  const r = await start(owner);
  removeLocalCopies(owner);
  const other = await call(B, "GET", r.downloadUrl, { headers: guest(), raw: true });
  assert.equal(other.status, 404);
});

test("only the current mission file is kept per scenario", { skip: !enabled }, async () => {
  const g = guest();
  const first = await start(g, "Terran");
  const second = await start(g, "Zerg");
  assert.notEqual(fileOf(first), fileOf(second));
  assert.deepEqual(storedFiles(g), [`${userOf(g)}/${SCENARIO}/${fileOf(second)}`]);
});

test("resetting the scenario removes its mission files", { skip: !enabled }, async () => {
  const g = guest();
  await start(g);
  const r = await call(B, "POST", "/api/reset-campaign", { headers: g, body: { scenarioId: SCENARIO } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(storedFiles(g), []);
});

test("when Storage is down the mission is still made and served from this instance", { skip: !enabled }, async () => {
  const g = guest();
  fake.state.storageDown = true;
  try {
    const r = await start(g);
    const dl = await call(B, "GET", r.downloadUrl, { headers: g, raw: true });
    assert.equal(dl.status, 200);
    assert.ok(looksLikeScx(dl.bytes));
  } finally {
    fake.state.storageDown = false;
  }
  assert.deepEqual(storedFiles(g), []);
});

test("campaign state is saved in the database tables", { skip: !enabled }, async () => {
  const g = guest();
  await start(g);
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === userOf(g) && x.scenario_id === SCENARIO);
  assert.ok(row && row.world_state_json, "no campaign_states row");
});
