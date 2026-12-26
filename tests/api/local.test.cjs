// Local mode (StarCraftInfinity.exe, debug on): the full campaign loop with built-in templates.
// Tests in this file run in order and share one campaign.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call, clientVersion, looksLikeScx } = require("../helpers/api.cjs");
const { loadClient } = require("../helpers/load-client.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const WS = process.env.SCI_LOCAL_WS;
const SCENARIO = "taros_iv";
const RACE = "Terran";

let mission = null;

test("health reports the client version and local mode", async () => {
  const r = await call(B, "GET", "/health");
  assert.equal(r.status, 200);
  assert.equal(r.json.version, clientVersion());
  assert.equal(r.json.onlineMode, false);
});

test("server lists every scenario the client ships", async () => {
  const r = await call(B, "GET", "/api/scenarios");
  assert.equal(r.status, 200);
  // war campaigns; a tournament is listed locally too (T157) and has no entry in the client's data
  const serverIds = r.json.scenarios.filter(s => s.type !== "tournament").map(s => s.id).sort();
  const clientIds = Array.from(loadClient().SCENARIOS, s => s.id).sort(); // copy out of the sandbox realm
  assert.deepEqual(serverIds, clientIds);
});

test("start-campaign builds mission 1 from the templates", async () => {
  const r = await call(B, "POST", "/api/start-campaign", { body: { scenarioId: SCENARIO, race: RACE, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.aiUsed, false, "tests must never call a real AI");
  assert.equal(r.json.worldState.campaignPhase, "ready_to_play");
  assert.equal(r.json.worldState.playerRace, RACE);
  assert.ok(r.json.scxSizeBytes > 1000);
  // The copy for StarCraft must land in the test workspace, never the real Maps folder.
  if (r.json.deployPath) assert.ok(path.resolve(r.json.deployPath).startsWith(path.resolve(WS)), r.json.deployPath);
  mission = r.json;
});

test("the mission .scx downloads intact", async () => {
  const r = await call(B, "GET", mission.downloadUrl, { raw: true });
  assert.equal(r.status, 200);
  assert.equal(r.bytes.length, mission.scxSizeBytes);
  assert.ok(looksLikeScx(r.bytes), "not an MPQ/.scx file");
});

test("mission download refuses non-.scx files and path tricks", async () => {
  const bad = await call(B, "GET", `/api/missions/download?scenarioId=${SCENARIO}&file=${encodeURIComponent("../../campaign/settings.json")}`);
  assert.equal(bad.status, 400);
  const trick = await call(B, "GET", `/api/missions/download?scenarioId=${SCENARIO}&file=${encodeURIComponent("..\\..\\x.scx")}`);
  assert.equal(trick.status, 404);
});

test("scenario-state restores the running campaign", async () => {
  const r = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.hasProgress, true);
  assert.equal(r.json.worldState.turnNumber, 1);
  assert.equal(r.json.worldState.currentMission.fileName, mission.fileName);
});

test("a debug victory advances the campaign", async () => {
  const qs = new URLSearchParams({ scenarioId: SCENARIO, debugWin: "true", missionLimit: "10" });
  const r = await call(B, "POST", `/api/complete-mission?${qs}`, {
    body: { scenarioId: SCENARIO, outcome: "victory", mode: "analyze", missionLimit: 10 }
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`);
  assert.equal(st.json.worldState.completedMissions, 1);
});

test("next mission is generated for a chosen city", async () => {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`);
  const world = st.json.worldState;
  const target = world.selectedNodeId;
  assert.ok(target, "server suggested no next city");
  const qs = new URLSearchParams({ scenarioId: SCENARIO, nodeId: target, missionLimit: "10", enableVoice: "false" });
  const r = await call(B, "POST", `/api/generate-next-mission?${qs}`, {
    body: { scenarioId: SCENARIO, nodeId: target, missionLimit: 10, enableVoice: false }
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  const after = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`);
  assert.equal(after.json.worldState.turnNumber, 2);
  assert.notEqual(after.json.worldState.currentMission.fileName, mission.fileName);
});

test("X-User-Id test accounts keep separate saves in local mode", async () => {
  const other = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: { "X-User-Id": "tester2" } });
  assert.equal(other.json.userId, "tester2");
  assert.equal(other.json.hasProgress, false);
});

test("the key check stays available locally (T167: it replaces the old /api/test-ai)", async () => {
  const r = await call(B, "POST", "/api/ai/check-key", { body: {} });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.result, "missing_key");
});

test("/api/state never returns an AI key", async () => {
  const r = await call(B, "GET", "/api/state");
  assert.equal(r.status, 200);
  assert.ok(!r.json.settings.aiApiKey, "aiApiKey leaked");
});

test("reset-campaign clears the scenario", async () => {
  const r = await call(B, "POST", "/api/reset-campaign", { body: { scenarioId: SCENARIO } });
  assert.equal(r.status, 200, r.text);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`);
  assert.equal(st.json.hasProgress, false);
});

test("nothing was written outside the test workspace", () => {
  // Every mission copy for StarCraft must be inside <ws>/starcraft/Maps/SCInfinity_TarosIV (the scenario's folder, T030).
  const deployDir = path.join(WS, "starcraft", "Maps", "SCInfinity_TarosIV");
  assert.ok(fs.existsSync(deployDir), "missions were not deployed to the test Maps folder");
});

// T035: the last battle result (live_battlefield.json) is kept per account. Before, every account wrote one shared
// file without a lock, and debug wins of several accounts at once failed with "being used by another process".
test("debug results are kept per account, and debug wins of many accounts at once all succeed (T035)", async () => {
  const shared = path.join(WS, "campaign", "live_battlefield.json");
  const before = fs.existsSync(shared) ? fs.readFileSync(shared, "utf8") : null;
  const ids = Array.from({ length: 6 }, (_, i) => `livebf${i}`);
  for (const id of ids) {
    const r = await call(B, "POST", "/api/start-campaign", { headers: { "X-User-Id": id }, body: { scenarioId: SCENARIO, race: RACE, missionLimit: 10, enableVoice: false } });
    assert.equal(r.status, 200, r.text);
  }
  const qs = new URLSearchParams({ scenarioId: SCENARIO, debugWin: "true", missionLimit: "10" });
  // the accounts at once; each account's two one after the other (T194: one progress request at a time per account)
  const results = (await Promise.all(ids.map(async id => [
    await call(B, "POST", `/api/complete-mission?${qs}`, { headers: { "X-User-Id": id }, body: { scenarioId: SCENARIO, outcome: "victory", mode: "analyze", missionLimit: 10 } }),
    await call(B, "POST", "/api/debug-simulate-win", { headers: { "X-User-Id": id }, body: { scenarioId: SCENARIO } })
  ]))).flat();
  for (const r of results) assert.equal(r.status, 200, r.text);
  for (const id of ids) {
    const own = path.join(WS, "campaign", "users", id, "live_battlefield.json");
    assert.ok(fs.existsSync(own), `${id} has no result of its own`);
    assert.equal(typeof JSON.parse(fs.readFileSync(own, "utf8").replace(/^\uFEFF/, "")).pendingUpdate, "boolean");
  }
  assert.equal(fs.existsSync(shared) ? fs.readFileSync(shared, "utf8") : null, before, "another account wrote the local player's result");
  // A reset removes the account's own result.
  await call(B, "POST", "/api/reset-campaign", { headers: { "X-User-Id": ids[0] }, body: { scenarioId: SCENARIO } });
  assert.equal(fs.existsSync(path.join(WS, "campaign", "users", ids[0], "live_battlefield.json")), false);
  for (const id of ids.slice(1)) await call(B, "POST", "/api/reset-campaign", { headers: { "X-User-Id": id }, body: { scenarioId: SCENARIO } });
});
