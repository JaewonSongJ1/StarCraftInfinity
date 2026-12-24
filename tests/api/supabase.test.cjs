// Online mode with Supabase (T003, T004, T106 trial missions): runs its own online server against an in-memory fake
// Supabase (supabase-fake.cjs), so mission files in Storage can be checked without a real project.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call, newGuestId, login, looksLikeScx } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const SCENARIO = "taros_iv";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);

let fake, proc, B, WS, LOG;
const MISSION_LIMIT = 1000;
const PER_MINUTE = 5;
const PREVIEW_USER_LIMIT = 100;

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
    // Server-managed AI is "on" so trial missions and the daily caps apply. Its address is the fake, which answers
    // region previews (and mission briefings while fake.state.aiMissions is on) and refuses everything else.
    // A player's own Gemini key goes to the fake too (SCI_GEMINI_BASE_URL), never to Google.
    SERVER_AI_PROVIDER: "ollama", SERVER_AI_BASE_URL: fake.url + "/ai", SERVER_AI_GLOBAL_DAILY_MISSION_LIMIT: String(MISSION_LIMIT),
    SERVER_AI_PREVIEW_PER_MINUTE: String(PER_MINUTE), SERVER_AI_PREVIEW_USER_DAILY_LIMIT: String(PREVIEW_USER_LIMIT),
    SCI_GEMINI_BASE_URL: fake.url + "/gemini"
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

// T106: online only accounts make missions; each test player is a test-login account.
const ids = new WeakMap();
async function account() {
  const u = await login(B);
  ids.set(u.headers, u.userId);
  return u.headers;
}
const guest = () => ({ "X-Guest-Id": newGuestId() });
const userOf = h => ids.get(h);
const fileOf = r => new URL(r.downloadUrl, "http://x").searchParams.get("file");
const missions = () => fake.buckets.get("missions");
const storedFiles = h => [...(missions()?.objects.keys() || [])].filter(k => k.startsWith(`${userOf(h)}/${SCENARIO}/`));

async function start(h, race = "Terran", scenarioId = SCENARIO) {
  const r = await call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId, race, missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

function removeLocalCopies(h) {
  fs.rmSync(path.join(WS, "campaign", "users", userOf(h), "scenarios", SCENARIO, "missions"), { recursive: true, force: true });
}

test("a new mission goes to the private missions bucket under <user>/<scenario>/", { skip: !enabled }, async () => {
  const g = await account();
  const r = await start(g);
  assert.ok(missions(), "missions bucket was not created");
  assert.equal(missions().public, false, "bucket must be private");
  assert.deepEqual(storedFiles(g), [`${userOf(g)}/${SCENARIO}/${fileOf(r)}`]);
  assert.equal(missions().objects.get(storedFiles(g)[0]).length, r.scxSizeBytes);
});

test("the mission still downloads after this instance loses its copy", { skip: !enabled }, async () => {
  const g = await account();
  const r = await start(g);
  removeLocalCopies(g);
  const dl = await call(B, "GET", r.downloadUrl, { headers: g, raw: true });
  assert.equal(dl.status, 200);
  assert.equal(dl.bytes.length, r.scxSizeBytes);
  assert.ok(looksLikeScx(dl.bytes));
});

test("another player cannot download it, even knowing the path", { skip: !enabled }, async () => {
  const owner = await account();
  const r = await start(owner);
  removeLocalCopies(owner);
  const other = await call(B, "GET", r.downloadUrl, { headers: await account(), raw: true });
  assert.equal(other.status, 404);
});

test("only the current mission file is kept per scenario", { skip: !enabled }, async () => {
  const g = await account();
  const first = await start(g, "Terran");
  const second = await start(g, "Zerg");
  assert.notEqual(fileOf(first), fileOf(second));
  assert.deepEqual(storedFiles(g), [`${userOf(g)}/${SCENARIO}/${fileOf(second)}`]);
});

test("resetting the scenario removes its mission files", { skip: !enabled }, async () => {
  const g = await account();
  await start(g);
  const r = await call(B, "POST", "/api/reset-campaign", { headers: g, body: { scenarioId: SCENARIO } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(storedFiles(g), []);
});

test("when Storage is down the mission is still made and served from this instance", { skip: !enabled }, async () => {
  const g = await account();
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
  const g = await account();
  await start(g);
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === userOf(g) && x.scenario_id === SCENARIO);
  assert.ok(row && row.world_state_json, "no campaign_states row");
});

// ---------------------------------------------------------------- trial missions (T106)

const today = () => new Date().toISOString().slice(0, 10);
const usageRows = () => (fake.tables.get("ai_usage") || []).filter(r => r.day === today());
const globalMissionRow = () => usageRows().find(r => r.usage_key === "mission:__global__");
const trialRow = h => (fake.tables.get("trial_usage") || []).find(r => r.usage_key === "u:" + userOf(h));
const setTrialUsed = (h, used) => {
  let r = trialRow(h);
  if (!r) { r = { usage_key: "u:" + userOf(h), used: 0 }; (fake.tables.get("trial_usage") || fake.tables.set("trial_usage", []).get("trial_usage")).push(r); }
  r.used = used;
};

async function state(h) {
  const r = await call(B, "GET", "/api/state", { headers: h });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function restartServer() {
  const exited = new Promise(r => proc.once("exit", r));
  proc.kill();
  await exited;
  await startServer();
}

// Runs fn with the fake AI writing mission briefings (it refuses them otherwise).
async function withAiMissions(fn) {
  fake.state.aiMissions = true;
  try { return await fn(); } finally { fake.state.aiMissions = false; }
}

test("a guest online gets 401 login_required for missions and no trial count", { skip: !enabled }, async () => {
  const g = guest();
  const r = await call(B, "POST", "/api/start-campaign", { headers: g, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, "login_required");
  const st = await state(g);
  assert.equal(st.loginRequired, true);
  assert.equal(st.trial, null);
  assert.equal(st.aiSource, "builtin_login_required");
});

test("an account has 3 trial missions; each mission the AI makes uses one, in the trial_usage table", { skip: !enabled }, async () => {
  const h = await account();
  const st = await state(h);
  assert.deepEqual(st.trial, { total: 3, used: 0, remaining: 3, unknown: false });
  assert.equal(st.aiSource, "trial");
  assert.equal(st.loginRequired, false);

  const globalBefore = globalMissionRow()?.count ?? 0;
  const calls = fake.state.missionCalls;
  const r = await withAiMissions(() => start(h));
  assert.equal(fake.state.missionCalls, calls + 1, "the mission briefing was not asked of the AI");
  assert.equal(r.aiSource, "trial");
  assert.deepEqual(r.trial, { total: 3, used: 1, remaining: 2, unknown: false });
  assert.equal(trialRow(h)?.used, 1);
  assert.equal(globalMissionRow()?.count, globalBefore + 1, "the day's mission total");
  assert.deepEqual((await state(h)).trial, { total: 3, used: 1, remaining: 2, unknown: false });
});

test("a mission the AI fails to make does not use a trial mission", { skip: !enabled }, async () => {
  const h = await account();
  const globalBefore = globalMissionRow()?.count ?? 0;
  const r = await start(h);   // the fake refuses the briefing: built-in script
  assert.equal(r.aiSource, "builtin_ai_failed");
  assert.deepEqual(r.trial, { total: 3, used: 0, remaining: 3, unknown: false });
  assert.equal(trialRow(h)?.used ?? 0, 0, "the trial mission was not given back");
  assert.equal(globalMissionRow()?.count ?? 0, globalBefore);
  assert.match(fs.readFileSync(LOG, "latin1"), /u:dev_[0-9a-f]{4}(?![0-9a-f])/, "the log names the account only by a short id");
});

test("after 3 trial missions the next mission is made without AI (built-in script), and nothing more is counted", { skip: !enabled }, async () => {
  const h = await account();
  setTrialUsed(h, 3);
  const calls = fake.state.missionCalls;
  const r = await withAiMissions(() => start(h));
  assert.equal(r.aiSource, "builtin_trial_used");
  assert.equal(r.aiUsed, false);
  assert.deepEqual(r.trial, { total: 3, used: 3, remaining: 0, unknown: false });
  assert.equal(fake.state.missionCalls, calls, "the AI was asked after the trial ran out");
  assert.equal(trialRow(h).used, 3);
  assert.equal((await state(h)).aiSource, "builtin_trial_used");
});

test("three missions asked at once with one trial mission left: one gets it, the others are built in", { skip: !enabled }, async () => {
  const h = await account();
  setTrialUsed(h, 2);
  const all = await withAiMissions(() => Promise.all([start(h, "Terran", "taros_iv"), start(h, "Terran", "valkarion_sector"), start(h, "Terran", "earth_invasion")]));
  assert.deepEqual(all.map(r => r.aiSource).sort(), ["builtin_trial_used", "builtin_trial_used", "trial"]);
  assert.equal(trialRow(h).used, 3);
});

test("a player's own key uses no trial mission", { skip: !enabled }, async () => {
  const h = await account();
  const r = await start({ ...h, "X-AI-Provider": "gemini", "X-AI-Key": "fake-byok-key-T106", "X-AI-Quality": "low" });
  assert.equal(r.aiMode, "byok_header");
  assert.equal(r.aiSource, "builtin_ai_failed", "the fake Gemini fails, so the built-in script");
  assert.deepEqual(r.trial, { total: 3, used: 0, remaining: 3, unknown: false });
  assert.equal(trialRow(h)?.used ?? 0, 0);
  assert.ok(!fs.readFileSync(LOG, "latin1").includes("fake-byok-key-T106"), "the key is in the log");
});

// T132: the page sends 낮음 as X-AI-Quality none; the old low reads as high.
test("an account with trial missions left that asks for quality none (낮음) calls no AI and keeps its trial count", { skip: !enabled }, async () => {
  const h = await account();
  const chats = fake.state.chatCalls, calls = fake.state.missionCalls;
  const r = await withAiMissions(() => start({ ...h, "X-AI-Quality": "none" }));
  assert.equal(r.aiUsed, false);
  assert.equal(fake.state.chatCalls, chats, "quality none asked the server's AI");
  assert.equal(fake.state.missionCalls, calls);
  assert.deepEqual(r.trial, { total: 3, used: 0, remaining: 3, unknown: false });
  assert.equal(trialRow(h)?.used ?? 0, 0, "quality none used a trial mission");
  const p = await call(B, "POST", "/api/generate-turn-plan", { headers: { ...h, "X-AI-Quality": "none" }, body: { scenarioId: SCENARIO } });
  assert.equal(p.status, 200, p.text);
  assert.equal(fake.state.chatCalls, chats, "a world-situation plan under quality none asked the AI");
  // the old "low" from a page not yet updated is high: the trial mission is used
  const lo = await withAiMissions(() => start({ ...h, "X-AI-Quality": "low" }, "Terran", "valkarion_sector"));
  assert.equal(lo.aiSource, "trial");
  assert.equal(trialRow(h)?.used, 1);
});

test("at the day's mission cap missions are built in and no trial mission is used", { skip: !enabled }, async () => {
  const h = await account();
  const calls = fake.state.missionCalls;
  let row = globalMissionRow();
  if (!row) { row = { day: today(), usage_key: "mission:__global__", count: 0 }; fake.tables.get("ai_usage").push(row); }
  const saved = row.count;
  row.count = MISSION_LIMIT;   // as if other instances made them
  try {
    const r = await withAiMissions(() => start(h));
    assert.equal(r.aiSource, "builtin_daily_limit");
    assert.equal(fake.state.missionCalls, calls);
    assert.deepEqual(r.trial, { total: 3, used: 0, remaining: 3, unknown: false });
  } finally {
    row.count = saved;
  }
});

test("the trial counts survive a server restart", { skip: !enabled }, async () => {
  const h = await account();
  setTrialUsed(h, 2);
  await restartServer();
  assert.deepEqual((await state(h)).trial, { total: 3, used: 2, remaining: 1, unknown: false });
});

test("when the trial count cannot be read from the database no trial mission is given, and the log says so", { skip: !enabled }, async () => {
  const h = await account();
  for (const fn of ["get_trial_usage", "claim_trial", "refund_trial"]) fake.state.failRpc.add(fn);
  let r;
  try {
    r = await withAiMissions(() => start(h));
  } finally {
    fake.state.failRpc.clear();
  }
  assert.equal(r.aiSource, "builtin_unavailable");
  assert.equal(trialRow(h)?.used ?? 0, 0);
  // Only the ASCII part: on Windows the redirected console log is not UTF-8.
  assert.match(fs.readFileSync(LOG, "utf8"), /DB\(trial_usage\).*docs\/supabase_schema\.sql/);
});

// ---------------------------------------------------------------- T106 review: world-situation plans, outage, saving

const userRow = h => usageRows().find(r => r.usage_key === "u:" + userOf(h));
function setUsage(key, count) {
  let row = usageRows().find(r => r.usage_key === key);
  if (!row) { row = { day: today(), usage_key: key, count: 0 }; (fake.tables.get("ai_usage") || fake.tables.set("ai_usage", []).get("ai_usage")).push(row); }
  const saved = row.count;
  row.count = count;
  return () => { row.count = saved; };
}
// Asks for a world-situation plan; how many times the server's AI was called for it.
async function turnPlanCalls(h) {
  const before = fake.state.chatCalls;
  const r = await call(B, "POST", "/api/generate-turn-plan", { headers: h, body: { scenarioId: SCENARIO } });
  assert.equal(r.status, 200, r.text);
  return fake.state.chatCalls - before;
}

test("world-situation plans use the server's AI up to 25 a day per account, then the built-in plan", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  assert.equal(await turnPlanCalls(h), 1, "a plan with trial missions left asks the AI");
  const used = userRow(h).count;
  setUsage("u:" + userOf(h), 25);
  assert.equal(await turnPlanCalls(h), 0, "the AI was asked past the daily limit");
  assert.equal(userRow(h).count, 25, "a plan past the limit was counted");
  assert.ok(used >= 1);
});

test("world-situation plans of all accounts stop at the day's cap (1500)", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  const before = usageRows().find(r => r.usage_key === "turnplan:__global__")?.count ?? 0;
  assert.equal(await turnPlanCalls(h), 1);
  assert.equal(usageRows().find(r => r.usage_key === "turnplan:__global__").count, before + 1, "the day's plan total");
  const restore = setUsage("turnplan:__global__", 1500);
  try {
    assert.equal(await turnPlanCalls(h), 0, "the AI was asked past the day's cap");
  } finally {
    restore();
  }
});

test("many world-situation plans at once with one left under the day's cap: only one asks the AI (T111)", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  const restore = setUsage("turnplan:__global__", 1499);
  try {
    const before = fake.state.chatCalls;
    // T113: all six read 1499 before any adds its +1 (the fake holds the reads), so only the re-check on the
    // counts after the +1 keeps the other five from the AI.
    fake.state.usageReadBarrier = 6;
    const all = await Promise.all(Array.from({ length: 6 }, () => call(B, "POST", "/api/generate-turn-plan", { headers: h, body: { scenarioId: SCENARIO } })));
    for (const r of all) assert.equal(r.status, 200, r.text);
    assert.equal(fake.state.chatCalls - before, 1, "more plans than the cap allows asked the AI");
  } finally {
    restore();
  }
});

test("an account with no trial missions left gets no world-situation plan from the server's AI", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  setTrialUsed(h, 3);
  assert.equal(await turnPlanCalls(h), 0);
});

test("when the trial count cannot be read, no server AI at all: plans, previews, and the page sees unknown", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  setTrialUsed(h, 3);
  fake.state.failRpc.add("get_trial_usage");
  try {
    const st = await state(h);
    assert.equal(st.aiSource, "builtin_unavailable");
    assert.equal(st.trial.unknown, true);
    assert.equal(st.trial.remaining, 0, "an outage shows trial missions left");
    assert.equal(await turnPlanCalls(h), 0, "a plan asked the AI during the outage");
    const before = fake.state.chatCalls;
    const p = await call(B, "POST", "/api/preview-mission", { headers: h, body: { scenarioId: SCENARIO, nodeId: "outage_city", nodeName: "장애 도시", playerRace: "Terran", ownerFactionName: "적군" } });
    assert.equal(p.status, 200, p.text);
    assert.equal(fake.state.chatCalls, before, "a preview asked the AI during the outage");
  } finally {
    fake.state.failRpc.clear();
  }
});

test("a mission that fails after the AI's script (saving) gives the trial mission back", { skip: !enabled }, async () => {
  const h = await account();
  const calls = fake.state.missionCalls;
  fake.state.scripted = false;
  fake.state.failSavesAfterScript = true;
  let r;
  try {
    r = await withAiMissions(() => call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } }));
  } finally {
    fake.state.failSavesAfterScript = false;
  }
  assert.notEqual(r.status, 200, "the save did not fail: " + r.text.slice(0, 200));
  assert.equal(fake.state.missionCalls, calls + 1, "the AI did not write the script, so nothing was tested");
  // The claim is given back when the response is disposed, just after the error answer went out.
  for (let i = 0; i < 40 && (trialRow(h)?.used ?? 0) !== 0; i++) await new Promise(res => setTimeout(res, 50));
  assert.equal(trialRow(h)?.used ?? 0, 0, "the trial mission was used by a mission that was never saved");
});

// ---------------------------------------------------------------- region preview limits (T002, T106)

let previewSeq = 0;
// A different city each time unless a body is reused on purpose.
const previewBody = () => ({ scenarioId: SCENARIO, nodeId: "test_city_" + (++previewSeq), nodeName: "시험 도시 " + previewSeq, playerRace: "Terran", ownerFactionName: "적군" });
const previewRow = h => usageRows().find(r => r.usage_key === "preview:u:" + userOf(h));

async function preview(h, body) {
  const r = await call(B, "POST", "/api/preview-mission", { headers: h, body });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

test("a region preview calls the AI once, then answers from the server's memory", { skip: !enabled }, async () => {
  await restartServer(); // empty cache and per-minute counters
  const g = await account();
  const body = previewBody();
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

  assert.equal(previewRow(g)?.count, 1, "previews are counted under their own key");
  assert.equal(trialRow(g)?.used ?? 0, 0, "previews do not use a trial mission");
});

test("more than the per-minute limit falls back to the template, without an error", { skip: !enabled }, async () => {
  await restartServer();
  const g = await account();
  const results = [];
  for (let i = 0; i < PER_MINUTE + 2; i++) results.push(await preview(g, previewBody()));
  assert.deepEqual(results.map(r => r.usedAi), [...Array(PER_MINUTE).fill(true), false, false]);
  assert.match(results[PER_MINUTE].message, /1분에 5회/);
  // With usedAi false the screen shows its own template text, as when no AI is set up.
  assert.equal(results[PER_MINUTE].overview, null);
  assert.equal(previewRow(g).count, PER_MINUTE, "blocked previews are not counted");
});

test("at the daily preview limit the template is used and nothing more is counted", { skip: !enabled }, async () => {
  await restartServer();
  const g = await account();
  await preview(g, previewBody());
  const row = previewRow(g);
  row.count = PREVIEW_USER_LIMIT;
  const calls = fake.state.aiCalls;
  const r = await preview(g, previewBody());
  assert.equal(r.usedAi, false);
  assert.match(r.message, new RegExp(`한도\\(${PREVIEW_USER_LIMIT}회\\)`));
  assert.equal(row.count, PREVIEW_USER_LIMIT);
  assert.equal(fake.state.aiCalls, calls);
});

test("previews use the AI only while trial missions are left; online guests get the template", { skip: !enabled }, async () => {
  await restartServer();
  const calls = fake.state.aiCalls;
  const used = await account();
  setTrialUsed(used, 3);
  assert.equal((await preview(used, previewBody())).usedAi, false);
  assert.equal((await preview(guest(), previewBody())).usedAi, false);
  assert.equal(fake.state.aiCalls, calls, "the AI wrote a preview nobody may get");
  assert.equal((await preview(await account(), previewBody())).usedAi, true);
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
