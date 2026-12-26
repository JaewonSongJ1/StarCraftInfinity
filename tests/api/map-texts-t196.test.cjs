// T196: the texts a player meets in the game, and the victory code's quick check (handoff/T196-map-texts-and-code-check.md,
// the "약속" T196 and T197 share).
//   - the code is shown five times, each on two lines, counted 1/5 to 5/5; victory-code reads it, a count out of order is
//     a problem, and the line of maps made before T196 (still on the web) is still read
//   - the map list's name and description (SPRP): a war mission's city and its brief, kept as written (no position
//     words taken out); a starleague match's map, then the match and its pairing in the bracket's order. The web's title
//     stays the mission's own
//   - the starleague's in-game briefing and objectives put the races after the names; the web's copy does not
//   - victoryCodeCheck next to needsVictoryCode: PBKDF2-HMAC-SHA256 of the code, made once with the mission and kept; null
//     with no code and in missions made before
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const DIR = path.join(LOCAL_WS, "..", "map-texts");
const REPO = path.resolve(__dirname, "..", "..");
const REPO_MAPS = path.join(REPO, "tests", "fixtures", "maps");
const SL = "starleague_2001";
const HAS_SL_MAPS = fs.existsSync(path.join(REPO, "scenarios", SL, "maps", "ragnarok.scx"));
const TIMES = 5;
const MARK = { Terran: "(T)", Protoss: "(P)", Zerg: "(Z)" };

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1" });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}
function codeOf(scx) {
  const r = scxTool("victory-code", scx);
  assert.equal(r.status, 0, r.out);
  return JSON.parse(r.out.trim().split("\n").pop());
}
function chkOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  const r = scxTool("dump-chk", scx, out);
  assert.equal(r.status, 0, r.out);
  const b = fs.readFileSync(out);
  fs.rmSync(out);
  const sections = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    sections[name] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  return sections;
}
function str(s, id) {
  const x = s["STRx"], off = x.readUInt32LE(4 + (id - 1) * 4);
  return x.subarray(off, x.indexOf(0, off)).toString("utf8");
}
const sprpOf = s => ({ name: str(s, s.SPRP.readUInt16LE(0)), description: str(s, s.SPRP.readUInt16LE(2)) });
// the texts of a trigger section (TRIG or MBRF): every action's text string
function texts(s, section) {
  const t = s[section], out = [];
  for (let p = 0; p + 2400 <= t.length; p += 2400)
    for (let i = 0; i < 64; i++) {
      const a = p + 320 + i * 32, id = t.readUInt32LE(a + 4);
      if (t.readUInt8(a + 26) && id) out.push(str(s, id));
    }
  return out;
}
const fakeReplay = () => {
  const section = buf => { const h = Buffer.alloc(12); h.writeUInt32LE(0, 0); h.writeUInt32LE(1, 4); h.writeUInt32LE(buf.length, 8); return Buffer.concat([h, buf]); };
  return Buffer.concat([section(Buffer.from("reRS")), section(Buffer.alloc(633)), section(Buffer.alloc(4))]).toString("base64");
};
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const worldFile = (user, sc) => path.join(LOCAL_WS, "campaign", "users", user, "scenarios", sc, "world_state.json");

// The check the page makes: PBKDF2-HMAC-SHA256 of the four digits, 32 bytes.
function checkMatches(check, code) {
  const salt = Buffer.from(check.salt, "base64");
  const hash = crypto.pbkdf2Sync(String(code), salt, check.iterations, 32, "sha256");
  return hash.equals(Buffer.from(check.hash, "base64"));
}
function assertCheck(check, code, label) {
  assert.ok(check && typeof check === "object", `${label}: no victoryCodeCheck`);
  assert.deepEqual(Object.keys(check).sort(), ["hash", "iterations", "salt"], label);
  assert.equal(check.iterations, 200000, label);
  assert.equal(Buffer.from(check.salt, "base64").length, 16, label);
  assert.equal(Buffer.from(check.hash, "base64").length, 32, label);
  assert.ok(checkMatches(check, code), `${label}: the check does not match the map's code`);
  const wrong = code === 9999 ? 1000 : code + 1;
  assert.ok(!checkMatches(check, wrong), `${label}: a wrong code matches`);
}

async function download(user, url, name) {
  const dl = await call(B, "GET", url, { headers: { "X-User-Id": user }, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return scx;
}
async function state(user, scenarioId) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: { "X-User-Id": user } });
  assert.equal(st.status, 200, st.text);
  return st.json;
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("the code is shown on two lines counted 1/5 to 5/5; the map's name and description are kept as written", () => {
  const spec = {
    missionId: "T196_M01",
    title: "11시 방향 기지 공략",
    description: "북서쪽 적 기지를 무너뜨리십시오.",
    mapName: "남서 균열 분지",
    mapDescription: "남서 균열 분지의 동쪽 진입로를 감싸는 북서쪽 암반 지대입니다.",
    outputFile: "T196_M01.scx",
    missionType: "annihilation",
    baseMap: "(4)Original_Jungle.scx",
    victoryCode: 4321,
    objectives: ["적 기지를 파괴하십시오."],
    forces: [{ name: "아군", allied: true }, { name: "적" }],
    players: [
      { slot: 0, type: "Human", race: "Terran", force: 0, corner: "Random", units: [{ unitId: 106 }, { unitId: 7, count: 4 }] },
      { slot: 1, type: "Computer", race: "Zerg", force: 1, corner: "Random", aiScript: "ZMCx", units: [{ unitId: 131 }] }
    ],
    typeConfig: { victoryDestroyOwners: [1] }
  };
  const specFile = path.join(DIR, "spec.json");
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
  const built = scxTool("build-spec", specFile, REPO_MAPS, DIR);
  assert.equal(built.status, 0, built.out);
  const scx = path.join(DIR, "T196_M01.scx");
  const s = chkOf(scx);
  // the map list: the name and description as given (no HidePositions), not the mission's title or description
  assert.deepEqual(sprpOf(s), { name: spec.mapName, description: spec.mapDescription });
  const rep = codeOf(scx);
  assert.equal(rep.code, 4321);
  assert.deepEqual(rep.problems, [], JSON.stringify(rep));
  assert.ok(rep.wins.length >= 1 && rep.wins.every(w => w.codeLines === TIMES && w.countsInOrder), JSON.stringify(rep.wins));
  const lines = texts(s, "TRIG").filter(t => t.includes("승리 코드 알림"));
  assert.equal(lines.length % TIMES, 0, JSON.stringify(lines));
  for (let k = 0; k < TIMES; k++)
    assert.equal(lines[k], `\x07승리 코드 알림(${k + 1}/${TIMES}) : 4321\r\n\x04승리 코드를 기록해두거나 기억하세요.`);

  // the stored file keeps the chk as it is: patch it in place
  const buf = fs.readFileSync(scx), at = buf.indexOf(s.TRIG), strAt = buf.indexOf(s.STRx);
  assert.ok(at > 0 && strAt > 0, "TRIG or STRx not found as stored bytes");
  const t = s.TRIG;
  const win = (() => { for (let p = 0; p + 2400 <= t.length; p += 2400) for (let i = 0; i < 64; i++) if (t.readUInt8(p + 320 + i * 32 + 26) === 1) return p; })();
  const codeActs = [];
  for (let i = 0; i < 64; i++) {
    const a = win + 320 + i * 32;
    if (t.readUInt8(a + 26) === 9 && str(s, t.readUInt32LE(a + 4)).includes("승리 코드 알림")) codeActs.push(a);
  }
  assert.equal(codeActs.length, TIMES);

  // 2/5 before 1/5: a count out of order
  const swapped = Buffer.from(buf);
  const [a1, a2] = codeActs, id1 = t.readUInt32LE(a1 + 4), id2 = t.readUInt32LE(a2 + 4);
  swapped.writeUInt32LE(id2, at + a1 + 4);
  swapped.writeUInt32LE(id1, at + a2 + 4);
  fs.writeFileSync(path.join(DIR, "swapped.scx"), swapped);
  const bad = codeOf(path.join(DIR, "swapped.scx"));
  assert.equal(bad.code, 4321);
  assert.ok(bad.problems.some(p => p.includes("순번")), JSON.stringify(bad.problems));

  // a map made before T196 (the T192 line, on one line) is still read: the same code, nothing wrong
  const old = Buffer.from(buf);
  for (const a of codeActs) {
    const id = t.readUInt32LE(a + 4), x = s.STRx, off = x.readUInt32LE(4 + (id - 1) * 4), end = x.indexOf(0, off);
    const line = Buffer.from("\x07다음 진행을 위한 승리 코드 : 4321", "utf8");
    assert.ok(line.length < end - off);
    old.fill(0, strAt + off, strAt + end);
    line.copy(old, strAt + off);
  }
  fs.writeFileSync(path.join(DIR, "old-line.scx"), old);
  const was = codeOf(path.join(DIR, "old-line.scx"));
  assert.equal(was.code, 4321, JSON.stringify(was));
  assert.deepEqual(was.problems, [], JSON.stringify(was));
  assert.ok(was.wins.every(w => w.codeLines === TIMES), JSON.stringify(was.wins));
});

test("a war mission's map is named for its city with the city's brief; victoryCodeCheck is made once and matches the code", async () => {
  const user = "t196war", sc = "taros_iv", H = { "X-User-Id": user };
  const nodes = readJson(path.join(REPO, "scenarios", sc, "scenario.json")).nodes;
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: sc } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: H, body: { scenarioId: sc, race: "Terran", missionLimit: 3, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  for (let n = 1; n <= 3; n++) {
    const st = await state(user, sc), m = st.worldState.currentMission;
    const scx = await download(user, m.downloadUrl, `war${n}.scx`);
    const s = chkOf(scx), node = nodes.find(x => x.id === m.nodeId);
    assert.ok(node, m.nodeId);
    assert.deepEqual(sprpOf(s), { name: node.name, description: node.brief }, `mission ${n}`);
    assert.notEqual(m.title, "", "the web keeps the mission's title");
    assert.ok(!/유형:|난이도:|영웅:/.test(sprpOf(s).description));
    const code = codeOf(scx).code;
    if (n < 3) {
      assert.equal(m.needsVictoryCode, true);
      assertCheck(m.victoryCodeCheck, code, `mission ${n}`);
      // made once: the same on every read and in the saved progress
      assert.deepEqual((await state(user, sc)).worldState.currentMission.victoryCodeCheck, m.victoryCodeCheck);
      assert.deepEqual(readJson(worldFile(user, sc)).currentMission.victoryCodeCheck, m.victoryCodeCheck);
      assert.ok(!/"victoryCode"/.test(JSON.stringify(st)));
      const w = await call(B, "POST", `/api/complete-mission?scenarioId=${sc}`, { headers: H, body: { scenarioId: sc, outcome: "victory", mode: "analyze", replayBase64: fakeReplay(), replayFileName: "LastReplay.rep", victoryCode: String(code) } });
      assert.equal(w.status, 200, w.text);
      const nodeId = (await state(user, sc)).worldState.selectedNodeId;
      const built = await call(B, "POST", "/api/generate-next-mission", { headers: H, body: { scenarioId: sc, nodeId, enableVoice: false } });
      assert.equal(built.status, 200, built.text);
      const next = (await state(user, sc)).worldState.currentMission;
      if (n === 1) assert.notEqual(next.victoryCodeCheck.salt, m.victoryCodeCheck.salt, "a new mission, a new salt");
    } else {
      // the last mission: no code, no check
      assert.equal(code, 0);
      assert.equal(m.needsVictoryCode, false);
      assert.equal(m.victoryCodeCheck ?? null, null);
    }
  }
  // a mission made before T196 (no check kept) answers null: the page sends the code to the server as before
  const wf = worldFile(user, sc), w = readJson(wf);
  w.currentMission.victoryCode = 4321;
  delete w.currentMission.victoryCodeCheck;
  fs.writeFileSync(wf, JSON.stringify(w, null, 2));
  const m = (await state(user, sc)).worldState.currentMission;
  assert.equal(m.needsVictoryCode, true);
  assert.equal(m.victoryCodeCheck ?? null, null);
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: sc } });
});

// The cell of the bracket that seats a match: the game, or the series of a set.
function seatOf(bracket, ref) {
  const p = ref.split("."), want = p.length === 3 && /^s\d+$/.test(p[2]) ? `${p[0]}.${p[1]}` : ref;
  let found = null;
  (function walk(n) {
    if (found || !n || typeof n !== "object") return;
    if (n.ref === want && ("a" in n || "b" in n)) { found = n; return; }
    for (const v of Object.values(n)) walk(v);
  })(bracket);
  return found;
}

test("starleague: the map list names the map and the match with races in the bracket's order; the game's briefing has the races", { skip: !HAS_SL_MAPS }, async () => {
  const user = "t196sl", H = { "X-User-Id": user };
  const def = readJson(path.join(REPO, "scenarios", SL, "scenario.json"));
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: SL } });
  let r = await call(B, "POST", "/api/tournament/start", { headers: H, body: { scenarioId: SL, race: "Terran" } });
  assert.equal(r.status, 200, r.text);
  const route = def.routes.Terran, player = route.player || def.players.Terran.name;
  for (let i = 0; i < route.matches.length; i++) {
    const t = r.json.tournament, cur = t.progress.currentMatch, match = route.matches[i];
    assert.equal(cur.id, match.id);
    const scx = await download(user, cur.mission.downloadUrl, `sl${i + 1}.scx`);
    const s = chkOf(scx), sprp = sprpOf(s);
    const mapName = (def.tournament.maps || def.maps || []).find(m => m.id === match.map)?.name ?? match.map;
    assert.equal(sprp.name, mapName, `match ${i + 1}`);
    // the match's name is the objective's head (the web's copy, without races)
    const head = cur.briefing.objectives[0].replace(` ${player}(당신) vs ${match.opponent.name}`, "");
    assert.ok(head.startsWith("코카콜라 스타리그 "), head);
    const me = `${player}(T)`, them = `${match.opponent.name}${MARK[match.opponent.race]}`;
    const seat = seatOf(t.bracket, match.bracketRef);
    const themFirst = seat && seat.a === match.opponent.name;
    assert.equal(sprp.description, `${head}\r\n${themFirst ? `${them} vs ${me}` : `${me} vs ${them}`}`, `match ${i + 1}: seat ${JSON.stringify(seat && [seat.a, seat.b])}`);
    assert.ok(!sprp.description.includes("1:1 경기"));
    // the game's briefing and objectives have the races; the web's copy does not
    const brief = texts(s, "MBRF").join("\n");
    assert.ok(brief.includes(`${me} 선수와 ${them} 선수의 경기를`), brief);
    assert.ok(texts(s, "TRIG").some(x => x.includes(`${me}(당신) vs ${them}`)) || brief.includes(`${me}(당신) vs ${them}`), "objectives without races");
    assert.ok(!/\((T|P|Z)\)/.test(cur.briefing.line + cur.briefing.objectives.join("")), cur.briefing.line);
    // the gg's id and the caster's line after the win stay as they were
    assert.ok(!texts(s, "TRIG").some(x => /\((T|P|Z)\)/.test(x) && /gg|캐스터/.test(x)), "races in the gg or the caster's line after the win");
    // the quick check: the map's code; none in the last match
    const code = codeOf(scx).code;
    if (i < route.matches.length - 1) {
      assert.equal(cur.mission.needsVictoryCode, true);
      assertCheck(cur.mission.victoryCodeCheck, code, `match ${i + 1}`);
      const saved = readJson(path.join(LOCAL_WS, "campaign", "users", user, "scenarios", SL, "tournament_state.json"));
      assert.deepEqual(saved.currentMission.victoryCodeCheck, cur.mission.victoryCodeCheck);
      r = await call(B, "POST", "/api/tournament/report?debugWin=true", { headers: H, body: { scenarioId: SL, outcome: "victory" } });
      assert.equal(r.status, 200, r.text);
    } else {
      assert.equal(code, 0);
      assert.equal(cur.mission.victoryCodeCheck ?? null, null);
    }
    if (i >= 2 && i < route.matches.length - 2) {
      // skip ahead: the middle matches are the same build
      continue;
    }
  }
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: SL } });
});
