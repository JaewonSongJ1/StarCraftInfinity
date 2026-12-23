// Online mode (Cloud Run): identity and isolation rules that keep players' campaigns apart.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call, newGuestId, login, looksLikeScx } = require("../helpers/api.cjs");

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

// T106 (the user 2026-12-24): online only accounts play. A guest gets 401 login_required for every request that
// makes a mission, and /api/state says so.
test("a guest is asked to log in before a mission is made", async () => {
  for (const [p, body] of [["/api/start-campaign", { scenarioId: SCENARIO, race: "Zerg" }], ["/api/switch-race", { scenarioId: SCENARIO, race: "Zerg" }],
    ["/api/generate-next-mission", { scenarioId: SCENARIO }]]) {
    const r = await call(B, "POST", p, { headers: guestA, body });
    assert.equal(r.status, 401, p);
    assert.equal(r.json.error, "login_required", p);
  }
  const st = await call(B, "GET", "/api/state", { headers: guestA });
  assert.equal(st.json.loginRequired, true);
  assert.equal(st.json.trial, null, "no trial count without an account (and no server AI here)");
});

let missionA = null, userA, userB;

test("accounts keep separate campaigns", async () => {
  userA = await login(B);
  userB = await login(B);
  const st = await call(B, "GET", "/api/state", { headers: userA.headers });
  assert.equal(st.json.loginRequired, false);
  assert.equal(st.json.aiSource, "builtin", "no AI set up on this test server");
  const start = await call(B, "POST", "/api/start-campaign", { headers: userA.headers, body: { scenarioId: SCENARIO, race: "Zerg", missionLimit: 10 } });
  assert.equal(start.status, 200, start.text);
  assert.equal(start.json.aiUsed, false, "tests must never call a real AI");
  assert.equal(start.json.aiSource, "builtin");
  missionA = start.json;

  const a = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: userA.headers });
  assert.equal(a.json.hasProgress, true);
  const b = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: userB.headers });
  assert.equal(b.json.hasProgress, false, "account B sees account A's campaign");
});

test("a mission file downloads only for its owner", async () => {
  const own = await call(B, "GET", missionA.downloadUrl, { headers: userA.headers, raw: true });
  assert.equal(own.status, 200);
  assert.ok(looksLikeScx(own.bytes));
  const other = await call(B, "GET", missionA.downloadUrl, { headers: userB.headers, raw: true });
  assert.equal(other.status, 404, "account B downloaded account A's mission");
  const guest = await call(B, "GET", missionA.downloadUrl, { headers: guestB, raw: true });
  assert.equal(guest.status, 404, "a guest downloaded account A's mission");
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

// ---------------------------------------------------------------- T014: no shared output/ file

// .scx files are written uncompressed, so the CHK sections can be read straight from the bytes.
function chkSection(buf, tag, accept) {
  for (let i = buf.indexOf(tag); i >= 0; i = buf.indexOf(tag, i + 1)) {
    const len = buf.readUInt32LE(i + 4);
    if (i + 8 + len <= buf.length && accept(len)) return buf.subarray(i + 8, i + 8 + len);
  }
  return null;
}

// Clock label ("7시" ...) of player 1's start location in a mission file.
function humanStartClock(buf) {
  const dim = chkSection(buf, "DIM ", len => len === 4);
  const units = chkSection(buf, "UNIT", len => len > 0 && len % 36 === 0);
  assert.ok(dim && units, "DIM/UNIT sections not found");
  const midX = dim.readUInt16LE(0) * 16, midY = dim.readUInt16LE(2) * 16;
  for (let o = 0; o < units.length; o += 36) {
    if (units.readUInt16LE(o + 8) !== 214 || units[o + 16] !== 0) continue;
    const x = units.readUInt16LE(o + 4), y = units.readUInt16LE(o + 6);
    return x < midX ? (y < midY ? "11시" : "7시") : (y < midY ? "1시" : "5시");
  }
  assert.fail("no start location for player 1");
}

test("players starting the same mission at the same moment each get their own file", async () => {
  // Same scenario, race and mission number for everyone: before T014 all of them were built as the
  // same output/<mission>_<race>_<type>.scx and could get each other's map (or a 500).
  const guests = (await Promise.all(Array.from({ length: 6 }, () => login(B)))).map(u => u.headers);
  const started = await Promise.all(guests.map(h =>
    call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } })));
  for (const r of started) assert.equal(r.status, 200, r.text);

  for (let i = 0; i < guests.length; i++) {
    const mission = started[i].json;
    const dl = await call(B, "GET", mission.downloadUrl, { headers: guests[i], raw: true });
    assert.equal(dl.status, 200);
    assert.equal(dl.bytes.length, mission.scxSizeBytes);
    // The start corner is random per build, so another player's file would usually disagree.
    assert.equal(humanStartClock(dl.bytes), mission.startClock, `guest ${i + 1} got a file that is not their mission`);
  }

  const outDir = path.join(WS, "output");
  const loose = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter(f => f.toLowerCase().endsWith(".scx")) : [];
  assert.deepEqual(loose, [], "mission files written straight into the shared output/ folder");
  const building = path.join(outDir, "building");
  assert.deepEqual(fs.existsSync(building) ? fs.readdirSync(building) : [], [], "build folders left behind");
});
