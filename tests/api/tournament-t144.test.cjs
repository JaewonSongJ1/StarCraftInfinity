// T144: the tournament scenario type on the server (docs/TOURNAMENT_SCENARIO.md 13): start, report and retry, the
// ending, the bracket with results hidden by the match day, saves (local files and Supabase), the pre-match briefing
// by a fake AI, and the draft (scenario.tournament.json opens locally unless SCX_TOURNAMENT_PREVIEW=0, never online; T157).
// The match missions are built on the four maps in scenarios/starleague_2001/maps/ (T148).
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
const HAS_MAPS = fs.existsSync(path.join(REPO, "scenarios", SC, "maps", "ragnarok.scx"));
const RACES = ["Terran", "Zerg", "Protoss"];
const EXCLUDED = DATA.entrants.filter(e => e.excluded).map(e => e.name);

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

// ---- fake AI: answers the pre-match prompt with one line per commentator, built from its materials ----
function linesFor(prompt) {
  const opp = (prompt.match(/^Opponent: (\S+)/m) || [])[1] || "상대";
  const map = (prompt.match(/^Map: (.+)$/m) || [])[1] || "맵";
  const lines = [
    { who: "caster", text: `오늘은 ${opp} 선수와의 경기, 맵은 ${map}입니다!` },
    { who: "analyst", text: `${map}의 특징을 잘 살리는 쪽이 유리합니다.` }
  ];
  lines.push(/^- "analyst2":/m.test(prompt)
    ? { who: "analyst2", text: "두 선수의 스타일이 어떻게 맞붙을지 보시죠." }
    : { who: "caster", text: "곧 경기 시작합니다!" });
  return lines;
}
// the match's own written script, found from the prompt (player, opponent, stage and set)
function scriptFor(prompt) {
  const player = prompt.match(/^Player: (\S+)/m)[1], opp = prompt.match(/^Opponent: (\S+)/m)[1], stage = prompt.match(/^Stage: (.+)$/m)[1];
  const race = RACES.find(r => DATA.players[r].name === player);
  const m = DATA.routes[race].matches.find(x => x.opponent.name === opp && `${x.stageName}${x.set ? ` ${x.set}세트` : ""}` === stage);
  return m.script.map(l => ({ who: l.who, text: l.text }));
}
// T159: a talk of six lines, each taking up the one before, a speaker twice but never two lines in a row
function SIX(prompt) {
  const opp = (prompt.match(/^Opponent: (\S+)/m) || [])[1] || "상대";
  const map = (prompt.match(/^Map: (.+)$/m) || [])[1] || "맵";
  return [
    { who: "caster", text: `${opp} 선수와의 경기, 맵은 ${map}입니다. 엄재경 해설위원, 이 맵 어떻습니까?` },
    { who: "analyst", text: "자원 지대가 많아서 확장 싸움이 중요한 맵입니다." },
    { who: "analyst2", text: "그렇다면 드랍십을 잘 쓰는 쪽이 재미를 볼 수 있겠네요." },
    { who: "caster", text: "김태형 해설위원, 초반은 어떻게 보십니까?" },
    { who: "analyst2", text: "초반 견제를 얼마나 잘 막느냐가 관건입니다." },
    { who: "analyst", text: "네, 지켜보시죠." }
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
    case "twice": lines[1].who = "caster"; return json();
    case "long": lines[1].text = "가".repeat(130); return json();
    case "future": lines[2].text = "결국 이 대회에서 우승했던 선수죠."; return json();
    case "stranger": lines[1].text = `${ai.stranger} 선수도 이 경기를 지켜봅니다.`; return json();
    case "excluded": lines[1].text = `${EXCLUDED[0] || "기록 제외"} 선수와의 경기가 생각납니다.`; return json();
    case "garbage": return "중계를 준비 중입니다";
    case "line": lines[1].text = ai.line; return json();
    case "six": return JSON.stringify({ lines: SIX(prompt) });
    case "seven": return JSON.stringify({ lines: [...SIX(prompt), { who: "caster", text: "잠시 뒤 경기 시작합니다." }] });
    case "script": return JSON.stringify({ lines: scriptFor(prompt) });
    default: throw new Error(ai.mode);
  }
}

async function startServer(name, { online = false, preview = null, supabase = false, keep = false } = {}) {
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
  env.DOTNET_CLI_TELEMETRY_OPTOUT = "1";
  if (preview != null) env.SCX_TOURNAMENT_PREVIEW = preview;   // unset: the default (shown locally, T157)
  if (online) env.SCX_ONLINE_MODE = "true";
  if (supabase) Object.assign(env, { SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key });
  const port = await freePort();
  const logFile = path.join(LOCAL_WS, "..", `ws-${name}.log`);
  const out = fs.openSync(logFile, keep ? "a" : "w");
  const args = [SCXTOOL, "serve", ws, String(port)];
  if (!online) args.push("-debug=true");
  const proc = spawn("dotnet", args, { cwd: ws, env, stdio: ["ignore", out, out], windowsHide: true });
  const exited = new Promise(r => proc.once("exit", r));
  const B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) { const s = { B, ws, proc, exited, logFile, name }; servers.push(s); return s; } } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`${name} server did not start\n${fs.readFileSync(logFile, "utf8").slice(-2000)}`);
}

async function stopServer(s) {
  if (s.proc.exitCode === null && s.proc.signalCode === null) s.proc.kill();
  await s.exited;
}

let S;   // the main test server: local, debug, no preview setting (the tournament is shown by default)
test.before(async () => {
  if (!enabled) return;
  fakeAi = http.createServer((req, res) => {
    let body = "";
    req.on("data", c => { body += c; });
    req.on("end", () => {
      let content = "{}";
      try { content = answer((JSON.parse(body).messages || []).filter(m => m.role === "user").map(m => m.content).join("\n")); } catch { content = "{}"; }
      res.writeHead(200, { "Content-Type": "application/json", Connection: "close" });
      res.end(JSON.stringify({ message: { role: "assistant", content } }));
    });
  });
  await new Promise(r => fakeAi.listen(0, "127.0.0.1", r));
  fake = await startFakeSupabase();
  S = await startServer("tournament");
});

test.after(async () => {
  for (const s of servers) await stopServer(s);
  if (fakeAi) { fakeAi.closeAllConnections?.(); fakeAi.close(); }
  if (fake) { await Promise.race([fake.close(), new Promise(r => setTimeout(r, 2000))]); }
});

const user = id => ({ "X-User-Id": id });
const NONE = { "X-AI-Quality": "none" };

async function start(s, who, race, headers = {}, sc = SC) {
  const r = await call(s.B, "POST", "/api/tournament/start", { headers: { ...user(who), ...headers }, body: { scenarioId: sc, race } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
async function report(s, who, outcome, headers = {}, sc = SC) {
  const r = await call(s.B, "POST", "/api/tournament/report?debugWin=true", { headers: { ...user(who), ...headers }, body: { scenarioId: sc, outcome } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}
const state = (s, who, sc = SC) => call(s.B, "GET", `/api/tournament/state?scenarioId=${sc}`, { headers: user(who) });

// Every cell dated on or after today shows no result, except the player's won matches and the sets before the
// current one in the series being played; groups not finished show no advancers; seats of a stage not yet reached
// are empty; upcoming matches name no opponent (13.6, 13.2).
function assertHidden(t) {
  const p = t.progress, today = p.today, champion = p.phase === "champion";
  const seen = d => champion || d < today;
  const cur = p.currentMatch ? DATA.routes[p.race].matches.find(m => m.id === p.currentMatch.id).bracketRef : "";
  for (const st of t.bracket.stages) {
    for (const g of st.groups || []) {
      for (const x of g.games) if (!seen(x.date) && x.status !== "player_win") assert.equal(x.winner, null, `${x.ref} shows ${x.winner} on ${today}`);
      const rm = g.rematch;
      if (rm && !rm.assumed) for (const x of rm.games) if (!seen(rm.date)) assert.equal(x.winner, null, `${x.ref} rematch shows a result on ${today}`);
      // a rematch is not shown before the group's own games are played, unless the player is in it now (T144 review 5)
      if (rm && !cur.startsWith(g.ref + ".r")) assert.ok(g.games.every(x => seen(x.date)), `${g.ref} shows its rematch on ${today}`);
      if (rm && !st.seated) for (const x of rm.games) { assert.equal(x.a, null, `${x.ref} rematch seat shown`); assert.equal(x.b, null); }
      const last = [...g.games.map(x => x.date), ...(rm && rm.date ? [rm.date] : [])].sort().pop();
      if (last && !seen(last)) assert.equal(g.advanced, null, `${g.ref} shows its advancers on ${today}`);
      if (!st.seated) { assert.equal(g.members, null, `${g.ref} members shown before ${st.id} is reached`); for (const x of g.games) assert.equal(x.a, null); }
    }
    for (const se of st.series || []) {
      const curSet = cur.startsWith(se.ref + ".s") ? Number(cur.slice(se.ref.length + 2)) : 0;
      if (!seen(se.date)) for (const x of se.sets) if (x.status !== "player_win" && !(x.set < curSet)) assert.equal(x.winner, null, `${x.ref} shows ${x.winner} on ${today}`);
      if (!st.seated) { assert.equal(se.a, null, `${se.ref} seats shown before ${st.id} is reached`); assert.equal(se.b, null); }
    }
  }
  // the entrants for the race colors: name, race, excluded only (T144 review 6)
  assert.equal(t.entrants.length, DATA.entrants.length);
  for (const e of t.entrants) assert.deepEqual(Object.keys(e).sort(), ["excluded", "name", "race"]);
  assert.deepEqual(t.entrants.map(e => [e.name, e.race, e.excluded]), DATA.entrants.map(e => [e.name, e.race, !!e.excluded]));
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

test("locally the tournament is listed with no setting and hidden with SCX_TOURNAMENT_PREVIEW=0; online it is never shown (T144, T157)", { skip: !enabled }, async () => {
  // SCX_TOURNAMENT_PREVIEW=0 (or false) hides it locally
  for (const v of ["0", "false"]) {
    const off = await startServer(`tournament-off-${v}`, { preview: v });
    const list = await call(off.B, "GET", "/api/scenarios", { headers: user("hide1") });
    assert.equal(list.status, 200);
    assert.ok(!list.json.scenarios.some(x => x.id === SC), `listed with ${v}`);
    assert.ok(list.json.scenarios.every(x => x.type === "war"), "a war campaign without type war");
    assert.equal((await call(off.B, "GET", `/api/tournament/state?scenarioId=${SC}`, { headers: user("hide1") })).status, 404);
    assert.equal((await call(off.B, "POST", "/api/tournament/start", { headers: user("hide1"), body: { scenarioId: SC, race: "Terran" } })).status, 404);
    await stopServer(off);
  }
  // online, never: with no setting and with SCX_TOURNAMENT_PREVIEW=1
  for (const v of [null, "1"]) {
    const on = await startServer(`tournament-online-${v ?? "unset"}`, { online: true, preview: v });
    const g = { "X-Guest-Id": "a".repeat(32) };
    const ol = await call(on.B, "GET", "/api/scenarios", { headers: g });
    assert.equal(ol.status, 200, ol.text);
    assert.ok(!ol.json.scenarios.some(x => x.id === SC), `listed online (${v})`);
    assert.equal((await call(on.B, "GET", `/api/tournament/state?scenarioId=${SC}`, { headers: g })).status, 404);
    for (const p of ["start", "report", "build"])
      assert.ok([401, 404].includes((await call(on.B, "POST", `/api/tournament/${p}`, { headers: g, body: { scenarioId: SC, race: "Terran", outcome: "victory" } })).status), `${p} online (${v})`);
    await stopServer(on);
  }
  // the shared local test server runs with no setting: listed
  const sh = await call(LOCAL_BASE, "GET", "/api/scenarios", { headers: user("hide1") });
  assert.ok(sh.json.scenarios.some(x => x.id === SC), "not listed locally with no setting");
  // locally with no setting: listed after the war campaigns, as a tournament
  const pl = await call(S.B, "GET", "/api/scenarios", { headers: user("hide1") });
  const t = pl.json.scenarios.find(x => x.id === SC);
  assert.ok(t, "not listed locally");
  assert.equal(t.type, "tournament");
  assert.equal(t.matchCount, 6);
  assert.equal(t.selectNote, DATA.selectNote);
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
    let r = await start(S, who, race, NONE);
    assert.equal(r.action, "started");
    let t = r.tournament;
    assert.equal(t.progress.race, race);
    assert.equal(t.progress.player.name, DATA.players[race].name);
    assert.equal(t.races[race].notice.start, route.notice.start);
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
      assert.equal(cur.strength.builtLevel, m.strength.tier);
      assert.equal(cur.attempt, 1);
      const opp = DATA.entrants.find(e => e.name === m.opponent.name);
      assert.equal(cur.matchArgs.opponentName, m.opponent.name);
      assert.equal(cur.matchArgs.opponentGameId, opp?.gameId || m.opponent.name, "the opponent's gameId, else the name");
      assert.equal(cur.matchArgs.playerName, route.player);
      assert.equal(cur.matchArgs.decidesTitle, i === route.matches.length - 1);
      // without the AI (quality low) the match's script goes in, with the commentators' names
      assert.equal(cur.briefing.source, "script");
      assert.deepEqual(cur.briefing.lines.map(l => [l.who, l.text]), m.script.map(l => [l.who, l.text]));
      for (const l of cur.briefing.lines) assert.equal(l.name, DATA.broadcast[l.who].name);
      assert.equal(cur.mission.simulated, !HAS_MAPS);
      if (HAS_MAPS) assert.equal(cur.mission.baseMap, `${m.map}.scx`);
      if (HAS_MAPS && (i === 0 || i === route.matches.length - 1)) {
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

test("the bracket follows each route's edits; the seats of a stage not yet reached and same-day results stay hidden (T144)", { skip: !enabled }, async () => {
  const who = "edits-protoss";
  let t = (await start(S, who, "Protoss", NONE)).tournament;
  // at the start nobody of the round of 8 on is shown: the final does not give the ending away
  for (const id of ["ro8", "semi", "final"]) assert.equal(t.bracket.stages.find(s => s.id === id).seated, false, id);
  assert.equal(cell(t, "final.final").a, null);
  assert.equal(cell(t, "ro8.A").members, null);
  // on the first match day (06-29) the 06-15 assumed win shows, the later one does not
  assert.equal(cell(t, "ro16.B.g1").winner, "박정석");
  assert.equal(cell(t, "ro16.B.g1").status, "assumed");
  assert.equal(cell(t, "ro16.B.g5").winner, null);
  assert.equal(cell(t, "ro16.B").advanced, null);
  t = (await report(S, who, "victory", NONE)).tournament;   // → p2, ro8.A.g2 on 08-03
  assert.equal(t.bracket.stages.find(s => s.id === "ro8").seated, true);
  assert.equal(t.bracket.stages.find(s => s.id === "semi").seated, false);
  assert.deepEqual(cell(t, "ro16.B").advanced, ["박정석", "홍진호"]);
  assert.equal(cell(t, "ro16.B").rematch.assumed, true);
  assert.equal(cell(t, "ro16.B.g5").status, "assumed");
  const ro8a = cell(t, "ro8.A");
  assert.ok(ro8a.members.includes("박정석") && !ro8a.members.includes("조정현"), JSON.stringify(ro8a.members));
  assert.equal(cell(t, "ro8.A.g2").status, "current");
  assert.equal(cell(t, "ro8.A.g1").winner, null, "another game of the same day shows its result");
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

  // Terran: the group's rematch is dropped; in the semi the player plays set 2, and set 1 of the same day shows
  const tw = "edits-terran";
  let tt = (await start(S, tw, "Terran", NONE)).tournament;
  assert.equal(cell(tt, "ro16.A").rematch, null);
  tt = (await report(S, tw, "victory", NONE)).tournament;
  tt = (await report(S, tw, "victory", NONE)).tournament;   // → t3, semi.B.s2
  assert.equal(tt.progress.currentMatch.id, "t3");
  assert.equal(cell(tt, "semi.B.s2").status, "current");
  assert.equal(cell(tt, "semi.B.s1").status, "played");
  assert.equal(cell(tt, "semi.B.s1").winner, DATA.bracket.stages.find(s => s.id === "semi").series.find(x => x.id === "B").sets[0].winner);
  assert.equal(cell(tt, "semi.A.s1").winner, null, "the other semi of the same day shows its result");
  assertHidden(tt);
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

test("the AI gets the match's materials: one line per commentator, map traits, the day's map balance, styles; never the story, the real result or an excluded player (T144)", { skip: !enabled }, async () => {
  const who = "materials";
  ai.mode = "good";
  ai.prompts = [];
  const route = DATA.routes.Zerg;
  let t = (await start(S, who, "Zerg")).tournament;
  for (let i = 0; i < route.matches.length; i++) {
    const m = route.matches[i], prompt = ai.prompts.at(-1);
    const cur = t.progress.currentMatch;
    assert.equal(cur.briefing.source, "ai", `${m.id}: ${JSON.stringify(cur.briefing)}`);
    assert.deepEqual(cur.briefing.lines.map(l => l.who), ["caster", "analyst", "analyst2"]);
    assert.deepEqual(cur.briefing.lines.map(l => l.name), ["caster", "analyst", "analyst2"].map(k => DATA.broadcast[k].name));
    for (const rule of DATA.broadcast.rules) assert.ok(prompt.includes(rule), "a rule is missing: " + rule);
    for (const k of ["caster", "analyst", "analyst2"]) assert.ok(prompt.includes(`"${k}": ${DATA.broadcast[k].name}`), `${k} is missing`);
    assert.ok(!prompt.includes(route.story), "the story reaches the AI");
    assert.ok(!prompt.includes(m.history.note), "the real result reaches the AI");
    for (const x of EXCLUDED) assert.ok(!prompt.includes(x), `the excluded player (${x}) reaches the AI`);
    const map = DATA.tournament.maps.find(x => x.id === m.map);
    for (const tr of map.traits || []) assert.ok(prompt.includes(tr.text), `${m.id}: a map trait is missing`);
    const pair = ["Z", m.opponent.race[0]].sort().join("v");
    for (const e of map.edges || []) {
      const usable = e.matchup === pair && e.from <= m.history.date;
      assert.equal(prompt.includes(e.text), usable, `${m.id}: the edge "${e.text}" (${e.matchup} from ${e.from}) ${usable ? "is missing" : "is given before its day"}`);
    }
    const style = DATA.entrants.find(x => x.name === m.opponent.name)?.style;
    if (style) assert.ok(prompt.includes(style.text), `${m.id}: the opponent's style is missing`);
    else assert.match(prompt, new RegExp(`${m.opponent.name} style: \\(none given`));
    if (i < route.matches.length - 1) t = (await report(S, who, "victory")).tournament;
  }
});

test("the AI's lines are checked: a broken answer is asked for again, and the script goes in when it still breaks a rule (T144)", { skip: !enabled }, async () => {
  const who = "aicheck";
  const m = DATA.routes.Terran.matches[0];
  const known = [...m.talkingPoints, DATA.routes.Terran.player, m.opponent.name].join("\n");
  ai.stranger = DATA.entrants.map(e => e.name).find(n => !e_excluded(n) && !known.includes(n));
  function e_excluded(n) { return EXCLUDED.includes(n); }
  // a quote first, then a good answer: two calls, the AI's lines go in
  ai.mode = "quote-then-good";
  ai.calls = 0;
  let b = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
  assert.equal(b.source, "ai");
  assert.equal(ai.calls, 2);
  assert.match(ai.prompts.at(-1), /YOUR PREVIOUS ANSWER BROKE THESE RULES/);
  assert.match(ai.prompts.at(-1), /따옴표/);
  // every way of breaking a rule ends in the script after two calls
  for (const mode of ["quote", "speech", "private", "judgment", "catch", "speaker", "twice", "long", "future", "stranger", "excluded", "garbage"]) {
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

// T144 review 1: a line put in a player's mouth, by its shape, whoever the name is; and lines that only introduce the
// match still go in (the first match of the Terran route: 임요환 against 김신덕 on Neo Legacy of Char)
const BAD_LINES = [
  // the reviewer's seven
  "임요환: 오늘 반드시 이기겠습니다.",
  "김신덕 선수는 컨디션이 좋다고 하는데요.",
  "꼭 이기겠다며 의지를 보였습니다.",
  "자신 있다더군요.",
  "김신덕 선수의 말처럼 쉽지 않은 경기입니다.",
  "결국 3:2로 이기게 되는 경기죠.",
  "이윤열 선수도 와 있습니다.",
  // the same shapes in other words
  "SinDoki: 준비 많이 했습니다.",
  "관계자: 오늘 분위기가 좋습니다.",
  "김신덕 선수가 이번엔 다르다고 전했습니다.",
  "드랍십을 막을 준비가 됐냐고 묻자 웃었습니다.",
  "오늘을 기다려 왔다며 기대를 드러냈습니다.",
  "이번에는 자신 있답니다.",
  "관계자에 따르면 연습을 많이 했습니다.",
  "오늘은 임요환 선수가 승리하게 됩니다.",
  "결국 김신덕 선수가 이깁니다.",
  "이 경기는 2:1로 끝납니다.",
  "YellOw 선수와의 연습이 도움이 됐을 겁니다.",
  "최연성 선수가 객석에 보입니다."
];
const GOOD_LINES = [
  "김신덕 선수는 공격적인 운영으로 알려져 있습니다.",
  "자원 지대가 많아 확장 싸움이 중요하다고 봅니다.",
  "드랍십이 언제 어디로 들어올지 지켜보겠습니다.",
  "공격적인 선수와 수비적인 선수의 대결입니다.",
  "두 선수 모두 이번 대회 첫 경기입니다.",
  "이 경기를 이기면 조 1위에 한 걸음 다가갑니다.",
  "12시와 6시 위치에서 시작하는 경기입니다.",
  "상대 선수의 초반 견제를 어떻게 막느냐가 관건입니다.",
  "임요환 선수는 드랍십을 적극적으로 쓰는 선수로 유명합니다.",
  "많은 응원 바랍니다.",
  "적은 병력으로 많은 병력을 잡아내는 컨트롤이 강점입니다.",
  "초반 저글링을 제대로 막아야 합니다."
];

test("a line put in someone's mouth is caught by its shape (name:, reported speech, a result ahead, a name or id not given); plain introductions pass (T144 review 1)", { skip: !enabled }, async () => {
  const who = "aishape";
  for (const line of BAD_LINES) {
    ai.mode = "line"; ai.line = line; ai.calls = 0;
    const b = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
    assert.equal(b.source, "script", `passed: ${line}`);
    assert.equal(ai.calls, 2, line);
    // the retry tells the AI what broke
    assert.match(ai.prompts.at(-1), /YOUR PREVIOUS ANSWER BROKE THESE RULES[\s\S]*2번째 줄/, line);
  }
  for (const line of GOOD_LINES) {
    ai.mode = "line"; ai.line = line; ai.calls = 0;
    const b = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
    assert.equal(b.source, "ai", `blocked: ${line} ${JSON.stringify(b.note)}`);
    assert.equal(ai.calls, 1, line);
    assert.equal(b.lines[1].text, line);
  }
  // the rules in the prompt name the new shapes
  assert.match(ai.prompts.at(-1), /~다고 하는데/);
  assert.match(ai.prompts.at(-1), /"이름:"/);
  ai.mode = "good";
});

test("every written script passes the check as an AI answer: all 18 matches go in as the AI's (T144 review 1)", { skip: !enabled }, async () => {
  ai.mode = "script";
  for (const race of RACES) {
    const who = `script-${race.toLowerCase()}`;
    ai.calls = 0;
    let t = (await start(S, who, race)).tournament;
    for (let i = 0; i < DATA.routes[race].matches.length; i++) {
      const m = DATA.routes[race].matches[i];
      const b = t.progress.currentMatch.briefing;
      assert.equal(b.source, "ai", `${race} ${m.id}: ${b.note}`);
      assert.deepEqual(b.lines.map(l => l.text), m.script.map(l => l.text));
      if (i < DATA.routes[race].matches.length - 1) t = (await report(S, who, "victory")).tournament;
    }
    assert.equal(ai.calls, DATA.routes[race].matches.length, `${race}: a script was asked for again`);
  }
  ai.mode = "good";
});

test("when the next match's mission cannot be built the win stays, the match is built again once, and nothing is reported without a mission (T144 review 2)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "rebuild";
  ai.mode = "good";
  const t1 = DATA.routes.Terran.matches[0], t2 = DATA.routes.Terran.matches[1];
  const mapFile = path.join(S.ws, "scenarios", SC, "maps", `${t2.map}.scx`);
  const kept = fs.readFileSync(mapFile);
  await start(S, who, "Terran", NONE);
  let r;
  try {
    fs.writeFileSync(mapFile, Buffer.from("not a map"));
    r = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: { ...user(who), ...NONE }, body: { scenarioId: SC, outcome: "victory" } });
    assert.equal(r.status, 500, r.text);
    assert.equal(r.json.code, "tournament_build_failed");
  } finally { fs.writeFileSync(mapFile, kept); }
  let t = (await state(S, who)).json.tournament;
  assert.equal(t.progress.phase, "needs_mission");
  assert.equal(t.progress.currentMatchId, t2.id);
  assert.equal(t.progress.currentMatch.mission, null);
  assert.equal(t.progress.matches.find(m => m.id === t1.id).status, "won");
  // no report without a mission
  r = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "victory" } });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "no_mission");
  // built again, once
  r = await call(S.B, "POST", "/api/tournament/build", { headers: { ...user(who), ...NONE }, body: { scenarioId: SC } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.action, "rebuilt");
  t = r.json.tournament;
  assert.equal(t.progress.phase, "ready_to_play");
  assert.equal(t.progress.currentMatch.id, t2.id);
  assert.ok(t.progress.currentMatch.mission.downloadUrl);
  r = await call(S.B, "POST", "/api/tournament/build", { headers: user(who), body: { scenarioId: SC } });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, "mission_exists");
  assert.equal((await call(S.B, "POST", "/api/tournament/build", { headers: user("nobody"), body: { scenarioId: SC } })).json.code, "no_progress");
  const next = await report(S, who, "victory", NONE);
  assert.equal(next.action, "next_match");
});

// T149 in a tournament match: Neo Hall of Valhalla's starts are not joined on the ground, so the computer runs the melee
// script (TMCx/ZMCx/PMCx) and, from level 4, sends air waves; Ragnarok keeps the insane script and no waves.
function matchTriggers(file) {
  const chk = file + ".chk";
  const r = spawnSync("dotnet", [SCXTOOL, "dump-chk", file, chk], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const b = fs.readFileSync(chk);
  let trig = null;
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); if (n === "TRIG") trig = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  const acts = [], waves = [];
  for (let t = 0; t + 2400 <= trig.length; t += 2400) {
    const mine = [];
    for (let a = 0; a < 64; a++) {
      const o = t + 320 + a * 32, type = trig[o + 26];
      if (type) mine.push({ type, script: trig.toString("latin1", o + 20, o + 24) });
    }
    acts.push(...mine);
    if (mine.some(a => a.type === 46)) waves.push(mine);
  }
  return { base: acts.find(a => a.type === 16 && /^[TZP](MC|SU)x$/.test(a.script))?.script, waves: waves.length };
}

test("a tournament match on Neo Hall of Valhalla runs the island AI with air waves; on Ragnarok it does not (T144 review 3, T149)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "island";
  ai.mode = "good";
  const route = DATA.routes.Terran;
  let t = (await start(S, who, "Terran", NONE)).tournament;
  const seen = {};
  for (let i = 0; i < route.matches.length; i++) {
    const m = route.matches[i], cur = t.progress.currentMatch;
    if (m.map === "neo_hall_of_valhalla" || m.map === "ragnarok") {
      const tr = matchTriggers(await download(S, who, cur.mission));
      const letter = m.opponent.race[0];
      if (m.map === "neo_hall_of_valhalla") {
        assert.equal(tr.base, `${letter}MCx`, m.id);
        assert.equal(tr.waves > 0, cur.strength.builtLevel >= 4, `${m.id} level ${cur.strength.builtLevel}: ${tr.waves} waves`);
      } else {
        // joined on the ground: the script the level and style give (as the same match built alone), and no air waves
        const alone = path.join(S.ws, "..", `t144-alone-${m.id}.scx`);
        const b = spawnSync("dotnet", [SCXTOOL, "build-ladder-match", path.join(REPO, "scenarios", SC, "maps"), `${m.map}.scx`, path.dirname(alone), path.basename(alone),
          "Terran", m.start.player, m.opponent.race, m.start.opponent, String(cur.strength.builtLevel), m.strength.style], { encoding: "utf8" });
        assert.equal(b.status, 0, b.stdout + b.stderr);
        assert.doesNotMatch(b.stdout, /\[섬\]/);
        assert.equal(tr.base, matchTriggers(alone).base, m.id);
        assert.equal(tr.waves, 0, m.id);
      }
      seen[m.map] = (seen[m.map] || 0) + 1;
    }
    if (i < route.matches.length - 1) t = (await report(S, who, "victory", NONE)).tournament;
  }
  assert.ok(seen.neo_hall_of_valhalla >= 1 && seen.ragnarok >= 1, JSON.stringify(seen));
});

// T159: the match's in-game briefing, as the dump-briefing command lists it (type 5 show portrait, 6 hide, 8 transmission)
function briefingActions(file) {
  const r = spawnSync("dotnet", [SCXTOOL, "dump-briefing", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split(/\r?\n/).map(l => l.match(/type=(\d+) time=(\d+) slot=(\d+) num=\d+ unit=(\d+) .* text=(.*)$/)).filter(Boolean)
    .map(m => ({ type: +m[1], time: +m[2], slot: +m[3], unit: +m[4], text: m[5] }));
}

test("the commentators talk in the match's briefing with portraits: a slot each, a transmission a line, then they leave (T159)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "portraits";
  ai.mode = "six"; ai.calls = 0;
  const t = (await start(S, who, "Terran")).tournament;
  const b = t.progress.currentMatch.briefing;
  assert.equal(b.source, "ai", b.note);
  assert.equal(b.lines.length, 6);
  assert.equal(ai.calls, 1);
  // the prompt asks for a talk of 5~6 lines and lets them call each other
  assert.match(ai.prompts.at(-1), /5~6줄의 대화/);
  assert.match(ai.prompts.at(-1), /엄재경 해설위원/);
  const acts = briefingActions(await download(S, who, t.progress.currentMatch.mission));
  assert.ok(acts.length <= 64, `${acts.length} actions`);
  const order = ["caster", "analyst", "analyst2"];
  const shows = acts.filter(a => a.type === 5);
  // each speaker in their own slot, three different stock faces (the defaults: Civilian, Science Vessel, Battlecruiser)
  assert.deepEqual(shows.map(a => [a.slot, a.unit]), [[0, 15], [1, 9], [2, 12]]);
  const talks = acts.filter(a => a.type === 8);
  assert.equal(talks.length, 6);
  b.lines.forEach((l, i) => {
    const c = DATA.broadcast[l.who];
    assert.equal(talks[i].slot, order.indexOf(l.who), `line ${i + 1} slot`);
    assert.ok(talks[i].text.includes(`${c.name}(${c.role}): `), talks[i].text);
    // a portrait shows before its first line
    assert.ok(acts.indexOf(shows[order.indexOf(l.who)]) < acts.indexOf(talks[i]), `line ${i + 1} before its portrait`);
  });
  const hides = acts.filter(a => a.type === 6);
  assert.deepEqual(hides.map(a => a.slot).sort(), [0, 1, 2]);
  assert.ok(acts.indexOf(hides[0]) > acts.indexOf(talks.at(-1)), "they leave after the talk");
  assert.match(acts.filter(a => a.type === 3).at(-1).text, /곧 경기가 시작됩니다/);
  // seven lines are too many: asked again, then the script
  ai.mode = "seven"; ai.calls = 0;
  const s7 = (await start(S, who, "Terran")).tournament.progress.currentMatch.briefing;
  assert.equal(s7.source, "script");
  assert.equal(ai.calls, 2);
  assert.match(ai.prompts.at(-1), /3~6줄/);
  ai.mode = "good";
});

test("a portrait unit in the data is used when it is a stock face, else the default; the same unit twice still gives three faces (T159)", { skip: !enabled || !HAS_MAPS }, async () => {
  const file = path.join(S.ws, "scenarios", SC, "scenario.tournament.json");
  const kept = fs.readFileSync(file);
  const d = JSON.parse(kept.toString("utf8").replace(/^\uFEFF/, ""));
  d.broadcast.caster.portraitUnitId = 34;      // Medic: a stock face
  d.broadcast.analyst.portraitUnitId = 20;     // a named hero: not used
  d.broadcast.analyst2.portraitUnitId = 34;    // the caster's again
  try {
    fs.writeFileSync(file, JSON.stringify(d));
    ai.mode = "six";
    const t = (await start(S, "portraits2", "Terran")).tournament;
    const shows = briefingActions(await download(S, "portraits2", t.progress.currentMatch.mission)).filter(a => a.type === 5);
    assert.equal(shows[0].unit, 34);
    assert.equal(shows[1].unit, 9);
    assert.equal(new Set(shows.map(a => a.unit)).size, 3, JSON.stringify(shows));
  } finally { fs.writeFileSync(file, kept); ai.mode = "good"; }
});

test("the older data reads too: one analyst with a voice, plain-text traits, notices and fine print (T144)", { skip: !enabled }, async () => {
  const id = "starleague_old";
  const d = JSON.parse(JSON.stringify(DATA));
  d.id = id;
  delete d.selectNote;
  delete d.broadcast.analyst2;
  d.broadcast.caster = { name: "가상캐스터", role: "캐스터", voice: "빠른 말투" };
  d.broadcast.analyst = { name: "가상해설", role: "해설", voice: "차분한 말투" };
  for (const mp of d.tournament.maps) { mp.traits = `${mp.name} 시험용 특징`; delete mp.edges; }
  for (const e of d.entrants) { delete e.style; delete e.gameId; }
  for (const rt of Object.values(d.routes)) {
    rt.notice = { start: "시험용 안내", ending: "시험용 끝 안내" };
    rt.ending.finePrint = "시험용 작은 글씨";
    for (const mt of rt.matches) mt.script = mt.script.filter(l => l.who !== "analyst2");
  }
  fs.mkdirSync(path.join(S.ws, "scenarios", id), { recursive: true });
  fs.writeFileSync(path.join(S.ws, "scenarios", id, "scenario.tournament.json"), JSON.stringify(d, null, 2));
  ai.mode = "good";
  let t = (await start(S, "old1", "Zerg", {}, id)).tournament;
  assert.equal(t.selectNote, null);
  assert.equal(t.broadcast.analyst2, null);
  assert.deepEqual(t.broadcast.speakers, ["caster", "analyst"]);
  assert.equal(t.races.Zerg.notice.start, "시험용 안내");
  const cur = t.progress.currentMatch;
  assert.equal(cur.briefing.source, "ai", JSON.stringify(cur.briefing));
  assert.deepEqual(cur.briefing.lines.map(l => l.who), ["caster", "analyst", "caster"]);
  const prompt = ai.prompts.at(-1);
  assert.doesNotMatch(prompt, /^- "analyst2":/m, "a second analyst offered while the data has one");
  assert.ok(prompt.includes(`${d.tournament.maps.find(x => x.id === cur.map.id).name} 시험용 특징`));
  assert.equal(cur.matchArgs.opponentGameId, cur.opponent.name);
  // a second analyst's line is refused with one analyst
  ai.mode = "three";
  ai.calls = 0;
  t = (await start(S, "old1", "Zerg", {}, id)).tournament;
  assert.equal(t.progress.currentMatch.briefing.source, "script");
  assert.equal(ai.calls, 2);
  ai.mode = "good";
  for (let i = 0; i < 6; i++) t = (await report(S, "old1", "victory", NONE, id)).tournament;
  assert.equal(t.progress.ending.finePrint, "시험용 작은 글씨");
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
  if (HAS_MAPS) assert.ok([...(fake.buckets.get("missions")?.objects?.keys() || [])].some(k => k.startsWith(`${who}/${SC}/`)), "no mission file in Storage");
  await stopServer(s);
  fs.rmSync(path.join(s.ws, "campaign", "users"), { recursive: true, force: true });   // nothing left on this disk
  s = await startServer("tournament-sb", { supabase: true, keep: true });
  const st = await state(s, who);
  assert.equal(st.json.hasProgress, true);
  assert.equal(st.json.tournament.progress.currentMatchId, "t2");
  if (HAS_MAPS) {
    const dl = await call(s.B, "GET", st.json.tournament.progress.currentMatch.mission.downloadUrl, { headers: user(who), raw: true });
    assert.equal(dl.status, 200, "the mission file does not come back from Storage");
  }
  // a war campaign of the same account keeps its own row, and the war read of the tournament row finds nothing
  assert.equal((await call(s.B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: user(who) })).status, 404);
  const war = await call(s.B, "POST", "/api/start-campaign", { headers: user(who), body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10, enableVoice: false } });
  assert.equal(war.status, 200, war.text);
  assert.equal((await state(s, who)).json.tournament.progress.currentMatchId, "t2");
  await stopServer(s);
});
