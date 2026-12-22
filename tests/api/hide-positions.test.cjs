// T027: missions never tell where a force starts on the map (clock, compass or coordinates): the player
// finds the enemy by scouting. Checks the text StarCraft shows (map name and description, objectives,
// briefing lines, trigger messages) in missions the server builds, and in a mission built from a spec
// saved before T027 that still has "{P1_CLOCK}" tokens and clock phrases.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const DIR = path.join(LOCAL_WS, "..", "hide-positions");
const USER = { "X-User-Id": "hidepositions" };

// Anything that places a force: a leftover token, "7시 방향", "(11시)", "5 o'clock", "북서쪽".
const POSITION = /\{P\d+_CLOCK\}|\d\s*시\s*방향|\(\s*\d{1,2}\s*시\s*\)|o'?clock|(북서|북동|남서|남동)(쪽|방향)/i;

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
}

// Every string of the mission's STRx table (our missions are VER 206: StarCraft reads STRx).
function missionStrings(scx) {
  const chk = path.join(DIR, `m-${process.hrtime.bigint()}.chk`);
  scxTool("dump-chk", scx, chk);
  const b = fs.readFileSync(chk);
  fs.rmSync(chk);
  let strx = null;
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    if (name === "STRx") strx = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  assert.ok(strx, "no STRx");
  const utf8 = new TextDecoder("utf-8"), out = [];
  for (let i = 1, n = strx.readUInt32LE(0); i <= n; i++) {
    const off = strx.readUInt32LE(i * 4), end = strx.indexOf(0, off);
    const s = utf8.decode(strx.subarray(off, end < 0 ? strx.length : end));
    if (s) out.push(s);
  }
  return out;
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("a spec saved with clock tokens and phrases builds a mission that names no position", () => {
  const spec = {
    missionId: "OLD_M01",
    title: "11시 방향 기지 공략",
    description: "북서쪽 적 기지를 무너뜨리십시오.\r\n유형: 전면 섬멸전",
    outputFile: "OLD_M01.scx",
    missionType: "annihilation",
    baseMap: "(4)Original_Jungle.scx",
    objectives: ["[주 목표]", "- {P1_CLOCK} 헬리온 개척단 파괴", "- {P2_CLOCK} 동맹 기지 방어 (5시)", "- 7시 방향의 잔당 소탕"],
    briefing: { steps: [
      { action: "show", slot: 0, unitId: 0 },
      { action: "speak", slot: 0, subtitle: "적은 1시 방향에 있습니다. 7 o'clock 경계.", durationMs: 2000 },
      { action: "hide", slot: 0 }
    ] },
    forces: [{ name: "아군", allied: true }, { name: "헬리온 개척단" }, { name: "동맹" }],
    players: [
      { slot: 0, type: "Human", race: "Terran", force: 0, corner: "Random", units: [{ unitId: 106 }, { unitId: 0, count: 6 }] },
      { slot: 1, type: "Computer", race: "Zerg", force: 1, corner: "Random", aiScript: "ZMCx", units: [{ unitId: 131 }] },
      { slot: 2, type: "Computer", race: "Terran", force: 2, corner: "Random", aiScript: "TMCx", units: [{ unitId: 106 }] }
    ],
    typeConfig: { victoryDestroyOwners: [1] }
  };
  const specFile = path.join(DIR, "old-spec.json");
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
  scxTool("build-spec", specFile, REPO_MAPS, DIR);
  const strings = missionStrings(path.join(DIR, "OLD_M01.scx"));
  for (const s of strings) assert.doesNotMatch(s, POSITION, `a mission text names a position: ${JSON.stringify(s)}`);
  // The objectives themselves stay, only the position goes.
  assert.ok(strings.some(s => s.includes("- 헬리온 개척단 파괴") && s.includes("- 동맹 기지 방어") && s.includes("- 잔당 소탕")), strings.join(" | "));
  assert.ok(strings.includes("적은 있습니다. 경계."), "the briefing line is gone or kept a position");
});

test("missions the server makes name no position in their texts or objectives", async () => {
  for (const [scenarioId, race] of [["taros_iv", "Terran"], ["taros_iv", "Zerg"], ["earth_invasion", "Protoss"]]) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
    const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race, missionLimit: 10 } });
    assert.equal(r.status, 200, r.text);
    const dl = await call(B, "GET", r.json.downloadUrl, { headers: USER, raw: true });
    assert.equal(dl.status, 200);
    const scx = path.join(DIR, `${scenarioId}-${race}.scx`);
    fs.writeFileSync(scx, dl.bytes);
    for (const s of missionStrings(scx)) assert.doesNotMatch(s, POSITION, `${scenarioId}/${race}: ${JSON.stringify(s)}`);

    const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
    const cm = st.json.worldState.currentMission;
    assert.ok(cm && cm.primaryObjective, JSON.stringify(cm));
    const objectives = JSON.stringify([cm.title, cm.primaryObjective, cm.optionalObjective]);
    assert.doesNotMatch(objectives, POSITION, objectives);
    // The player's own start may be shown ("시작: 7시"); it is the only clock the API gives.
    const clocks = JSON.stringify(st.json).match(/\d{1,2}시/g) || [];
    assert.ok(clocks.every(c => c === st.json.worldState.currentMission.startClock), `clocks other than the player's start: ${clocks}`);
  }
  for (const scenarioId of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
});
