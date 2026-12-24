// T144: the tournament scenario type on the server (docs/TOURNAMENT_SCENARIO.md 13): start, report and retry, the
// ending, the bracket with results hidden by the match day, saves (local files and Supabase), the pre-match briefing
// by a fake AI, and the hidden draft (scenario.tournament.json opens only with SCX_TOURNAMENT_PREVIEW=1, never online).
//
// Real maps: the four StarLeague maps in scenarios/starleague_2001/maps/ (once there), else a copy given by
// SCI_TOURNAMENT_MAPS or the repository's work/T139-maps (not in Git). Without any, the debug server goes on without a
// map file (simulated), and the tests that need a mission file are skipped.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const { call, looksLikeScx } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const LOCAL_BASE = process.env.SCI_LOCAL_BASE;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const SC = "starleague_2001";
const REPO = path.resolve(__dirname, "..", "..");
const DATA = JSON.parse(fs.readFileSync(path.join(REPO, "scenarios", SC, "scenario.tournament.json"), "utf8").replace(/^\uFEFF/, ""));
const MAPS = [process.env.SCI_TOURNAMENT_MAPS, path.join(REPO, "scenarios", SC, "maps"), path.join(REPO, "work", "T139-maps")]
  .find(d => d && fs.existsSync(d) && fs.readdirSync(d).some(f => f.endsWith(".scx")));
const RACES = ["Terran", "Zerg", "Protoss"];

const servers = [];
let fake, fakeAi;
const ai = { mode: "good", calls: 0, prompts: [] };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// ---- fake AI: answers the pre-match prompt with commentator lines built from its materials ----
function linesFor(prompt) {
  const opp = (prompt.match(/^Opponent: (\S+)/m) || [])[1] || "상대";
  const map = (prompt.match(/^Map: (.+)$/m) || [])[1] || "맵";
  return [
    { who: "caster", text: `오늘은 ${opp} 선수와의 경기, 맵은 ${map}입니다!` },
    { who: "analyst", text: `${map}에서 두 선수가 어떻게 풀어 갈지 보시죠.` },
    { who: "caster", text: "곧 경기 시작합니다!" }
  ];
}
function answer(prompt) {
  if (!/PRE-MATCH INTRODUCTION/.test(prompt)) return "{}";
  ai.calls++;
  ai.prompts.push(prompt);
  const lines = linesFor(prompt);
  const json = () => JSON.stringify({ lines });
  const first = ai.calls % 2 === 1;
  switch (ai.mode) {
    case "good": return json();
    case "three": lines.splice(2, 0, { who: "analyst2", text: "두 선수 모두 준비를 많이 했을 겁니다." }); return json();
    case "quote-then-good": if (first) lines[1].text = "\"이번에는 꼭 이기겠다\"는 말이 있었죠."; return json();
    case "quote": lines[1].text = "\"이번에는 꼭 이기겠다\"는 말이 있었죠."; return json();
    case "speech": lines[1].text = "이번 경기에 대한 각오가 대단하다고 합니다."; return json();
    case "private": lines[1].text = "가족들이 경기장을 찾았다고 합니다."; return json();
    case "judgment": lines[1].text = "천재라는 말이 아깝지 않은 선수입니다."; return json();
    case "catch": lines[1].text = "그 유명한 유행어가 생각나는 경기입니다."; return json();
    case "speaker": lines[1].who = "player"; return json();
    case "long": lines[1].text = "가".repeat(130); return json();
    case "future": lines[2].text = "결국 이 대회에서 우승했던 선수죠."; return json();
    case "stranger": lines[1].text = "장진남 선수도 이 경기를 지켜봅니다."; return json();
    case "garbage": return "중계를 준비 중입니다";
    default: throw new Error(ai.mode);
  }
}

async function startServer(name, { online = false, preview = true, supabase = false, keep = false, extra = {} } = {}) {
  const ws = path.join(LOCAL_WS, "..", `ws-${name}`);
  if (!keep) {
    fs.rmSync(ws, { recursive: true, force: true });
    for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(ws, dir), { recursive: true });
    const sc = path.join(ws, "starcraft");
    for (const d of ["Maps", "Maps/Replays"]) fs.mkdirSync(path.join(sc, d), { recursive: true });
    fs.mkdirSync(path.join(ws, "campaign"), { recursive: true });
    fs.writeFileSync(path.join(ws, "campaign", "settings.json"), JSON.stringify({
      installDir: sc, mapsDir: path.join(sc, "Maps"), replaysDir: path.join(sc, "Maps", "Replays"),
      aiProvider: "ollama", aiBaseUrl: `http://127.0.0.1:${fakeAi.address().port}`, aiModel: "fake"
    }, null, 2));
  }
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, { DOTNET_CLI_TELEMETRY_OPTOUT: "1" }, extra);
  if (preview) env.SCX_TOURNAMENT_PREVIEW = "1";
  if (MAPS) env.SCX_TOURNAMENT_MAPS_DIR = MAPS;
  if (online) env.SCX_ONLINE_MODE = "true";
  if (supabase) Object.assign(env, { SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key });
  const port = await freePort();
  const logFile = path.join(LOCAL_WS, "..", `ws-${name}.log`);
  const out = fs.openSync(logFile, keep ? "a" : "w");
  const args = [SCXTOOL, "serve", ws, String(port)];
  if (!online) args.push("-debug=true");
  const proc = spawn("dotnet", args, { cwd: ws, env, stdio: ["ignore", out, out], windowsHide: true });
  const B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) { const s = { B, ws, proc, logFile, name }; servers.push(s); return s; } } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`${name} server did not start\n${fs.readFileSync(logFile, "utf8").slice(-2000)}`);
}

async function stopServer(s) {
  if (s.proc.exitCode !== null) return;
  const done = new Promise(r => s.proc.once("exit", r));
  s.proc.kill();
  await done;
}

let S;   // the main test server: local, debug, preview on
test.before(async () => {
  if (!enabled) return;
  fakeAi = http.createServer((req, res) => {
    let body = "";
    req.on("data", c => { body += c; });
    req.on("end", () => {
      let content = "{}";
      try { content = answer((JSON.parse(body).messages || []).filter(m => m.role === "user").map(m => m.content).join("\n")); } catch { content = "{}"; }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: { role: "assistant", content } }));
    });
  });
  await new Promise(r => fakeAi.listen(0, "127.0.0.1", r));
  fake = await startFakeSupabase();
  S = await startServer("tournament");
});

test.after(async () => {
  for (const s of servers) await stopServer(s);
  if (fakeAi) fakeAi.close();
  if (fake) await fake.close?.();
});

const user = id => ({ "X-User-Id": id });
const NONE = { "X-AI-Quality": "none" };

async function start(s, who, race, headers = {}) {
  const r = await call(s.B, "POST", "/api/tournament/start", { headers: { ...user(who), ...headers }, body: { scenarioId: SC, race } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
async function report(s, who, outcome, headers = {}) {
  const r = await call(s.B, "POST", "/api/tournament/report?debugWin=true", { headers: { ...user(who), ...headers }, body: { scenarioId: SC, outcome } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
async function state(s, who, sc = SC) {
  const r = await call(s.B, "GET", `/api/tournament/state?scenarioId=${sc}`, { headers: user(who) });
  return r;
}

// Every cell dated on or after today shows no result, except the player's won matches; groups not finished show no
// advancers; seats of a stage not yet reached are empty; upcoming matches name no opponent (13.6, 13.2).
function assertHidden(t) {
  const p = t.progress, today = p.today, champion = p.phase === "champion";
  const seen = d => champion || d < today;
  for (const st of t.bracket.stages) {
    for (const g of st.groups || []) {
      for (const x of g.games) if (!seen(x.date) && x.status !== "player_win") assert.equal(x.winner, null, `${x.ref} shows ${x.winner} on ${today}`);
      const rm = g.rematch;
      if (rm && !rm.assumed) for (const x of rm.games) if (!seen(rm.date)) assert.equal(x.winner, null, `${x.ref} rematch shows a result on ${today}`);
      const last = [...g.games.map(x => x.date), ...(rm && rm.date ? [rm.date] : [])].sort().pop();
      if (last && !seen(last)) assert.equal(g.advanced, null, `${g.ref} shows its advancers on ${today}`);
    }
    for (const se of st.series || []) {
      if (!seen(se.date)) for (const x of se.sets) if (x.status !== "player_win") assert.equal(x.winner, null, `${x.ref} shows ${x.winner} on ${today}`);
      if (!st.seated) assert.equal(se.a, null, `${se.ref} seats shown before ${st.id} is reached`);
    }
  }
  for (const m of p.matches) {
    if (m.status === "upcoming") { assert.equal(m.opponent, null, `${m.id} names its opponent ahead`); assert.equal(m.map, null); }
    if (m.status !== "won") assert.equal(m.realRecord, null, `${m.id} shows its real record before it is played`);
  }
}

function cell(t, ref) {
  const [s, g, c] = ref.split(".");
  const st = t.bracket.stages.find(x => x.id === s);
  if (st.groups) { const gr = st.groups.find(x => x.id === g); return c ? [...gr.games, ...(gr.rematch?.games || [])].find(x => x.id === c) : gr; }
  const se = st.series.find(x => x.id === g);
  return c ? se.sets.find(x => `s${x.set}` === c) : se;
}

async function download(s, who, mission) {
  const r = await call(s.B, "GET", mission.downloadUrl, { headers: user(who), raw: true });
  assert.equal(r.status, 200);
  assert.ok(looksLikeScx(r.bytes), "not a mission file");
  const file = path.join(s.ws, "..", `t144-${who}-${mission.fileName}`);
  fs.writeFileSync(file, r.bytes);
  return file;
}

test("the draft stays hidden: not listed and not opened without the preview setting, nor online with it (T144)", { skip: !enabled }, async () => {
  // the shared local test server runs without SCX_TOURNAMENT_PREVIEW
  const list = await call(LOCAL_BASE, "GET", "/api/scenarios", { headers: user("hide1") });
  assert.equal(list.status, 200);
  assert.ok(!list.json.scenarios.some(x => x.id === SC), "the draft is listed");
  assert.ok(list.json.scenarios.every(x => x.type === "war"), "a war campaign without type war");
  assert.equal((await call(LOCAL_BASE, "GET", `/api/tournament/state?scenarioId=${SC}`, { headers: user("hide1") })).status, 404);
  assert.equal((await call(LOCAL_BASE, "POST", "/api/tournament/start", { headers: user("hide1"), body: { scenarioId: SC, race: "Terran" } })).status, 404);
  // online, the preview setting does nothing
  const on = await startServer("tournament-online", { online: true });
  const ol = await call(on.B, "GET", "/api/scenarios", { headers: { "X-Guest-Id": "a".repeat(32) } });
  assert.equal(ol.status, 200, ol.text);
  assert.ok(!ol.json.scenarios.some(x => x.id === SC), "the draft is listed online");
  assert.equal((await call(on.B, "GET", `/api/tournament/state?scenarioId=${SC}`, { headers: { "X-Guest-Id": "a".repeat(32) } })).status, 404);
  await stopServer(on);
  // with the preview setting, locally: listed after the war campaigns, as a tournament
  const pl = await call(S.B, "GET", "/api/scenarios", { headers: user("hide1") });
  const t = pl.json.scenarios.find(x => x.id === SC);
  assert.ok(t, "not listed with the preview setting");
  assert.equal(t.type, "tournament");
  assert.equal(t.matchCount, 6);
  assert.deepEqual(t.playableRaces, RACES);
  assert.equal(pl.json.scenarios.at(-1).id, SC);
});

test("a scenario.json of a type the server does not know is left out; a tournament is never read as a war campaign (T144)", { skip: !enabled }, async () => {
  const dir = path.join(S.ws, "scenarios", "zz_unknown");
  fs.mkdirSync(dir, { recursive: true });
  const war = JSON.parse(fs.readFileSync(path.join(S.ws, "scenarios", "taros_iv", "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify({ ...war, id: "zz_unknown", type: "league" }));
  const list = await call(S.B, "GET", "/api/scenarios?refresh=true", { headers: user("type1") });
  assert.ok(!list.json.scenarios.some(x => x.id === "zz_unknown"), "an unknown type is listed");
  assert.equal((await call(S.B, "POST", "/api/start-campaign", { headers: user("type1"), body: { scenarioId: "zz_unknown", race: "Terran" } })).status, 404);
  // the war endpoints do not take a tournament
  assert.equal((await call(S.B, "POST", "/api/start-campaign", { headers: user("type1"), body: { scenarioId: SC, race: "Terran" } })).status, 404);
  assert.equal((await call(S.B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: user("type1") })).status, 404);
  fs.rmSync(dir, { recursive: true, force: true });
});

for (const race of RACES) {
  test(`${race}: start, six wins and the ending, the bracket hiding what has not happened (T144)`, { skip: !enabled }, async () => {
    const who = `champ-${race.toLowerCase()}`;
    const route = DATA.routes[race];
    ai.mode = "good";
    let r = await start(S, who, race, NONE);
    assert.equal(r.action, "started");
    let t = r.tournament;
    assert.equal(t.progress.race, race);
    assert.equal(t.progress.player.name, DATA.players[race].name);
    for (let i = 0; i < route.matches.length; i++) {
      const m = route.matches[i];
      const cur = t.progress.currentMatch;
      assert.equal(t.progress.currentMatchId, m.id);
      assert.equal(cur.id, m.id);
      assert.equal(t.progress.today, m.history.date);
      assert.equal(cur.opponent.name, m.opponent.name);
      assert.equal(cur.map.id, m.map);
      assert.deepEqual(cur.start, m.start);
      assert.equal(cur.strength.tier, m.strength.tier);
      assert.equal(cur.attempt, 1);
      assert.equal(cur.matchArgs.opponentName, m.opponent.name);
      assert.equal(cur.matchArgs.opponentGameId, m.opponent.name, "no gameId in the data: the name");
      assert.equal(cur.matchArgs.decidesTitle, i === route.matches.length - 1);
      // without the AI (quality low) the match's script goes in, with the commentators' names
      assert.equal(cur.briefing.source, "script");
      assert.deepEqual(cur.briefing.lines.map(l => l.text), m.script.map(l => l.text));
      assert.equal(cur.briefing.lines[0].name, DATA.broadcast.caster.name);
      assert.equal(cur.mission.simulated, !MAPS);
      if (MAPS && i === 0) {
        const file = await download(S, who, cur.mission);
        const chk = spawnSync("dotnet", [SCXTOOL, "check-mission", file], { encoding: "utf8" });
        assert.equal(chk.status, 0, chk.stdout + chk.stderr);
      }
      assert.equal(cell(t, m.bracketRef).status, "current");
      assertHidden(t);
      r = await report(S, who, "victory", NONE);
      t = r.tournament;
      assert.equal(r.action, i === route.matches.length - 1 ? "champion" : "next_match");
      assert.equal(cell(t, m.bracketRef).winner, route.player);
      assert.equal(cell(t, m.bracketRef).status, "player_win");
      assert.equal(t.progress.matches[i].status, "won");
      assert.equal(t.progress.matches[i].realRecord, m.history.note);
    }
    const p = t.progress;
    assert.equal(p.phase, "champion");
    assert.equal(p.currentMatch, null);
    assert.equal(p.wins, 6);
    assert.equal(p.ending.text, route.ending.text);
    assert.equal(p.ending.finePrint, route.ending.finePrint);
    assertHidden(t);
    // the final: the player 3:0, sets 4 and 5 gone
    const fin = cell(t, "final.final");
    assert.equal(fin.winner, route.player);
    assert.equal(fin.sets.length, 3);
    assert.equal(Math.max(...fin.score), 3);
    assert.ok([fin.a, fin.b].includes(route.player), "the player is not seated in the final");
    // a won tournament takes no more reports
    const again = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "victory" } });
    assert.equal(again.status, 409);
    assert.equal(again.json.code, "tournament_finished");
    const list = await call(S.B, "GET", "/api/scenarios", { headers: user(who) });
    const e = list.json.scenarios.find(x => x.id === SC);
    assert.equal(e.completed, true);
    assert.equal(e.completedMissions, 6);
    assert.equal(e.playerRace, race);
  });
}

test("the bracket follows each route's edits: Protoss takes 조정현's seat from the round of 8, assumed wins, an assumed rematch (T144)", { skip: !enabled }, async () => {
  const who = "edits-protoss";
  let t = (await start(S, who, "Protoss", NONE)).tournament;
  // on the first match day (06-29) the 06-15 assumed win shows, the later one does not; ro8 seats are not known yet
  assert.equal(cell(t, "ro16.B.g1").winner, "박정석");
  assert.equal(cell(t, "ro16.B.g1").status, "assumed");
  assert.equal(cell(t, "ro16.B.g5").winner, null);
  assert.equal(cell(t, "ro16.B").advanced, null);
  assert.equal(t.bracket.stages.find(s => s.id === "ro8").seated, false);
  t = (await report(S, who, "victory", NONE)).tournament;   // → p2, 08-10
  assert.deepEqual(cell(t, "ro16.B").advanced, ["박정석", "홍진호"]);
  assert.equal(cell(t, "ro16.B").rematch.assumed, true);
  assert.equal(cell(t, "ro16.B.g5").status, "assumed");
  const ro8a = cell(t, "ro8.A");
  assert.ok(ro8a.members.includes("박정석") && !ro8a.members.includes("조정현"), JSON.stringify(ro8a.members));
  assert.equal(cell(t, "ro8.A.g2").winner, "박정석", "a game before today in 조정현's seat");
  assert.equal(cell(t, "ro8.A.g4").status, "current");
  // the third place match is dropped on this route
  assert.equal(t.bracket.stages.find(s => s.id === "third").series.length, 0);
  t = (await report(S, who, "victory", NONE)).tournament;   // → p3 semi.A.s1 (08-24)
  t = (await report(S, who, "victory", NONE)).tournament;   // → final
  const semi = cell(t, "semi.A");
  assert.equal(semi.winner, "박정석", "the route's one semi match decides it");
  assert.equal(cell(t, "semi.A.s2").status, "unknown");
  assert.equal(cell(t, "semi.A.s2").winner, null);
  const fin = cell(t, "final.final");
  assert.equal(fin.b, "박정석", "the player takes 홍진호's seat in the final");
  assert.equal(fin.winner, null);
  assertHidden(t);
  // Terran: the group's rematch is dropped and the advancers are the route's
  const tt = (await start(S, "edits-terran", "Terran", NONE)).tournament;
  assert.equal(cell(tt, "ro16.A").rematch, null);
});

test("a defeat replays the same match: same file and briefing, no AI call, the attempt counts up (T144)", { skip: !enabled }, async () => {
  const who = "retry1";
  ai.mode = "good";
  const before = ai.calls;
  let r = await start(S, who, "Zerg");
  const first = r.tournament.progress.currentMatch;
  assert.equal(first.briefing.source, "ai", JSON.stringify(first.briefing));
  assert.equal(ai.calls, before + 1);
  r = await report(S, who, "defeat");
  assert.equal(r.action, "retry");
  let cur = r.tournament.progress.currentMatch;
  assert.equal(cur.id, first.id);
  assert.equal(cur.attempt, 2);
  assert.equal(cur.mission.fileName, first.mission.fileName);
  assert.equal(cur.mission.generatedAtUtc, first.mission.generatedAtUtc);
  assert.deepEqual(cur.briefing, first.briefing);
  assert.equal(ai.calls, before + 1, "the AI was asked again for a retry");
  r = await report(S, who, "defeat");
  assert.equal(r.tournament.progress.currentMatch.attempt, 3);
  assert.equal(r.tournament.progress.matches[0].losses, 2);
  r = await report(S, who, "victory");
  assert.equal(r.action, "next_match");
  assert.equal(r.tournament.progress.matches[0].wins, 1);
  assert.equal(ai.calls, before + 2);
  assert.equal(r.tournament.progress.results.length, 3);
  // a report without a replay (no debugWin) on this PC: there is none
  const nr = await call(S.B, "POST", "/api/tournament/report", { headers: user(who), body: { scenarioId: SC, outcome: "victory" } });
  assert.equal(nr.status, 404, nr.text);
  const bad = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "draw" } });
  assert.equal(bad.status, 400);
  const noRace = await call(S.B, "POST", "/api/tournament/start", { headers: user(who), body: { scenarioId: SC, race: "Robot" } });
  assert.equal(noRace.status, 400);
  assert.equal(noRace.json.code, "race_not_playable");
});

test("the AI's lines are checked: a broken answer is asked for again, and the script goes in when it still breaks a rule (T144)", { skip: !enabled }, async () => {
  const who = "aicheck";
  // a quote first, then a good answer: two calls, the AI's lines go in
  ai.mode = "quote-then-good";
  ai.calls = 0;
  let b = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
  assert.equal(b.source, "ai");
  assert.equal(ai.calls, 2);
  assert.match(ai.prompts.at(-1), /YOUR PREVIOUS ANSWER BROKE THESE RULES/);
  assert.match(ai.prompts.at(-1), /따옴표/);
  // what the commentators get: the rules as written, the match materials; not the story nor the real result
  const prompt = ai.prompts.at(-1), m = DATA.routes.Terran.matches[0];
  for (const rule of DATA.broadcast.rules) assert.ok(prompt.includes(rule), "a rule is missing: " + rule);
  for (const tp of m.talkingPoints) assert.ok(prompt.includes(tp));
  assert.ok(!prompt.includes(DATA.routes.Terran.story), "the story reaches the AI");
  assert.ok(!prompt.includes(m.history.note), "the real result reaches the AI");
  assert.match(prompt, /analyst2|"analyst"/);
  assert.doesNotMatch(prompt, /"analyst2"/, "a second analyst offered while the data has one");
  // every way of breaking a rule ends in the script after two calls
  for (const mode of ["quote", "speech", "private", "judgment", "catch", "speaker", "long", "future", "stranger", "three", "garbage"]) {
    ai.mode = mode;
    ai.calls = 0;
    b = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
    assert.equal(b.source, "script", `${mode}: ${JSON.stringify(b)}`);
    assert.equal(ai.calls, 2, mode);
    assert.deepEqual(b.lines.map(l => l.text), m.script.map(l => l.text));
  }
  assert.match(fs.readFileSync(S.logFile, "utf8"), /\[대회 브리핑\] AI 대본을 쓰지 않고 기본 대본을 씁니다\(검사 탈락\)/);
  ai.mode = "good";
});

test("the newer data reads too: a second analyst, map traits, player styles, game ids, a select note, no fine print (T144, T147)", { skip: !enabled }, async () => {
  const id = "starleague_t147";
  const d = JSON.parse(JSON.stringify(DATA));
  d.id = id;
  d.selectNote = "본 시나리오는 실제 스타리그 역사에 기반해서 재구성되었습니다.";
  d.broadcast.caster = { name: "해설가가", role: "캐스터", voice: "" };
  d.broadcast.analyst = { name: "해설가나", role: "해설", voice: "" };
  d.broadcast.analyst2 = { name: "해설가다", role: "해설", voice: "" };
  for (const mp of d.tournament.maps) mp.traits = [`${mp.name}은 시험용 특징이 있다`];
  for (const e of d.entrants) { e.style = `${e.name} 시험용 스타일`; e.gameId = `id_${e.name}`; }
  for (const rt of Object.values(d.routes)) { rt.notice = { start: null, ending: null }; rt.ending.finePrint = null; }
  fs.mkdirSync(path.join(S.ws, "scenarios", id), { recursive: true });
  fs.writeFileSync(path.join(S.ws, "scenarios", id, "scenario.tournament.json"), JSON.stringify(d, null, 2));
  const list = await call(S.B, "GET", "/api/scenarios", { headers: user("t147") });
  assert.equal(list.json.scenarios.find(x => x.id === id).selectNote, d.selectNote);

  ai.mode = "three";
  ai.calls = 0;
  const r = await call(S.B, "POST", "/api/tournament/start", { headers: user("t147"), body: { scenarioId: id, race: "Zerg" } });
  assert.equal(r.status, 200, r.text);
  let t = r.json.tournament;
  assert.equal(t.selectNote, d.selectNote);
  assert.equal(t.broadcast.analyst2.name, "해설가다");
  assert.deepEqual(t.broadcast.speakers, ["caster", "analyst", "analyst2"]);
  const cur = t.progress.currentMatch;
  assert.equal(cur.briefing.source, "ai", JSON.stringify(cur.briefing));
  assert.equal(ai.calls, 1);
  assert.deepEqual(cur.briefing.lines.map(l => l.who), ["caster", "analyst", "analyst2", "caster"]);
  assert.equal(cur.briefing.lines[2].name, "해설가다");
  const m = d.routes.Zerg.matches[0];
  assert.equal(cur.matchArgs.opponentGameId, `id_${m.opponent.name}`);
  const prompt = ai.prompts.at(-1);
  assert.match(prompt, /"analyst2": 해설가다/);
  assert.ok(prompt.includes(`${d.tournament.maps.find(x => x.id === m.map).name}은 시험용 특징이 있다`), "the map's traits are missing");
  assert.ok(prompt.includes(`${m.opponent.name} 시험용 스타일`), "the opponent's style is missing");
  assert.equal(t.races.Zerg.notice.start, null);
  ai.mode = "good";
  for (let i = 0; i < 6; i++) {
    const w = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user("t147"), body: { scenarioId: id, outcome: "victory" } });
    assert.equal(w.status, 200, w.text);
    t = w.json.tournament;
  }
  assert.equal(t.progress.phase, "champion");
  assert.equal(t.progress.ending.finePrint, null);
  assert.equal(t.progress.ending.text, d.routes.Zerg.ending.text);
});

test("a saved tournament goes on after the server restarts; war campaigns and the tournament do not touch each other (T144)", { skip: !enabled }, async () => {
  const who = "resume1";
  await start(S, who, "Protoss", NONE);
  await report(S, who, "victory", NONE);
  await report(S, who, "defeat", NONE);
  // a war campaign of the same player in between
  const war = await call(S.B, "POST", "/api/start-campaign", { headers: user(who), body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(war.status, 200, war.text);
  // a war report naming the tournament saves nothing over it
  const wr = await call(S.B, "POST", "/api/complete-mission?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "victory", mode: "analyze" } });
  assert.notEqual(wr.status, 200);
  const wd = await call(S.B, "POST", "/api/complete-mission?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "defeat", mode: "analyze" } });
  assert.ok(wd.status === 200 && wd.json.worldState == null, wd.text);

  await stopServer(S);
  S = await startServer("tournament", { keep: true });
  const st = await state(S, who);
  assert.equal(st.status, 200);
  assert.equal(st.json.hasProgress, true);
  const p = st.json.tournament.progress;
  assert.equal(p.race, "Protoss");
  assert.equal(p.currentMatchId, "p2");
  assert.equal(p.currentMatch.attempt, 2);
  assert.equal(p.matches[0].status, "won");
  // the war campaign is still there, untouched
  const ws = await call(S.B, "GET", "/api/scenario-state?scenarioId=taros_iv", { headers: user(who) });
  assert.equal(ws.json.hasProgress, true);
  assert.equal(ws.json.worldState.playerRace, "Terran");
  // and the tournament goes on to the end
  let t;
  for (let i = 0; i < 5; i++) t = (await report(S, who, "victory", NONE)).tournament;
  assert.equal(t.progress.phase, "champion");
  // a reset of the war campaign leaves the tournament; a reset of the tournament clears it
  await call(S.B, "POST", "/api/reset-campaign", { headers: user(who), body: { scenarioId: "taros_iv" } });
  assert.equal((await state(S, who)).json.hasProgress, true);
  await call(S.B, "POST", "/api/reset-campaign", { headers: user(who), body: { scenarioId: SC } });
  assert.equal((await state(S, who)).json.hasProgress, false);
  assert.equal((await state(S, who)).json.tournament.progress, null);
});

test("with Supabase the progress lives in campaign_states (no new table) and reads back after a restart (T144)", { skip: !enabled }, async () => {
  const who = "sb-player";
  let s = await startServer("tournament-sb", { supabase: true });
  await start(s, who, "Terran", NONE);
  await report(s, who, "victory", NONE);
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === who && x.scenario_id === SC);
  assert.ok(row, "no campaign_states row");
  assert.equal(row.world_state_json.stateType, "tournament");
  assert.equal(row.world_state_json.currentMatchId, "t2");
  assert.ok(![...fake.tables.keys()].some(k => /tournament/i.test(k)), "a new table was used");
  // the mission file went to Storage like a war mission's
  if (MAPS) assert.ok([...(fake.buckets?.get?.("missions")?.objects?.keys?.() || [])].some(k => k.startsWith(`${who}/${SC}/`)), "no mission file in Storage");
  await stopServer(s);
  fs.rmSync(path.join(s.ws, "campaign", "users"), { recursive: true, force: true });   // nothing left on this disk
  s = await startServer("tournament-sb", { supabase: true, keep: true });
  const st = await state(s, who);
  assert.equal(st.json.hasProgress, true);
  assert.equal(st.json.tournament.progress.currentMatchId, "t2");
  // a war campaign of the same account keeps its own row, and the war read of the tournament row finds nothing
  assert.equal((await call(s.B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: user(who) })).status, 404);
  const war = await call(s.B, "POST", "/api/start-campaign", { headers: user(who), body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10, enableVoice: false } });
  assert.equal(war.status, 200, war.text);
  assert.equal((await state(s, who)).json.tournament.progress.currentMatchId, "t2");
  await stopServer(s);
});
