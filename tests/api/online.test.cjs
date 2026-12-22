// Online mode (Cloud Run): identity and isolation rules that keep players' campaigns apart.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call, newGuestId, looksLikeScx } = require("../helpers/api.cjs");

const B = baseUrl("SCI_ONLINE_BASE");
const WS = process.env.SCI_ONLINE_WS;
const SCENARIO = "taros_iv";
const guestA = { "X-Guest-Id": newGuestId() };
const guestB = { "X-Guest-Id": newGuestId() };

test("health reports online mode", async () => {
  const r = await call(B, "GET", "/health");
  assert.equal(r.json.onlineMode, true);
});

test("X-User-Id cannot impersonate an account online", async () => {
  const r = await call(B, "GET", "/api/auth/me", { headers: { "X-User-Id": "victim" } });
  assert.equal(r.status, 200);
  assert.notEqual(r.json.user.userId, "victim");
  assert.equal(r.json.authenticated, false);
});

test("a malformed guest id is not accepted", async () => {
  for (const bad of ["../../etc", "local", "ABCDEF", "g".repeat(32)]) {
    const r = await call(B, "GET", "/api/auth/me", { headers: { "X-Guest-Id": bad } });
    assert.match(r.json.user.userId, /^guest-anon-/, bad);
  }
});

test("a valid guest id maps to its own guest account", async () => {
  const r = await call(B, "GET", "/api/auth/me", { headers: guestA });
  assert.equal(r.json.user.userId, "guest-" + guestA["X-Guest-Id"]);
  assert.equal(r.json.user.provider, "guest");
});

test("saving without any identity is refused", async () => {
  const r = await call(B, "POST", "/api/start-campaign", { body: { scenarioId: SCENARIO, race: "Zerg" } });
  assert.equal(r.status, 401);
});

let missionA = null;

test("guests keep separate campaigns", async () => {
  const start = await call(B, "POST", "/api/start-campaign", { headers: guestA, body: { scenarioId: SCENARIO, race: "Zerg", missionLimit: 10 } });
  assert.equal(start.status, 200, start.text);
  assert.equal(start.json.aiUsed, false, "tests must never call a real AI");
  missionA = start.json;

  const a = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: guestA });
  assert.equal(a.json.hasProgress, true);
  const b = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: guestB });
  assert.equal(b.json.hasProgress, false, "guest B sees guest A's campaign");
});

test("a mission file downloads only for its owner", async () => {
  const own = await call(B, "GET", missionA.downloadUrl, { headers: guestA, raw: true });
  assert.equal(own.status, 200);
  assert.ok(looksLikeScx(own.bytes));
  const other = await call(B, "GET", missionA.downloadUrl, { headers: guestB, raw: true });
  assert.equal(other.status, 404, "guest B downloaded guest A's mission");
  const none = await call(B, "GET", missionA.downloadUrl, { raw: true });
  assert.equal(none.status, 404);
});

test("legacy state stays per player online", async () => {
  const r = await call(B, "POST", "/api/scenario-settings", { headers: guestA, body: { scenarioId: SCENARIO, enableVoice: true } });
  assert.equal(r.status, 200, r.text);
  assert.ok(!fs.existsSync(path.join(WS, "campaign", "campaign_state.json")), "wrote the shared single-player state file");
  const st = await call(B, "GET", "/api/state", { headers: guestB });
  assert.deepEqual(st.json.state, {}, "guest B sees someone else's legacy state");
});

test("developer AI endpoints are blocked online", async () => {
  for (const p of ["/api/test-ai", "/api/list-ai-models"]) {
    const r = await call(B, "POST", p, { headers: guestA, body: {} });
    assert.equal(r.status, 403, p);
  }
});

test("remote shutdown is blocked online", async () => {
  const r = await call(B, "POST", "/api/shutdown", { headers: guestA, body: {} });
  assert.equal(r.status, 403);
});
