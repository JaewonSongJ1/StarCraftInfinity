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

let fake, proc, B, WS, LOG;
const LIMIT = 1000;
const PER_MINUTE = 5;
const PREVIEW_GUEST_LIMIT = 100;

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
  Object.assign(env, {
    SCX_ONLINE_MODE: "true", SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key, DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    // Server-managed AI is "on" so the daily quotas apply. Its address is the fake, which answers region
    // previews and refuses everything else, so missions still use templates.
    SERVER_AI_PROVIDER: "ollama", SERVER_AI_BASE_URL: fake.url + "/ai", SERVER_AI_USER_DAILY_LIMIT: String(LIMIT),
    SERVER_AI_PREVIEW_PER_MINUTE: String(PER_MINUTE), SERVER_AI_PREVIEW_GUEST_DAILY_LIMIT: String(PREVIEW_GUEST_LIMIT)
  }, extraEnv);

  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-supabase.log"), "w");
  LOG = path.join(WS, "..", "ws-supabase.log");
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

// ---------------------------------------------------------------- AI usage in the database (T004)

const today = () => new Date().toISOString().slice(0, 10);
const usageRows = () => (fake.tables.get("ai_usage") || []).filter(r => r.day === today());
const ipRow = () => usageRows().find(r => r.usage_key.startsWith("ip:"));

async function quota(h) {
  const r = await call(B, "GET", "/api/ai-quota", { headers: h });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function restartServer() {
  const exited = new Promise(r => proc.once("exit", r));
  proc.kill();
  await exited;
  await startServer();
}

test("server AI calls are counted in the ai_usage table", { skip: !enabled }, async () => {
  const g = guest();
  const before = (await quota(g)).userUsedToday;
  await start(g);
  const after = await quota(g);
  assert.equal(after.mode, "server_managed");
  assert.ok(after.userUsedToday > before, `${before} -> ${after.userUsedToday}`);
  assert.equal(ipRow()?.count, after.userUsedToday, "guest count is kept per IP in the database");
  assert.equal(usageRows().find(r => r.usage_key === "__global__")?.count, after.globalUsedToday);
});

test("the counts survive a server restart", { skip: !enabled }, async () => {
  const g = guest();
  const before = await quota(g);
  assert.ok(before.userUsedToday > 0);
  await restartServer();
  const after = await quota(g);
  assert.equal(after.userUsedToday, before.userUsedToday);
  assert.equal(after.globalUsedToday, before.globalUsedToday);
});

test("a count at the limit, from any instance, switches to templates", { skip: !enabled }, async () => {
  const g = guest();
  const row = ipRow();
  const saved = row.count;
  row.count = LIMIT; // as if other instances used it up
  try {
    const q = await quota(g);
    assert.equal(q.quotaExceeded, true);
    assert.equal(q.mode, "server_quota_fallback");
  } finally {
    row.count = saved;
  }
});

test("when the database is down the server counts in memory and says so in the log", { skip: !enabled }, async () => {
  const g = guest();
  fake.state.dbDown = true;
  try {
    const q = await quota(g);
    assert.equal(q.mode, "server_managed");
    assert.equal(q.userUsedToday, 0, "memory counter starts empty");
  } finally {
    fake.state.dbDown = false;
  }
  // Only the ASCII part: on Windows the redirected console log is not UTF-8.
  assert.match(fs.readFileSync(LOG, "utf8"), /DB\(ai_usage\).*docs\/supabase_schema\.sql/);
});

// ---------------------------------------------------------------- region preview limits (T002)

let previewSeq = 0;
// A different city each time unless a body is reused on purpose.
const previewBody = () => ({ scenarioId: SCENARIO, nodeId: "test_city_" + (++previewSeq), nodeName: "시험 도시 " + previewSeq, playerRace: "Terran", ownerFactionName: "적군" });
const previewRow = () => usageRows().find(r => r.usage_key.startsWith("preview:ip:"));

async function preview(h, body) {
  const r = await call(B, "POST", "/api/preview-mission", { headers: h, body });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

test("a region preview calls the AI once, then answers from the server's memory", { skip: !enabled }, async () => {
  await restartServer(); // empty cache and per-minute counters
  const g = guest();
  const body = previewBody();
  const missionCount = ipRow()?.count ?? 0;
  const calls = fake.state.aiCalls;

  const first = await preview(g, body);
  assert.equal(first.usedAi, true, first.message);
  assert.equal(first.cached, false);
  assert.equal(fake.state.aiCalls, calls + 1);

  const again = await preview(g, body); // e.g. after a page reload
  assert.equal(again.usedAi, true);
  assert.equal(again.cached, true);
  assert.equal(again.overview, first.overview);
  assert.equal(fake.state.aiCalls, calls + 1, "the remembered answer must not call the AI");

  assert.equal(previewRow()?.count, 1, "previews are counted under their own key");
  assert.equal(ipRow()?.count ?? 0, missionCount, "previews do not use the mission quota");
});

test("more than the per-minute limit falls back to the template, without an error", { skip: !enabled }, async () => {
  await restartServer();
  const g = guest();
  const before = previewRow()?.count ?? 0;
  const results = [];
  for (let i = 0; i < PER_MINUTE + 2; i++) results.push(await preview(g, previewBody()));
  assert.deepEqual(results.map(r => r.usedAi), [...Array(PER_MINUTE).fill(true), false, false]);
  assert.match(results[PER_MINUTE].message, /1분에 5회/);
  // With usedAi false the screen shows its own template text, as when no AI is set up.
  assert.equal(results[PER_MINUTE].overview, null);
  assert.equal(previewRow().count, before + PER_MINUTE, "blocked previews are not counted");
});

test("at the daily preview limit the template is used and nothing more is counted", { skip: !enabled }, async () => {
  await restartServer();
  const g = guest();
  const row = previewRow();
  const saved = row.count;
  row.count = PREVIEW_GUEST_LIMIT;
  const calls = fake.state.aiCalls;
  try {
    const r = await preview(g, previewBody());
    assert.equal(r.usedAi, false);
    assert.match(r.message, /한도\(100회\)/);
    assert.equal(row.count, PREVIEW_GUEST_LIMIT);
    assert.equal(fake.state.aiCalls, calls);
  } finally {
    row.count = saved;
  }
});

test("a used-up mission quota does not stop previews", { skip: !enabled }, async () => {
  await restartServer();
  const g = guest();
  const row = ipRow();
  const saved = row.count;
  row.count = LIMIT;
  try {
    assert.equal((await quota(g)).quotaExceeded, true);
    const r = await preview(g, previewBody());
    assert.equal(r.usedAi, true, r.message);
  } finally {
    row.count = saved;
  }
});

test("a guest cannot dodge the IP limits by writing its own X-Forwarded-For entries", { skip: !enabled }, async () => {
  await restartServer();
  const g = guest();
  const results = [];
  // Only the last entry is what the trusted proxy (Cloud Run) appended; the front is up to the caller.
  for (let i = 0; i < PER_MINUTE + 2; i++) {
    const h = { ...g, "X-Forwarded-For": `198.51.100.${i + 1}, 203.0.113.7` };
    const r = await call(B, "POST", "/api/preview-mission", { headers: h, body: previewBody() });
    assert.equal(r.status, 200, r.text);
    results.push(r.json.usedAi);
  }
  assert.deepEqual(results, [...Array(PER_MINUTE).fill(true), false, false]);
  const keys = usageRows().map(r => r.usage_key).filter(k => k.startsWith("preview:ip:"));
  assert.ok(keys.includes("preview:ip:203.0.113.7"), JSON.stringify(keys));
  assert.ok(!keys.some(k => k.includes("198.51.100.")), `caller-written entries became quota keys: ${keys}`);
});

// T035: the per-minute preview limit is a window that slides with each request. It used to count per calendar
// minute, so requests that crossed a minute boundary started over (twice the limit in a moment), and the two
// limit tests above failed about one run in ten when their requests happened to cross one.
test("the per-minute preview limit does not start over at a minute boundary", { skip: !enabled }, () => {
  const { spawnSync } = require("node:child_process");
  const times = [59.5, 59.6, 59.7, 59.8, 59.9, 60.0, 60.1, 119.6, 120.0, 200];
  const r = spawnSync("dotnet", [SCXTOOL, "preview-window", times.join(",")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  // Seven within a second across the boundary are seven in the last minute; a minute later the oldest drop out.
  assert.equal(r.stdout.trim().split(/\r?\n/).pop(), "1,2,3,4,5,6,7,6,3,1");
});

// T035 review: the clean-up of quiet callers (over 10,000 of them) may take out a caller's window just as a new
// request of that caller found it; that request then counts into a new window instead of being lost.
test("a preview counted while the clean-up takes out the caller's window is not lost (T035)", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync("dotnet", [SCXTOOL, "preview-window-pruned", "x"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim().split(/\r?\n/).pop(), "1,1,2");
});
