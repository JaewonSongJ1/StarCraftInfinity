// Online mode with Supabase (T003, T004; T163 the server's AI: 10 missions a day and a daily budget): runs its own online server against an in-memory fake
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
    // T194: one user's requests run one at a time per server instance; these tests send one account's missions at once to
    // check what must hold across instances (the day's AI count), so the server runs as if each landed on its own instance
    SCX_TEST_NO_REQUEST_GATE: "1",
    // Server-managed AI is "on" so the day's missions, the budget and the daily caps apply. Its address is the fake, which answers
    // region previews (and mission briefings while fake.state.aiMissions is on) and refuses everything else.
    // A player's own Gemini key goes to the fake too (SCI_GEMINI_BASE_URL), never to Google.
    SERVER_AI_PROVIDER: "ollama", SERVER_AI_BASE_URL: fake.url + "/ai",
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

// ---------------------------------------------------------------- the server's AI: 10 missions a day, budget (T163)

// The counts belong to the day in Korea (UTC+9).
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const usageRows = () => (fake.tables.get("ai_usage") || []).filter(r => r.day === today());
const count = key => usageRows().find(r => r.usage_key === key)?.count ?? 0;
const missionsUsed = h => count("mission:u:" + userOf(h)) - count("mission_back:u:" + userOf(h));
function setUsage(key, n) {
  let row = usageRows().find(r => r.usage_key === key);
  if (!row) { row = { day: today(), usage_key: key, count: 0 }; (fake.tables.get("ai_usage") || fake.tables.set("ai_usage", []).get("ai_usage")).push(row); }
  const saved = row.count;
  row.count = n;
  return () => { row.count = saved; };
}
const setMissionsUsed = (h, n) => { setUsage("mission_back:u:" + userOf(h), 0); return setUsage("mission:u:" + userOf(h), n); };
const serverAi = (limit, used, extra = {}) => ({ available: true, dailyLimit: limit, usedToday: used, remaining: limit - used, budgetExhausted: false, unknown: false, ...extra });

async function state(h) {
  const r = await call(B, "GET", "/api/state", { headers: h });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function restartServer(extraEnv = {}) {
  const exited = new Promise(r => proc.once("exit", r));
  proc.kill();
  await exited;
  await startServer(extraEnv);
}

// Runs fn with the fake AI writing mission briefings (it refuses them otherwise).
async function withAiMissions(fn) {
  fake.state.aiMissions = true;
  try { return await fn(); } finally { fake.state.aiMissions = false; }
}

// T167: a world-situation plan outside a mission request is now made only by the war room's scenario-state when the
// saved campaign has none (the separate /api/generate-turn-plan is gone), so the tests take the saved plan out first.
function dropTurnPlan(h) {
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === userOf(h) && x.scenario_id === SCENARIO);
  assert.ok(row, "no saved campaign");
  const asText = typeof row.world_state_json === "string";
  const w = asText ? JSON.parse(row.world_state_json) : row.world_state_json;
  for (const k of ["currentTurnPlan", "CurrentTurnPlan"]) if (k in w) w[k] = null;
  row.world_state_json = asText ? JSON.stringify(w) : w;
}
const askTurnPlan = (h, extra = {}) => call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: { ...h, ...extra } });
// Asks for a world-situation plan; how many times the server's AI was called for it.
async function turnPlanCalls(h) {
  dropTurnPlan(h);
  const before = fake.state.chatCalls;
  const r = await askTurnPlan(h);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.worldState.currentTurnPlan, "no plan was made");
  return fake.state.chatCalls - before;
}

test("a guest online gets 401 login_required for missions and no server AI", { skip: !enabled }, async () => {
  const g = guest();
  const r = await call(B, "POST", "/api/start-campaign", { headers: g, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 401);
  assert.equal(r.json.error, "login_required");
  const st = await state(g);
  assert.equal(st.loginRequired, true);
  assert.equal(st.trial, undefined, "the trial is gone");
  assert.equal(st.ai.serverAi.available, false);
  assert.equal(st.aiSource, "builtin_login_required");
});

test("an account has 10 AI missions a day; each mission the AI makes uses one, counted by the Korean date", { skip: !enabled }, async () => {
  const h = await account();
  const st = await state(h);
  assert.deepEqual(st.ai.serverAi, serverAi(10, 0));
  assert.equal(st.aiSource, "server");
  assert.equal(st.ai.aiQuality, "low");

  const calls = fake.state.missionCalls, cost = count("cost:mission");
  const r = await withAiMissions(() => start(h));
  assert.equal(fake.state.missionCalls, calls + 1, "the mission briefing was not asked of the AI");
  assert.equal(r.aiSource, "server");
  assert.deepEqual(r.serverAi, serverAi(10, 1));
  assert.equal(r.trial, undefined);
  assert.equal(missionsUsed(h), 1, "the day's count, under today's Korean date");
  assert.equal(count("cost:mission"), cost + 1, "the call is counted into the day's spending");
  assert.deepEqual((await state(h)).ai.serverAi, serverAi(10, 1));
});

test("a mission the AI fails to make does not use one of the day's missions", { skip: !enabled }, async () => {
  const h = await account();
  const r = await start(h);   // the fake refuses the briefing: built-in script
  assert.equal(r.aiSource, "builtin_ai_failed");
  assert.deepEqual(r.serverAi, serverAi(10, 0));
  assert.equal(missionsUsed(h), 0, "the mission was not given back");
  assert.match(fs.readFileSync(LOG, "latin1"), /u:dev_[0-9a-f]{4}(?![0-9a-f])/, "the log names the account only by a short id");
});

test("after 10 missions the next one is made without AI, with the reason, and nothing more is counted", { skip: !enabled }, async () => {
  const h = await account();
  setMissionsUsed(h, 10);
  const calls = fake.state.missionCalls;
  const r = await withAiMissions(() => start(h));
  assert.equal(r.aiSource, "builtin_daily_limit");
  assert.equal(r.aiUsed, false);
  assert.equal(r.aiQuotaExceeded, true);
  assert.match(r.aiNotice, /10/);
  assert.deepEqual(r.serverAi, serverAi(10, 10));
  assert.equal(fake.state.missionCalls, calls, "the AI was asked after the day's missions ran out");
  assert.equal(missionsUsed(h), 10);
  assert.equal((await state(h)).aiSource, "builtin_daily_limit");
});

test("three missions asked at once with one of the day's missions left: one gets it, the others are built in", { skip: !enabled }, async () => {
  const h = await account();
  setMissionsUsed(h, 9);
  // all three read the counts before any adds its +1 (the fake holds the reads)
  fake.state.usageReadBarrier = 3;
  const all = await withAiMissions(() => Promise.all([start(h, "Terran", "taros_iv"), start(h, "Terran", "valkarion_sector"), start(h, "Terran", "earth_invasion")]));
  assert.deepEqual(all.map(r => r.aiSource).sort(), ["builtin_daily_limit", "builtin_daily_limit", "server"]);
  assert.equal(missionsUsed(h), 10);
});

// T167 (T163 review): the given-back count must be read BEFORE the +1. Read after it, a request can count a later
// request's give-back as its own room: with 9 used, three at once take 10, 11 and 12; the third gives back, and the
// two reads held until then see 1 given back, so 10 and 11 both pass (11 in use). The fake holds the first two
// lone given-back reads until a give-back comes, which makes that overlap happen whenever the order is wrong.
test("missions at once never pass the day's limit, even when a give-back lands between another's +1 and its read", { skip: !enabled }, async () => {
  const h = await account();
  setMissionsUsed(h, 9);
  fake.state.holdBackReads = 2;
  try {
    const all = await withAiMissions(() => Promise.all([start(h, "Terran", "taros_iv"), start(h, "Terran", "valkarion_sector"), start(h, "Terran", "earth_invasion")]));
    assert.deepEqual(all.map(r => r.aiSource).sort(), ["builtin_daily_limit", "builtin_daily_limit", "server"]);
    assert.equal(missionsUsed(h), 10, "more than the day's limit in use");
  } finally {
    fake.state.holdBackReads = 0;
  }
});

test("the day's limit follows SERVER_AI_USER_DAILY_MISSIONS", { skip: !enabled }, async () => {
  await restartServer({ SERVER_AI_USER_DAILY_MISSIONS: "2" });
  try {
    const h = await account();
    assert.deepEqual((await state(h)).ai.serverAi, serverAi(2, 0));
    setMissionsUsed(h, 2);
    assert.equal((await withAiMissions(() => start(h))).aiSource, "builtin_daily_limit");
  } finally {
    await restartServer();
  }
});

test("low uses the server's AI even with the player's own key; high uses the key; high without a key is low", { skip: !enabled }, async () => {
  const h = await account();
  const KEYED = { ...h, "X-AI-Provider": "gemini", "X-AI-Key": "fake-byok-key-T163" };
  const lo = await withAiMissions(() => start({ ...KEYED, "X-AI-Quality": "low" }));
  assert.equal(lo.aiSource, "server");
  assert.equal(missionsUsed(h), 1);

  const hi = await start({ ...KEYED, "X-AI-Quality": "high" }, "Terran", "valkarion_sector");
  assert.equal(hi.aiMode, "byok_header");
  assert.equal(hi.aiSource, "builtin_ai_failed", "the fake Gemini fails, so the built-in script");
  assert.deepEqual(hi.serverAi, serverAi(10, 1), "the player's own key uses none of the day's missions");

  const noKey = await withAiMissions(() => start({ ...h, "X-AI-Quality": "high" }, "Terran", "earth_invasion"));
  assert.equal(noKey.aiSource, "server", "high without a key online is low");
  assert.equal(missionsUsed(h), 2);
  assert.ok(!fs.readFileSync(LOG, "latin1").includes("fake-byok-key-T163"), "the key is in the log");
});

test("quality none calls no AI and counts nothing", { skip: !enabled }, async () => {
  const h = await account();
  const chats = fake.state.chatCalls, calls = fake.state.missionCalls;
  const r = await withAiMissions(() => start({ ...h, "X-AI-Quality": "none" }));
  assert.equal(r.aiUsed, false);
  assert.equal(r.aiSource, "builtin_quality_none");
  assert.equal(fake.state.chatCalls, chats, "quality none asked the server's AI");
  assert.equal(fake.state.missionCalls, calls);
  assert.equal(missionsUsed(h), 0);
  dropTurnPlan(h);
  const p = await askTurnPlan(h, { "X-AI-Quality": "none" });
  assert.equal(p.status, 200, p.text);
  assert.equal(fake.state.chatCalls, chats, "a world-situation plan under quality none asked the AI");
});

test("when the day's budget is spent, no server AI: the mission is built in with the reason and the page sees it", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  const restore = setUsage("cost:mission", 1100);   // 1,100 calls at about 12 won pass 10,000 won
  try {
    const st = await state(h);
    assert.equal(st.ai.serverAi.budgetExhausted, true);
    assert.equal(st.aiSource, "builtin_budget");
    const chats = fake.state.chatCalls, calls = fake.state.missionCalls;
    const r = await withAiMissions(() => start(h, "Zerg"));
    assert.equal(r.aiSource, "builtin_budget");
    assert.equal(r.aiQuotaExceeded, true);
    assert.match(r.aiNotice, /한국 시간 0시/);
    assert.equal(fake.state.missionCalls, calls);
    assert.equal(missionsUsed(h), 0);
    assert.equal(await turnPlanCalls(h), 0, "a plan asked the AI past the budget");
    const p = await call(B, "POST", "/api/preview-mission", { headers: h, body: { scenarioId: SCENARIO, nodeId: "budget_city", nodeName: "예산 도시", playerRace: "Terran", ownerFactionName: "적군" } });
    assert.equal(p.status, 200, p.text);
    assert.equal(fake.state.chatCalls, chats, "the AI was asked past the budget");
  } finally {
    restore();
  }
});

test("a call that would pass the budget is not sent, even after the mission was allowed (SERVER_AI_DAILY_BUDGET_KRW)", { skip: !enabled }, async () => {
  // 40 won, from nothing spent: a mission start asks for the world situation (about 10.4 won) and the briefing (about
  // 12.0 won); the second start still passes the first check, its world situation fits, its briefing does not.
  await restartServer({ SERVER_AI_DAILY_BUDGET_KRW: "40" });
  const restores = ["cost:mission", "cost:turnplan", "cost:preview"].map(k => setUsage(k, 0));
  try {
    const h = await account();
    const calls = fake.state.missionCalls;
    const r = await withAiMissions(() => start(h));
    assert.equal(r.aiSource, "server");
    assert.equal(count("cost:mission"), 1);
    assert.equal(count("cost:turnplan"), 1);
    const again = await withAiMissions(() => start(h, "Zerg"));
    assert.equal(again.aiSource, "builtin_budget");
    assert.equal(again.serverAi.budgetExhausted, true);
    assert.equal(fake.state.missionCalls, calls + 1, "a call past the budget went out");
    assert.equal(count("cost:mission"), 1, "a call that was not sent was counted");
    assert.equal(missionsUsed(h), 1, "the refused mission was not given back");
  } finally {
    restores.forEach(f => f());
    await restartServer();
  }
});

test("when the counts cannot be read from the database, no server AI at all: missions, plans, previews; the page sees unknown", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  fake.state.failRpc.add("get_ai_usage");
  fake.state.failRpc.add("increment_ai_usage");
  try {
    const st = await state(h);
    assert.equal(st.aiSource, "builtin_unavailable");
    assert.equal(st.ai.serverAi.unknown, true);
    assert.equal(st.ai.serverAi.remaining, 0, "an outage shows missions left");
    const chats = fake.state.chatCalls, calls = fake.state.missionCalls;
    const r = await withAiMissions(() => start(h, "Zerg"));
    assert.equal(r.aiSource, "builtin_unavailable");
    assert.equal(fake.state.missionCalls, calls);
    assert.equal(await turnPlanCalls(h), 0, "a plan asked the AI during the outage");
    const p = await call(B, "POST", "/api/preview-mission", { headers: h, body: { scenarioId: SCENARIO, nodeId: "outage_city", nodeName: "장애 도시", playerRace: "Terran", ownerFactionName: "적군" } });
    assert.equal(p.status, 200, p.text);
    assert.equal(fake.state.chatCalls, chats, "the AI was asked during the outage");
  } finally {
    fake.state.failRpc.clear();
  }
  // Only the ASCII part: on Windows the redirected console log is not UTF-8.
  assert.match(fs.readFileSync(LOG, "utf8"), /DB\(ai_usage\).*docs\/supabase_schema\.sql/);
});

test("when only the spending cannot be written, the call is not sent and the mission is given back", { skip: !enabled }, async () => {
  const h = await account();
  const calls = fake.state.missionCalls;
  // the claim's +1 goes through, then the spending's +1 fails
  let n = 0;
  const realIncrement = fake.rpc.get("increment_ai_usage");
  fake.rpc.set("increment_ai_usage", args => {
    if (args.p_keys.some(k => k.startsWith("cost:"))) throw new Error("down");
    n++;
    return realIncrement(args);
  });
  let r;
  try {
    r = await withAiMissions(() => start(h));
  } finally {
    fake.rpc.set("increment_ai_usage", realIncrement);
  }
  assert.equal(r.aiSource, "builtin_unavailable");
  assert.equal(fake.state.missionCalls, calls, "a call went out without its spending counted");
  assert.equal(missionsUsed(h), 0);
  assert.ok(n >= 2, "the claim and its give-back were counted");
});

test("the day's counts survive a server restart", { skip: !enabled }, async () => {
  const h = await account();
  setMissionsUsed(h, 4);
  await restartServer();
  assert.deepEqual((await state(h)).ai.serverAi, serverAi(10, 4));
});

test("world-situation plans use the server's AI up to 30 a day per account, then the built-in plan", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  const cost = count("cost:turnplan");
  assert.equal(await turnPlanCalls(h), 1, "a plan asks the AI");
  assert.equal(count("cost:turnplan"), cost + 1, "the plan's call is counted into the day's spending");
  setUsage("turnplan:u:" + userOf(h), 30);
  assert.equal(await turnPlanCalls(h), 0, "the AI was asked past the daily limit");
  setMissionsUsed(h, 10);
  setUsage("turnplan:u:" + userOf(h), 0);
  assert.equal(await turnPlanCalls(h), 1, "plans do not stop with the day's missions");
});

test("many world-situation plans at once with one left under the account's limit: only one asks the AI (T111)", { skip: !enabled }, async () => {
  const h = await account();
  await start(h);
  setUsage("turnplan:u:" + userOf(h), 29);
  const before = fake.state.chatCalls;
  fake.state.usageReadBarrier = 6;
  dropTurnPlan(h);
  const all = await Promise.all(Array.from({ length: 6 }, () => askTurnPlan(h)));
  for (const r of all) assert.equal(r.status, 200, r.text);
  assert.equal(fake.state.chatCalls - before, 1, "more plans than the limit allows asked the AI");
});

test("a mission that fails after the AI's script (saving) gives the day's mission back", { skip: !enabled }, async () => {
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
  for (let i = 0; i < 40 && missionsUsed(h) !== 0; i++) await new Promise(res => setTimeout(res, 50));
  assert.equal(missionsUsed(h), 0, "a mission that was never saved used one of the day's missions");
});

// ---------------------------------------------------------------- region preview limits (T002, T163)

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
  const calls = fake.state.aiCalls, cost = count("cost:preview");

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
  assert.equal(count("cost:preview"), cost + 1, "the preview's call is counted into the day's spending");
  assert.equal(missionsUsed(g), 0, "previews use none of the day's missions");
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

test("previews: online guests get the template; an account keeps them after its day's missions", { skip: !enabled }, async () => {
  await restartServer();
  const calls = fake.state.aiCalls;
  assert.equal((await preview(guest(), previewBody())).usedAi, false);
  assert.equal(fake.state.aiCalls, calls, "the AI wrote a preview for a guest");
  const used = await account();
  setMissionsUsed(used, 10);
  assert.equal((await preview(used, previewBody())).usedAi, true);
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

// T163: the server's AI counts belong to the day in Korea: a new day starts at 0:00 Korean time (15:00 UTC).
test("the day of the server's AI counts is the Korean date; each call's price in won (T163)", { skip: !enabled }, () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync("dotnet", [SCXTOOL, "ai-day", "2026-12-25T14:59:59Z,2026-12-25T15:00:00Z,2026-12-31T23:00:00Z"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const [days, prices] = r.stdout.trim().split(/\r?\n/).slice(-2);
  assert.equal(days, "2026-12-25,2026-12-26,2027-01-01");
  // T167: the cost of a call that writes its whole output cap (docs/DEPLOY_GUIDE.md)
  assert.equal(prices, "mission=12.04,turnplan=10.36,preview=2.45");
});
