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
  assert.equal(st.json.ai.serverAi.available, false, "no server AI without an account (and none set up here)");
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

// T167: the developer AI endpoints and the old routes are gone (no page calls them).
test("the removed endpoints answer 404 online", async () => {
  for (const [m, p] of [["POST", "/api/test-ai"], ["POST", "/api/list-ai-models"], ["POST", "/api/generate-turn-plan"], ["POST", "/api/analyze-replay"],
    ["POST", "/api/auth/sync-guest"], ["GET", "/healthz"], ["GET", "/api/missions/taros_iv/x.scx"]]) {
    const r = await call(B, m, p, { headers: guestA, body: m === "POST" ? {} : undefined });
    assert.equal(r.status, 404, p);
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

// Corner of each of a base map's starts, as the server picks them (MapStartsToCorners): distinct starts to the
// corners with the least total distance. A start near the middle line can get the corner across it (T125: the
// community maps), so a plain quadrant would disagree with the server's clock.
const CLOCK = { SW: "7시", NW: "11시", NE: "1시", SE: "5시" };
function startCorners(starts, w, h) {
  const ideal = { SW: [0, h], NW: [0, 0], NE: [w, 0], SE: [w, h] };
  const names = Object.keys(ideal);
  const slots = Math.min(starts.length, 4);
  let best = null, bestCost = Infinity;
  const walk = (cornersLeft, used, pairs, cost) => {
    if (cost >= bestCost) return;
    if (pairs.length === slots) { best = pairs; bestCost = cost; return; }
    cornersLeft.forEach((c, ci) => starts.forEach((p, i) => {
      if (used.has(i)) return;
      const d = Math.hypot(p[0] - ideal[c][0], p[1] - ideal[c][1]);
      walk(cornersLeft.slice(ci + 1), new Set([...used, i]), [...pairs, [i, c]], cost + d);
    }));
  };
  walk(names, new Set(), [], 0);
  const out = new Map();
  for (const [i, c] of best) out.set(starts[i].join(","), c);
  return out;
}

// Clock label ("7시" ...) of player 1's start location in a mission file built on the base map `baseMap`.
function humanStartClock(buf, baseMap) {
  const dim = chkSection(buf, "DIM ", len => len === 4);
  const units = chkSection(buf, "UNIT", len => len > 0 && len % 36 === 0);
  assert.ok(dim && units, "DIM/UNIT sections not found");
  const w = dim.readUInt16LE(0) * 32, h = dim.readUInt16LE(2) * 32;
  const cat = JSON.parse(fs.readFileSync(path.join(WS, "base_maps", "original", "catalog.json"), "utf8"));
  const entry = (cat.maps || []).find(m => m.file === baseMap);
  const corners = entry ? startCorners(entry.starts.map(s => [s.xPx, s.yPx]), w, h) : new Map();
  for (let o = 0; o < units.length; o += 36) {
    if (units.readUInt16LE(o + 8) !== 214 || units[o + 16] !== 0) continue;
    const x = units.readUInt16LE(o + 4), y = units.readUInt16LE(o + 6);
    const real = corners.get(`${x},${y}`);
    if (real) return CLOCK[real];
    // a stand-in spot sits near its own corner
    return CLOCK[(y < h / 2 ? "N" : "S") + (x < w / 2 ? "W" : "E")];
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
    assert.equal(humanStartClock(dl.bytes, mission.baseMap), mission.startClock, `guest ${i + 1} got a file that is not their mission`);
  }

  const outDir = path.join(WS, "output");
  const loose = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter(f => f.toLowerCase().endsWith(".scx")) : [];
  assert.deepEqual(loose, [], "mission files written straight into the shared output/ folder");
  const building = path.join(outDir, "building");
  assert.deepEqual(fs.existsSync(building) ? fs.readdirSync(building) : [], [], "build folders left behind");
});

// T163: /api/ai-quota is gone; /api/state's ai.serverAi says the same.
test("the old /api/ai-quota is gone (T163)", async () => {
  const r = await call(B, "GET", "/api/ai-quota", { headers: guestA });
  assert.equal(r.status, 404);
});
