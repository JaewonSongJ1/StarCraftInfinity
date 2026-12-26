// T192: the victory code. A mission file shows a four-digit code after the win, before the Victory, and the server takes
// the win only with that code (handoff/T192-victory-code-server.md, the "약속" T192 and T193 share).
//   - every way to win (each war mission type, the starleague gg) shows it five times, each with the gg's beep, before the
//     Victory; the won switch is set first, and every defeat and every other text waits for it to be clear
//   - one code a file, kept with the progress (the same code in the file and in the saved state), never in an answer
//   - none in the last mission of a war or the last match of a starleague (needsVictoryCode false)
//   - complete-mission and tournament/report: no code 400 victory_code_required, a wrong one 400 bad_victory_code (nothing
//     changes), the right one goes on; a defeat, debugWin and a mission without a code need none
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
const DIR = path.join(LOCAL_WS, "..", "victory-code");
const REPO = path.resolve(__dirname, "..", "..");
const SL = "starleague_2001";
const HAS_SL_MAPS = fs.existsSync(path.join(REPO, "scenarios", SL, "maps", "ragnarok.scx"));
const TYPES = ["annihilation", "survival", "resource_quota", "ally_rescue_defense", "timed_raid", "assassination", "three_way_choice", "commando"];
const TIMES = 5, BEEP = "sound\\Misc\\Transmission.wav", WON_SWITCH = 99;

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
function triggers(s) {
  const t = s["TRIG"], out = [];
  for (let p = 0; p + 2400 <= t.length; p += 2400) {
    const conds = [], acts = [];
    for (let i = 0; i < 16; i++) {
      const c = p + i * 20, type = t.readUInt8(c + 15);
      if (type) conds.push({ type, cmp: t.readUInt8(c + 14), res: t.readUInt8(c + 16) });
    }
    for (let i = 0; i < 64; i++) {
      const a = p + 320 + i * 32, type = t.readUInt8(a + 26);
      if (type) acts.push({ type, text: t.readUInt32LE(a + 4), wav: t.readUInt32LE(a + 8), time: t.readUInt32LE(a + 12), second: t.readUInt32LE(a + 20), number: t.readUInt8(a + 27) });
    }
    out.push({ conds, acts });
  }
  return out;
}

// The win of every trigger with Victory, read from the file itself (not through victory-code): the won switch first, the
// code lines with the beep before each and two seconds after, all before the Victory.
function checkWins(scx, code, label) {
  const s = chkOf(scx), wins = triggers(s).filter(t => t.acts.some(a => a.type === 1));
  assert.ok(wins.length >= 1, label);
  for (const t of wins) {
    assert.deepEqual([t.acts[0].type, t.acts[0].second, t.acts[0].number], [13, WON_SWITCH, 4], `${label}: the won switch first`);
    const v = t.acts.findIndex(a => a.type === 1);
    const lines = t.acts.map((a, i) => ({ a, i })).filter(({ a }) => a.type === 9 && /승리 코드/.test(str(s, a.text)));
    assert.equal(lines.length, code ? TIMES : 0, `${label}: ${lines.length} code lines`);
    for (const [k, { a, i }] of lines.entries()) {
      // T196: two lines, counted 1/5 to 5/5
      assert.equal(str(s, a.text).replace(/[\x01-\x1f]/g, ""), `승리 코드 알림(${k + 1}/${TIMES}) : ${code}승리 코드를 기록해두거나 기억하세요.`, label);
      assert.ok(str(s, a.text).includes("\r\n"), `${label}: one showing, two lines`);
      assert.ok(i < v, `${label}: a code line after the Victory`);
      assert.equal(t.acts[i - 1].type, 8, `${label}: no sound before the code`);
      assert.equal(str(s, t.acts[i - 1].wav), BEEP, label);
      assert.deepEqual([t.acts[i + 1].type, t.acts[i + 1].time], [4, 2000], `${label}: two seconds after each line`);
    }
  }
  // nothing loses or talks over the code once won: every other trigger with a Defeat or a text needs the switch clear
  for (const t of triggers(s).filter(t => !t.acts.some(a => a.type === 1) && !t.conds.every(c => c.type === 22)))
    if (t.acts.some(a => a.type === 2 || a.type === 9))
      assert.ok(t.conds.some(c => c.type === 11 && c.res === WON_SWITCH && c.cmp === 3), `${label}: a defeat or text without the won switch`);
  return s;
}

const fakeReplay = () => {
  const section = buf => { const h = Buffer.alloc(12); h.writeUInt32LE(0, 0); h.writeUInt32LE(1, 4); h.writeUInt32LE(buf.length, 8); return Buffer.concat([h, buf]); };
  return Buffer.concat([section(Buffer.from("reRS")), section(Buffer.alloc(633)), section(Buffer.alloc(4))]).toString("base64");
};
const worldFile = (user, sc) => path.join(LOCAL_WS, "campaign", "users", user, "scenarios", sc, "world_state.json");
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

async function state(user, scenarioId) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: { "X-User-Id": user } });
  assert.equal(st.status, 200, st.text);
  return st;
}
async function download(user, url, name) {
  const dl = await call(B, "GET", url, { headers: { "X-User-Id": user }, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return scx;
}
// No answer carries the code: no victoryCode anywhere, and not the code's line.
function noCode(text, code, label) {
  assert.ok(!/"victoryCode"/i.test(text), `${label}: victoryCode in an answer`);
  assert.ok(!text.includes(`승리 코드 : ${code}`) && !text.includes(`/${TIMES}) : ${code}`), `${label}: the code's line in an answer`);
}

async function startWar(user, scenarioId, race, limit) {
  const H = { "X-User-Id": user };
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: H, body: { scenarioId, race, missionLimit: limit, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r;
}
async function debugWin(user, scenarioId) {
  const w = await call(B, "POST", `/api/complete-mission?scenarioId=${scenarioId}&debugWin=true`, { headers: { "X-User-Id": user }, body: { scenarioId, outcome: "victory", mode: "analyze" } });
  assert.equal(w.status, 200, w.text);
  return w;
}
async function next(user, scenarioId, type) {
  const nodeId = (await state(user, scenarioId)).json.worldState.selectedNodeId;
  const built = await call(B, "POST", "/api/generate-next-mission", { headers: { "X-User-Id": user }, body: { scenarioId, nodeId, enableVoice: false, ...(type ? { debugMissionType: type } : {}) } });
  assert.equal(built.status, 200, built.text);
  return built;
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("every war mission type shows its code five times with the beep before the Victory; the file and the saved state agree", async () => {
  const user = "t192types", sc = "taros_iv";
  const start = await startWar(user, sc, "Terran", 10);
  noCode(start.text, "", "start");
  // the first mission has a code too
  let mission = (await state(user, sc)).json.worldState.currentMission;
  assert.equal(mission.needsVictoryCode, true);
  let scx = await download(user, mission.downloadUrl, "m01.scx");
  let rep = codeOf(scx);
  assert.ok(rep.code >= 1000 && rep.code <= 9999, JSON.stringify(rep));
  assert.equal(readJson(worldFile(user, sc)).currentMission.victoryCode, rep.code);
  const codes = new Set([rep.code]);
  for (const type of TYPES) {
    await debugWin(user, sc);
    const built = await next(user, sc, type);
    const st = await state(user, sc);
    mission = st.json.worldState.currentMission;
    assert.equal(mission.missionType, type);
    assert.equal(mission.needsVictoryCode, true, type);
    scx = await download(user, built.json.downloadUrl, `${type}.scx`);
    rep = codeOf(scx);
    assert.deepEqual(rep.problems, [], `${type}: ${JSON.stringify(rep)}`);
    assert.ok(rep.code >= 1000 && rep.code <= 9999, type);
    assert.ok(rep.wins.every(w => w.setsWonFirst && w.codeLines === TIMES && w.codeLinesWithBeep === TIMES && w.codesBeforeVictory && w.codeGapMs === 2000), `${type}: ${JSON.stringify(rep.wins)}`);
    checkWins(scx, rep.code, type);
    const check = scxTool("check-mission", scx);
    assert.equal(check.status, 0, `${type}: ${check.out}`);
    // the saved state keeps the file's code; no answer carries it
    assert.equal(readJson(worldFile(user, sc)).currentMission.victoryCode, rep.code, type);
    noCode(built.text, rep.code, `${type} generate`);
    noCode(st.text, rep.code, `${type} state`);
    // the code is shown only after the win: not in the briefing, the objectives or the map's name
    const s = chkOf(scx);
    const sprp = s["SPRP"];
    for (const id of [sprp.readUInt16LE(0), sprp.readUInt16LE(2)]) assert.ok(!str(s, id).includes(String(rep.code)) || !/승리 코드/.test(str(s, id)), type);
    codes.add(rep.code);
  }
  assert.ok(codes.size >= 3, `new missions, new codes: ${[...codes]}`);
  await call(B, "POST", "/api/reset-campaign", { headers: { "X-User-Id": user }, body: { scenarioId: sc } });
});

test("complete-mission takes a win only with the mission's code; nothing changes on a missing or wrong one", async () => {
  const user = "t192api", sc = "taros_iv", H = { "X-User-Id": user };
  await startWar(user, sc, "Protoss", 10);
  const mission = (await state(user, sc)).json.worldState.currentMission;
  const scx = await download(user, mission.downloadUrl, "api.scx");
  const code = codeOf(scx).code;
  assert.ok(code >= 1000, "no code in the first mission");
  const before = fs.readFileSync(worldFile(user, sc), "utf8");
  const replaysDir = path.join(LOCAL_WS, "campaign", "users", user, "scenarios", sc, "replays");
  const replays = () => fs.existsSync(replaysDir) ? fs.readdirSync(replaysDir).length : 0;
  const win = body => call(B, "POST", `/api/complete-mission?scenarioId=${sc}`, { headers: H, body: { scenarioId: sc, outcome: "victory", mode: "analyze", replayBase64: fakeReplay(), replayFileName: "LastReplay.rep", ...body } });

  let r = await win({});
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, "victory_code_required");
  assert.equal(r.json.ok, false);
  for (const wrong of [String(code === 9999 ? 1000 : code + 1), "12a4", "0000", ` ${code}0`, "1", code * 10]) {
    r = await win({ victoryCode: wrong });
    assert.equal(r.status, 400, `${wrong}: ${r.text}`);
    assert.equal(r.json.code, "bad_victory_code", String(wrong));
    noCode(r.text, code, "refusal");
  }
  assert.equal(fs.readFileSync(worldFile(user, sc), "utf8"), before, "a refused win changed the progress");
  assert.equal(replays(), 0, "a refused win kept the replay");

  // a defeat needs no code
  r = await call(B, "POST", `/api/complete-mission?scenarioId=${sc}`, { headers: H, body: { scenarioId: sc, outcome: "defeat", mode: "analyze", replayBase64: fakeReplay() } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "retry");
  noCode(r.text, code, "defeat");

  // the right code (a string, with spaces around it, or a number) goes on
  r = await win({ victoryCode: ` ${code} ` });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "battlefield_updated");
  noCode(r.text, code, "win");

  // debugWin needs none
  const next1 = await next(user, sc, "annihilation");
  assert.equal((await state(user, sc)).json.worldState.currentMission.needsVictoryCode, true);
  const c2 = codeOf(await download(user, next1.json.downloadUrl, "api2.scx")).code;
  r = await win({ victoryCode: c2 });
  assert.equal(r.status, 200, `a number: ${r.text}`);

  // a mission made before T192 (no code kept) takes the win as before
  await next(user, sc, "survival");
  const wf = worldFile(user, sc), w = readJson(wf);
  assert.ok(w.currentMission.victoryCode >= 1000);
  delete w.currentMission.victoryCode;
  delete w.currentMission.needsVictoryCode;
  fs.writeFileSync(wf, JSON.stringify(w, null, 2));
  assert.equal((await state(user, sc)).json.worldState.currentMission.needsVictoryCode, false);
  r = await win({});
  assert.equal(r.status, 200, `old mission: ${r.text}`);
  await debugWin(user, sc);
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: sc } });
});

test("the war's last mission shows no code and is taken without one", async () => {
  const user = "t192last", sc = "earth_invasion", H = { "X-User-Id": user };
  await startWar(user, sc, "Zerg", 2);
  let mission = (await state(user, sc)).json.worldState.currentMission;
  assert.equal(mission.needsVictoryCode, true, "mission 1 of 2 goes on");
  await debugWin(user, sc);
  const built = await next(user, sc);
  mission = (await state(user, sc)).json.worldState.currentMission;
  assert.equal(mission.needsVictoryCode, false, "mission 2 of 2 is the last");
  const scx = await download(user, built.json.downloadUrl, "last.scx");
  const rep = codeOf(scx);
  assert.equal(rep.code, 0, JSON.stringify(rep));
  assert.deepEqual(rep.problems, []);
  assert.ok(rep.wins.every(w => w.setsWonFirst && w.codeLines === 0), JSON.stringify(rep.wins));
  checkWins(scx, 0, "last");
  assert.equal(readJson(worldFile(user, sc)).currentMission.victoryCode ?? null, null);
  const r = await call(B, "POST", `/api/complete-mission?scenarioId=${sc}`, { headers: H, body: { scenarioId: sc, outcome: "victory", mode: "analyze", replayBase64: fakeReplay() } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "conquest_complete");
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: sc } });
});

test("starleague: the code comes after the gg and the caster's line; the report needs it; none in the last match", { skip: !HAS_SL_MAPS }, async () => {
  const user = "t192sl", H = { "X-User-Id": user };
  const tstate = async () => (await call(B, "GET", `/api/tournament/state?scenarioId=${SL}`, { headers: H })).json;
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: SL } });
  let r = await call(B, "POST", "/api/tournament/start", { headers: H, body: { scenarioId: SL, race: "Terran" } });
  assert.equal(r.status, 200, r.text);
  let m = r.json.tournament.progress.currentMatch.mission;
  assert.equal(m.needsVictoryCode, true);
  assert.equal(m.simulated, false);
  let scx = await download(user, m.downloadUrl, "sl1.scx");
  const rep = codeOf(scx);
  assert.deepEqual(rep.problems, [], JSON.stringify(rep));
  assert.ok(rep.code >= 1000);
  noCode(r.text, rep.code, "tournament start");
  // every gg trigger: the gg line, the caster's line, then the code five times, then the Victory
  const s = checkWins(scx, rep.code, "gg");
  for (const t of triggers(s).filter(t => t.acts.some(a => a.type === 1))) {
    const texts = t.acts.map((a, i) => ({ i, a })).filter(({ a }) => a.type === 9).map(({ i, a }) => ({ i, text: str(s, a.text) }));
    const firstCode = texts.findIndex(x => /승리 코드/.test(x.text));
    assert.equal(firstCode, 2, `gg line and caster's line first: ${JSON.stringify(texts.map(x => x.text))}`);
    assert.match(texts[0].text, /: gg$/);
  }
  const savedState = () => fs.readFileSync(path.join(LOCAL_WS, "campaign", "users", user, "scenarios", SL, "tournament_state.json"), "utf8");
  assert.equal(JSON.parse(savedState()).currentMission.victoryCode, rep.code);
  const before = savedState();
  const report = body => call(B, "POST", "/api/tournament/report", { headers: H, body: { scenarioId: SL, outcome: "victory", replayBase64: fakeReplay(), ...body } });
  r = await report({});
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, "victory_code_required");
  r = await report({ victoryCode: rep.code === 1000 ? "1001" : "1000" });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, "bad_victory_code");
  assert.equal(savedState(), before, "a refused report changed the progress");
  r = await report({ victoryCode: String(rep.code) });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "next_match");
  m = r.json.tournament.progress.currentMatch.mission;
  assert.equal(m.needsVictoryCode, true);
  const rep2 = codeOf(await download(user, m.downloadUrl, "sl2.scx"));
  noCode(r.text, rep2.code, "next match");
  // debugWin needs none: on to the last match
  for (let i = 0; i < 4; i++) {
    r = await call(B, "POST", "/api/tournament/report?debugWin=true", { headers: H, body: { scenarioId: SL, outcome: "victory" } });
    assert.equal(r.status, 200, r.text);
  }
  m = (await tstate()).tournament.progress.currentMatch.mission;
  assert.equal(m.needsVictoryCode, false, "the last match");
  scx = await download(user, m.downloadUrl, "sl6.scx");
  const last = codeOf(scx);
  assert.equal(last.code, 0, JSON.stringify(last));
  assert.deepEqual(last.problems, []);
  checkWins(scx, 0, "last match");
  r = await report({});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "champion");
  await call(B, "POST", "/api/reset-campaign", { headers: H, body: { scenarioId: SL } });
});

test("check-mission reports a code shown without the beep, after the Victory, or a defeat that can still come after the win", () => {
  const scx = path.join(DIR, "annihilation.scx");
  assert.ok(fs.existsSync(scx), "the first test did not build a mission");
  const s = chkOf(scx), buf = fs.readFileSync(scx);
  const t = s["TRIG"], at = buf.indexOf(t);
  assert.ok(at > 0, "TRIG not found as stored bytes");
  const trig = triggers(s);
  const wi = trig.findIndex(x => x.acts.some(a => a.type === 1));
  const di = trig.findIndex(x => x.acts.some(a => a.type === 2));
  // the first sound of the win becomes a text: one code line without its beep
  const noBeep = Buffer.from(buf);
  for (let i = 0; i < 64; i++) {
    const o = at + wi * 2400 + 320 + i * 32;
    if (noBeep.readUInt8(o + 26) === 8 && trig[wi].acts.some(a => a.type === 9)) {
      const next = at + wi * 2400 + 320 + (i + 1) * 32;
      if (/승리 코드/.test(str(s, noBeep.readUInt32LE(next + 4)))) { noBeep.writeUInt8(10, o + 26); break; }
    }
  }
  fs.writeFileSync(path.join(DIR, "no-beep.scx"), noBeep);
  let r = scxTool("check-mission", path.join(DIR, "no-beep.scx"));
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /소리 없이 나오는 승리 코드/);
  // the defeat's won-switch condition turned into "always"
  const loose = Buffer.from(buf);
  for (let c = 0; c < 16; c++) {
    const o = at + di * 2400 + c * 20;
    if (loose.readUInt8(o + 15) === 11 && loose.readUInt8(o + 16) === WON_SWITCH) loose.writeUInt8(22, o + 15);
  }
  fs.writeFileSync(path.join(DIR, "loose-defeat.scx"), loose);
  r = scxTool("check-mission", path.join(DIR, "loose-defeat.scx"));
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /이긴 뒤에도 나올 수 있음/);
});
