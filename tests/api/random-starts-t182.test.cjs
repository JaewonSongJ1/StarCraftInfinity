// T182: the same mission no longer starts at the same places every time.
//   - a starleague match draws its starts each time its file is made (the server's runs are in tournament-t144):
//     two different corners of the map, never a pair the data excludes; a seed repeats the draw
//   - T186: a war mission lost is played again with the same file; a reset and a new start draws the starts anew
//   - a defense spot stands on its base's own ground (Neo Legacy of Char's SE: a corner behind the minerals is cut off)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "random-starts-t182") : "";
const SL = "starleague_2001";
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", SL, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));

function tournamentStart(matchId, seed) {
  fs.mkdirSync(DIR, { recursive: true });
  const args = [SCXTOOL, "build-tournament-match", ROOT, SL, "Terran", matchId, DIR, `${matchId}_${seed ?? "data"}.scx`];
  if (seed !== undefined) args.push(`--seed=${seed}`);
  const r = spawnSync("dotnet", args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const m = r.stdout.match(/시작: 플레이어 (\w+), 상대 (\w+)/);
  assert.ok(m, r.stdout);
  return `${m[1]}-${m[2]}`;
}

test("a starleague match's starts: drawn by the seed (the same seed, the same starts), never an excluded pair; the data's without a seed (T182)", { skip: !enabled }, () => {
  const t2 = DATA.routes.Terran.matches.find(m => m.id === "t2");
  assert.equal(t2.map, "ragnarok");
  const excluded = DATA.tournament.maps.find(m => m.id === "ragnarok").excludedStarts.map(e => e.pair);
  assert.ok(excluded.length >= 1);
  assert.equal(tournamentStart("t2"), `${t2.start.player}-${t2.start.opponent}`);
  const seen = new Set();
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = tournamentStart("t2", seed);
    const [a, b] = s.split("-");
    assert.notEqual(a, b);
    assert.ok(!excluded.some(p => p.includes(a) && p.includes(b)), `excluded pair ${s}`);
    seen.add(s);
  }
  assert.ok(seen.size >= 2, `one pair for five seeds: ${[...seen]}`);
  assert.equal(tournamentStart("t2", 3), tournamentStart("t2", 3));
});

test("a defense spot stands on its base's own ground: Neo Legacy of Char with the computer at SE passes the mission check (T182)", { skip: !enabled }, () => {
  fs.mkdirSync(DIR, { recursive: true });
  const r = spawnSync("dotnet", [SCXTOOL, "build-ladder-match", path.join(ROOT, "scenarios", SL, "maps"), "neo_legacy_of_char.scx", DIR, "lc_se.scx",
    "Zerg", "SW", "Protoss", "SE", "8", "standard"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /미션 점검 문제 없음/);
});

test("a war mission lost is played again with the same file: no new starts, nothing made again (T186)", { skip: !enabled }, async () => {
  const B = baseUrl("SCI_LOCAL_BASE");
  const USER = { "X-User-Id": "retry186", "X-AI-Quality": "none" };
  const SC = "taros_iv";
  const state = async () => (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState;
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  try {
    const start = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race: "Terran", missionLimit: 10, enableVoice: false } });
    assert.equal(start.status, 200, start.text);
    const first = (await state()).currentMission;
    const qs = new URLSearchParams({ scenarioId: SC, missionLimit: "10", debugWin: "true" });
    const lost = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome: "defeat", mode: "analyze", missionLimit: 10 } });
    assert.equal(lost.status, 200, lost.text);
    assert.equal(lost.json.action, "retry");
    assert.ok(!("newMission" in lost.json), "the answer still says whether the mission was made again");
    const again = (await state()).currentMission;
    assert.equal(again.id, first.id);
    assert.equal(again.fileName, first.fileName);
    assert.equal(again.generatedAtUtc, first.generatedAtUtc, "the mission was made again");
    assert.deepEqual(again.assignedCorners, first.assignedCorners);
    // the API that only moved the starts is gone
    const gone = await call(B, "POST", "/api/mission/new-starts", { headers: USER, body: { scenarioId: SC } });
    assert.equal(gone.status, 404, gone.text);
  } finally {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  }
});

test("a war campaign started again after a reset draws its starts anew: several starts give more than one (T186)", { skip: !enabled }, async () => {
  const B = baseUrl("SCI_LOCAL_BASE");
  const USER = { "X-User-Id": "resetstarts186", "X-AI-Quality": "none" };
  const SC = "taros_iv";
  const seen = new Set();
  let built = 0;
  try {
    for (let i = 0; i < 4; i++) {
      await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
      const start = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race: "Terran", missionLimit: 10, enableVoice: false } });
      assert.equal(start.status, 200, start.text);
      const cm = (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState.currentMission;
      if (!(cm.scxSizeBytes > 0)) continue;   // a simulated mission (no base map on this server) has no starts to draw
      built++;
      seen.add(`${cm.baseMap}|${JSON.stringify(Object.entries(cm.assignedCorners || {}).sort())}`);
    }
    if (built < 2) return;
    assert.ok(seen.size >= 2, `the same starts in ${built} new campaigns: ${[...seen]}`);
  } finally {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  }
});
