// T144: the tournament scenario type on the server (docs/TOURNAMENT_SCENARIO.md 13): start, report (wins only, T186), the
// ending, the bracket with results hidden by the match day, saves (local files and Supabase), the pre-match briefing
// (T162: the caster's one line and two objectives from the data, no AI: a fake AI counts any call), and the list (T170: public
// online too, scenario.json with "type": "tournament"). Online play with accounts is tested at the end (T170).
// The match missions are built on the four maps in scenarios/starleague_2001/maps/ (T148).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const { call, looksLikeScx, login } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const LOCAL_BASE = process.env.SCI_LOCAL_BASE;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const SC = "starleague_2001";
const REPO = path.resolve(__dirname, "..", "..");
const DATA = JSON.parse(fs.readFileSync(path.join(REPO, "scenarios", SC, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
const HAS_MAPS = fs.existsSync(path.join(REPO, "scenarios", SC, "maps", "ragnarok.scx"));
const RACES = ["Terran", "Zerg", "Protoss"];

const servers = [];
let fake, fakeAi;
const ai = { calls: 0, prompts: [] };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// ---- fake AI: a tournament match calls no AI (T162); any call is counted ----
function answer(prompt) {
  ai.calls++;
  ai.prompts.push(prompt);
  return "{}";
}

// T162: the match names of the three routes, from the stage and the bracketRef (a group game's number, a semi's group)
const STAGES = {
  Terran: ["16강 A조 5경기", "8강 B조 2경기", "4강 B조", "결승 1세트", "결승 2세트", "결승 3세트"],
  Zerg: ["16강 B조 2경기", "8강 B조 5경기", "4강 A조", "결승 1세트", "결승 2세트", "결승 3세트"],
  Protoss: ["16강 B조 3경기", "8강 A조 2경기", "4강 A조", "결승 1세트", "결승 2세트", "결승 3세트"]
};
const mapName = id => DATA.tournament.maps.find(x => x.id === id).name;
// T196: the game's copy puts the races after the names ("임요환(T)"); the web's copy (the tournament view) does not
const RACE_MARK = { Terran: "(T)", Protoss: "(P)", Zerg: "(Z)" };
const marks = (race, i, races) => races ? [RACE_MARK[race], RACE_MARK[DATA.routes[race].matches[i].opponent.race]] : ["", ""];
const casterLine = (race, i, races = false) => {
  const m = DATA.routes[race].matches[i], [me, them] = marks(race, i, races);
  return `캐스터: 코카콜라 스타리그 ${STAGES[race][i]}, ${DATA.routes[race].player}${me} 선수와 ${m.opponent.name}${them} 선수의 경기를 ${mapName(m.map)}에서 지금부터 시작하겠습니다!`;
};
const objectives = (race, i, races = false) => {
  const [me, them] = marks(race, i, races);
  return [
    `코카콜라 스타리그 ${STAGES[race][i]} ${DATA.routes[race].player}${me}(당신) vs ${DATA.routes[race].matches[i].opponent.name}${them}`,
    "상대에게 GG를 받아내고 승리하세요."
  ];
};

async function startServer(name, { online = false, supabase = false, keep = false, env: extraEnv = {} } = {}) {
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
  Object.assign(env, extraEnv);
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

let S;   // the main test server: local, debug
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
// T182: a match's starts are drawn each time its file is made: two different corners, not a pair the map's data excludes
const CORNERS = ["SW", "NW", "NE", "SE"];
function startOk(mapId, s) {
  const map = DATA.tournament.maps.find(x => x.id === mapId) || {};
  const bad = (map.excludedStarts || []).some(e => e.pair.includes(s.player) && e.pair.includes(s.opponent));
  return CORNERS.includes(s.player) && CORNERS.includes(s.opponent) && s.player !== s.opponent && !bad;
}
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
// T192: the victory code a match file shows after the win (0 none), read from the file as the player reads it on screen
function codeIn(file) {
  const r = spawnSync("dotnet", [SCXTOOL, "victory-code", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()).code;
}
async function matchCode(s, who, mission, headers) {
  const r = await call(s.B, "GET", mission.downloadUrl, { headers: headers || user(who), raw: true });
  assert.equal(r.status, 200);
  const file = path.join(s.ws, "..", `t192-${who}-${mission.fileName}`);
  fs.writeFileSync(file, r.bytes);
  return String(codeIn(file));
}

test("the tournament is listed locally and online, between Earth Invasion and Three Kingdoms (T144, T170)", { skip: !enabled }, async () => {
  const order = ["taros_iv", "valkarion_sector", "earth_invasion", SC, "three_kingdoms"];
  // locally: the shared test server and this one, with no setting
  const sh = await call(LOCAL_BASE, "GET", "/api/scenarios", { headers: user("list1") });
  assert.deepEqual(sh.json.scenarios.map(x => x.id), order);
  const pl = await call(S.B, "GET", "/api/scenarios", { headers: user("list1") });
  assert.deepEqual(pl.json.scenarios.map(x => x.id), order);
  const t = pl.json.scenarios.find(x => x.id === SC);
  assert.equal(t.type, "tournament");
  assert.equal(t.matchCount, 6);
  assert.equal(t.selectNote, DATA.selectNote);
  assert.deepEqual(t.playableRaces, RACES);
  assert.ok(pl.json.scenarios.filter(x => x.id !== SC).every(x => x.type === "war"), "a war campaign without type war");
  // the old switch does nothing now
  const off = await startServer("tournament-off", { env: { SCX_TOURNAMENT_PREVIEW: "0" } });
  assert.ok((await call(off.B, "GET", "/api/scenarios", { headers: user("list1") })).json.scenarios.some(x => x.id === SC), "hidden by the old switch");
  await stopServer(off);
  // online, a guest sees it too (in the same order)
  const on = await startServer("tournament-online-list", { online: true });
  const ol = await call(on.B, "GET", "/api/scenarios", { headers: { "X-Guest-Id": "a".repeat(32) } });
  assert.equal(ol.status, 200, ol.text);
  assert.deepEqual(ol.json.scenarios.map(x => x.id), order);
  await stopServer(on);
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
    const calls = ai.calls;
    let r = await start(S, who, race);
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
      assert.ok(startOk(m.map, cur.start), JSON.stringify(cur.start));
      assert.equal(cur.strength.tier, m.strength.tier);
      assert.equal(cur.strength.builtLevel, m.strength.tier);
      assert.equal(cur.attempt, 1);
      const opp = DATA.entrants.find(e => e.name === m.opponent.name);
      assert.equal(cur.matchArgs.opponentName, m.opponent.name);
      assert.equal(cur.matchArgs.opponentGameId, opp?.gameId || m.opponent.name, "the opponent's gameId, else the name");
      assert.equal(cur.matchArgs.playerName, route.player);
      assert.equal(cur.matchArgs.decidesTitle, i === route.matches.length - 1);
      // T162: the caster's one line and the two objectives, from the data
      assert.deepEqual(cur.briefing, { line: casterLine(race, i), objectives: objectives(race, i) });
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
    assert.equal(ai.calls, calls, "a tournament match called the AI");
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

test("a defeat is not reported: 400 bad_outcome, nothing saved, the same file played again; no AI call (T144, T186)", { skip: !enabled }, async () => {
  const who = "retry1";
  const before = ai.calls;
  let r = await start(S, who, "Zerg");
  const first = r.tournament.progress.currentMatch;
  assert.equal(first.briefing.line, casterLine("Zerg", 0));
  // T162: no AI field and no trial in the answer
  for (const k of ["aiUsed", "aiSource", "trial", "aiNote"]) assert.ok(!(k in r), `${k} in the answer`);
  assert.equal(ai.calls, before);
  for (let i = 0; i < 2; i++) {
    const lost = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "defeat" } });
    assert.equal(lost.status, 400, lost.text);
    assert.equal(lost.json.code, "bad_outcome");
    assert.ok(!("newMission" in lost.json));
  }
  const kept = (await state(S, who)).json.tournament.progress;
  let cur = kept.currentMatch;
  assert.equal(cur.id, first.id);
  assert.equal(cur.attempt, 1, "a loss was counted");
  assert.equal(cur.mission.fileName, first.mission.fileName);
  assert.equal(cur.mission.generatedAtUtc, first.mission.generatedAtUtc, "the match was made again");
  assert.deepEqual(cur.start, first.start);
  assert.ok(startOk(cur.map.id, cur.start));
  assert.deepEqual(cur.briefing, first.briefing);
  assert.equal(kept.results.length, 0, "a result was saved");
  assert.equal(kept.matches[0]?.losses ?? 0, 0);
  assert.equal(ai.calls, before, "the AI was asked");
  if (HAS_MAPS) {
    const file = await download(S, who, cur.mission);
    const chk = spawnSync("dotnet", [SCXTOOL, "check-mission", file], { encoding: "utf8" });
    assert.equal(chk.status, 0, chk.stdout + chk.stderr);
  }
  r = await report(S, who, "victory");
  assert.equal(r.action, "next_match");
  assert.equal(r.tournament.progress.matches[0].wins, 1);
  assert.equal(ai.calls, before);
  assert.equal(r.tournament.progress.results.length, 1);
  // a report without a replay (no debugWin) on this PC: there is none (T192: with the match's code; without it, it is
  // refused before the replay is looked for)
  const m2 = r.tournament.progress.currentMatch.mission;
  const victoryCode = HAS_MAPS ? await matchCode(S, who, m2) : undefined;
  if (HAS_MAPS) {
    assert.equal(m2.needsVictoryCode, true);
    const nc = await call(S.B, "POST", "/api/tournament/report", { headers: user(who), body: { scenarioId: SC, outcome: "victory" } });
    assert.equal(nc.status, 400, nc.text);
    assert.equal(nc.json.code, "victory_code_required");
  }
  const nr = await call(S.B, "POST", "/api/tournament/report", { headers: user(who), body: { scenarioId: SC, outcome: "victory", victoryCode } });
  assert.equal(nr.status, 404, nr.text);
  const bad = await call(S.B, "POST", "/api/tournament/report?debugWin=true", { headers: user(who), body: { scenarioId: SC, outcome: "draw" } });
  assert.equal(bad.status, 400);
  const noRace = await call(S.B, "POST", "/api/tournament/start", { headers: user(who), body: { scenarioId: SC, race: "Robot" } });
  assert.equal(noRace.status, 400);
  assert.equal(noRace.json.code, "race_not_playable");
});

test("when the next match's mission cannot be built the win stays, the match is built again once, and nothing is reported without a mission (T144 review 2)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "rebuild";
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
// script (TMCx/ZMCx/PMCx) and, from level 4, sends air waves; Ragnarok no waves (T187: the melee script there too).
const AIR = new Set([8, 12, 43, 44, 47, 62, 70]);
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
      if (type) mine.push({ type, script: trig.toString("latin1", o + 20, o + 24), u: trig.readUInt16LE(o + 24) });
    }
    acts.push(...mine);
    // an air wave: air units made and sent (T179: bases' and defenses' triggers send Men; T187: the early attack is ground)
    if (mine.some(a => a.type === 44 && AIR.has(a.u)) && mine.some(a => a.type === 46)) waves.push(mine);
  }
  return { base: acts.find(a => a.type === 16 && /^[TZP](MC|SU)x$/.test(a.script))?.script, waves: waves.length };
}

test("a tournament match on Neo Hall of Valhalla runs the island AI with air waves; on Ragnarok it does not (T144 review 3, T149)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "island";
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
          "Terran", cur.start.player, m.opponent.race, cur.start.opponent, String(cur.strength.builtLevel), m.strength.style], { encoding: "utf8" });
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

test("the match's briefing is the caster's one line with no portrait for 30 seconds, and the objectives are the match and the gg (T162, T170)", { skip: !enabled || !HAS_MAPS }, async () => {
  const who = "one-line";
  const t = (await start(S, who, "Terran")).tournament;
  const file = await download(S, who, t.progress.currentMatch.mission);
  const acts = briefingActions(file);
  // no portrait, no transmission: the objectives (type 4) and one text message (type 3)
  assert.equal(acts.filter(a => a.type === 5 || a.type === 6 || a.type === 8).length, 0, JSON.stringify(acts));
  assert.equal(acts.filter(a => a.type === 3).length, 1);
  assert.equal(acts.filter(a => a.type === 4).length, 1);
  // the whole texts, as verify lists the briefing (dump-briefing cuts them at 50 characters)
  const v = spawnSync("dotnet", [SCXTOOL, "verify", file], { encoding: "utf8" });
  const brief = v.stdout.split(/\r?\n/).map(l => l.replace(/[\x01-\x1f]/g, ""));
  assert.ok(brief.some(l => /\] Text\(30000ms\): /.test(l) && l.endsWith(`): ${casterLine("Terran", 0, true)}`)), "the caster's line, 30 seconds (T170)");
  // T170: the briefing waits as long as the text shows (a briefing Wait counts real milliseconds), past the 20-second cap of other briefings
  assert.ok(brief.some(l => /\] Wait\(30000ms\)$/.test(l)), "no 30-second wait");
  assert.ok(brief.some(l => l.endsWith(`MissionObjectives: ${objectives("Terran", 0, true).join(" / ")}`)), "the objectives");
  // the game shows the same objectives string; the defeat line is gone
  assert.ok(/SetMissionObjectives/.test(v.stdout));
  assert.doesNotMatch(v.stdout, /건물이 모두 파괴되면/);
});

test("the older data reads too: commentators, scripts and traits are left alone, no short name gives the full name, notices and fine print (T144, T162)", { skip: !enabled }, async () => {
  const id = "starleague_old";
  const d = JSON.parse(JSON.stringify(DATA));
  d.id = id;
  delete d.selectNote;
  delete d.tournament.shortName;
  d.broadcast = { caster: { name: "가상캐스터", role: "캐스터", voice: "빠른 말투" }, analyst: { name: "가상해설", role: "해설" }, rules: ["시험용 규칙"] };
  for (const mp of d.tournament.maps) { mp.traits = `${mp.name} 시험용 특징`; }
  for (const e of d.entrants) { e.style = "시험용 스타일"; delete e.gameId; }
  for (const rt of Object.values(d.routes)) {
    rt.notice = { start: "시험용 안내", ending: "시험용 끝 안내" };
    rt.ending.finePrint = "시험용 작은 글씨";
    for (const mt of rt.matches) { mt.script = [{ who: "caster", text: "시험용 대본" }]; mt.talkingPoints = ["시험용"]; }
  }
  fs.mkdirSync(path.join(S.ws, "scenarios", id), { recursive: true });
  fs.writeFileSync(path.join(S.ws, "scenarios", id, "scenario.json"), JSON.stringify(d, null, 2));
  const calls = ai.calls;
  let t = (await start(S, "old1", "Zerg", {}, id)).tournament;
  assert.equal(t.selectNote, null);
  assert.ok(!("broadcast" in t), "the commentators are shown");
  assert.equal(t.races.Zerg.notice.start, "시험용 안내");
  const cur = t.progress.currentMatch;
  assert.equal(cur.briefing.line, casterLine("Zerg", 0).replace("코카콜라 스타리그", DATA.tournament.name));
  assert.ok(!JSON.stringify(t).includes("시험용 대본") && !JSON.stringify(t).includes("가상캐스터"), "the old script or commentator is shown");
  assert.equal(cur.matchArgs.opponentGameId, cur.opponent.name);
  assert.equal(ai.calls, calls);
  for (let i = 0; i < 6; i++) t = (await report(S, "old1", "victory", NONE, id)).tournament;
  assert.equal(t.progress.ending.finePrint, "시험용 작은 글씨");
});

test("a saved tournament goes on after the server restarts; war campaigns and the tournament do not touch each other (T144)", { skip: !enabled }, async () => {
  const who = "resume1";
  await start(S, who, "Protoss", NONE);
  await report(S, who, "victory", NONE);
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
  assert.equal(p.currentMatch.attempt, 1);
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

// ---- T170: online (Supabase, accounts) ----

// A replay the server's analyzer reads: the id, a 633-byte header and an empty command list, each stored raw.
function fakeReplay() {
  const section = buf => { const h = Buffer.alloc(12); h.writeUInt32LE(0, 0); h.writeUInt32LE(1, 4); h.writeUInt32LE(buf.length, 8); return Buffer.concat([h, buf]); };
  return Buffer.concat([section(Buffer.from("reRS")), section(Buffer.alloc(633)), section(Buffer.alloc(4))]).toString("base64");
}

test("online: accounts play the tournament to the end with uploaded replays, each account its own progress, guests only look (T170)", { skip: !enabled || !HAS_MAPS }, async () => {
  let on = await startServer("tournament-online", { online: true, supabase: true });
  const guest = { "X-Guest-Id": "b".repeat(32) };
  const A = await login(on.B, "t170-a"), B = await login(on.B, "t170-b");
  const post = (h, p, body) => call(on.B, "POST", `/api/tournament/${p}`, { headers: h, body: { scenarioId: SC, ...body } });
  const st = h => call(on.B, "GET", `/api/tournament/state?scenarioId=${SC}`, { headers: h });
  const replay = { replayBase64: fakeReplay(), replayFileName: "LastReplay.rep" };

  // a guest sees the tournament and its bracket, but starts nothing
  const g0 = await st(guest);
  assert.equal(g0.status, 200, g0.text);
  assert.equal(g0.json.hasProgress, false);
  for (const p of ["start", "report", "build"]) {
    const r = await post(guest, p, { race: "Terran", outcome: "victory" });
    assert.equal(r.status, 401, `${p}: ${r.text}`);
    assert.equal(r.json.error, "login_required", p);
  }
  assert.equal((await post({}, "start", { race: "Terran" })).status, 401, "no identity");

  // an account starts: the mission is built online, kept in Storage, not put in any folder of the server
  let r = await post(A.headers, "start", { race: "Terran" });
  assert.equal(r.status, 200, r.text);
  let cur = r.json.tournament.progress.currentMatch;
  assert.equal(cur.id, "t1");
  assert.equal(cur.mission.simulated, false);
  assert.ok(!cur.mission.deployPath, "online the server deploys nowhere");
  assert.deepEqual(cur.briefing, { line: casterLine("Terran", 0), objectives: objectives("Terran", 0) });
  const first = cur.mission.fileName;
  const dl = await call(on.B, "GET", cur.mission.downloadUrl, { headers: A.headers, raw: true });
  assert.equal(dl.status, 200);
  assert.ok(looksLikeScx(dl.bytes), "not a mission file");
  // nobody else gets the file, reads or moves the progress
  assert.equal((await call(on.B, "GET", cur.mission.downloadUrl, { headers: B.headers, raw: true })).status, 404);
  assert.equal((await call(on.B, "GET", cur.mission.downloadUrl, { headers: guest, raw: true })).status, 404);
  assert.equal((await st(B.headers)).json.hasProgress, false);
  assert.equal((await st({ ...guest, "X-User-Id": A.userId })).json.hasProgress, false, "X-User-Id is honoured online");
  assert.equal((await post(B.headers, "report", { outcome: "victory", ...replay })).status, 404);
  assert.equal((await post(B.headers, "build", {})).status, 404);

  // T192: a win without the match's code is refused (before the replay is looked for)
  const code1 = await matchCode(on, "t170-a", cur.mission, A.headers);
  assert.ok(Number(code1) >= 1000, "no code in the first match");
  r = await post(A.headers, "report", { outcome: "victory", ...replay });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, "victory_code_required");
  // no replay: the server has no LastReplay.rep online, so the page asks for the file (a 404 without a code)
  r = await post(A.headers, "report", { outcome: "victory", victoryCode: code1 });
  assert.equal(r.status, 404, r.text);
  assert.ok(!r.json.code, r.text);
  assert.equal((await call(on.B, "POST", "/api/tournament/report?debugWin=true", { headers: A.headers, body: { scenarioId: SC, outcome: "victory" } })).status, 403);
  // a lost match is not reported, even with its replay (T186): the same match and file, nothing saved
  r = await post(A.headers, "report", { outcome: "defeat", ...replay });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.code, "bad_outcome");
  cur = (await st(A.headers)).json.tournament.progress.currentMatch;
  assert.equal(cur.attempt, 1);
  assert.equal(cur.mission.fileName, first);
  // six wins with replays and the codes the files show (none in the last): the title
  let m = cur.mission;
  for (let i = 0; i < 6; i++) {
    const victoryCode = await matchCode(on, "t170-a", m, A.headers);
    assert.equal(victoryCode === "0", i === 5, `match ${i + 1}: code ${victoryCode}`);
    r = await post(A.headers, "report", { outcome: "victory", ...replay, ...(i < 5 ? { victoryCode } : {}) });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.action, i === 5 ? "champion" : "next_match");
    if (i < 5) {
      m = r.json.tournament.progress.currentMatch.mission;
      assert.equal((await call(on.B, "GET", m.downloadUrl, { headers: A.headers, raw: true })).status, 200, `match ${i + 2} file`);
    }
  }
  const p = r.json.tournament.progress;
  assert.equal(p.phase, "champion");
  assert.equal(p.ending.text, DATA.routes.Terran.ending.text);
  const la = (await call(on.B, "GET", "/api/scenarios", { headers: A.headers })).json.scenarios.find(x => x.id === SC);
  assert.equal(la.completed, true);
  assert.equal(la.playerRace, "Terran");
  assert.equal((await call(on.B, "GET", "/api/scenarios", { headers: B.headers })).json.scenarios.find(x => x.id === SC).hasProgress, false);
  // the progress is the account's row in campaign_states, the files under its own folder in Storage
  const row = (fake.tables.get("campaign_states") || []).find(x => x.user_id === A.userId && x.scenario_id === SC);
  assert.ok(row && row.world_state_json.stateType === "tournament" && row.world_state_json.champion === true, "no champion row");
  assert.ok([...fake.buckets.get("missions").objects.keys()].some(k => k.startsWith(`${A.userId}/${SC}/`)), "no mission file in Storage");

  // B plays its own: A's title stays
  assert.equal((await post(B.headers, "start", { race: "Zerg" })).status, 200);
  assert.equal((await st(A.headers)).json.tournament.progress.phase, "champion");
  // after a restart with nothing on the disk, both come back from Supabase
  await stopServer(on);
  fs.rmSync(path.join(on.ws, "campaign", "users"), { recursive: true, force: true });
  on = await startServer("tournament-online", { online: true, supabase: true, keep: true });
  assert.equal((await st(A.headers)).json.tournament.progress.phase, "champion");
  assert.equal((await st(B.headers)).json.tournament.progress.race, "Zerg");
  // starting over: A's reset clears A's only, and a new start works
  assert.equal((await call(on.B, "POST", "/api/reset-campaign", { headers: A.headers, body: { scenarioId: SC } })).status, 200);
  assert.equal((await st(A.headers)).json.hasProgress, false);
  assert.equal((await st(B.headers)).json.hasProgress, true);
  r = await post(A.headers, "start", { race: "Protoss" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.tournament.progress.currentMatchId, "p1");
  await stopServer(on);
});

test("the Docker image takes the tournament's data and maps (T170)", () => {
  const docker = fs.readFileSync(path.join(REPO, "Dockerfile"), "utf8");
  assert.match(docker, /^COPY scenarios\/ \/app\/workspace\/scenarios\/$/m);
  const ignored = fs.readFileSync(path.join(REPO, ".dockerignore"), "utf8").split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith("#"));
  for (const x of ignored) assert.ok(!/^(\*\*\/)?(scenarios|\*\.scx|\*\.json|maps)\b/.test(x), `.dockerignore leaves out ${x}`);
  // the files are in Git, so the image built from the repository has them
  const tracked = spawnSync("git", ["ls-files", `scenarios/${SC}`], { cwd: REPO, encoding: "utf8" }).stdout.split(/\r?\n/).filter(Boolean);
  assert.ok(tracked.includes(`scenarios/${SC}/scenario.json`), "scenario.json is not in Git");
  for (const m of DATA.tournament.maps) assert.ok(tracked.some(f => f.startsWith(`scenarios/${SC}/maps/`) && f.endsWith(".scx") && f.includes(m.id)), `${m.id} map is not in Git`);
});

test("a tournament started again after a reset draws its starts anew; builds at once keep the server log (T182, T186)", { skip: !enabled }, async () => {
  const before = ai.calls;
  // one player: reset and a new start, several times; more than one pair, never an excluded one
  const who = "resetstarts";
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    await call(S.B, "POST", "/api/reset-campaign", { headers: user(who), body: { scenarioId: SC } });
    const cur = (await start(S, who, "Terran", NONE)).tournament.progress.currentMatch;
    assert.equal(cur.attempt, 1);
    assert.ok(startOk(cur.map.id, cur.start), JSON.stringify(cur.start));
    seen.add(`${cur.start.player}-${cur.start.opponent}`);
  }
  assert.ok(seen.size >= 2, `one pair for six new starts: ${[...seen]}`);
  // three players at once: each builds with the builder's log silenced for its own request only (QuietConsole)
  const three = ["starts1", "starts2", "starts3"];
  const answers = await Promise.all(three.map(w => call(S.B, "POST", "/api/tournament/start", { headers: { ...user(w), ...NONE }, body: { scenarioId: SC, race: "Zerg" } })));
  for (const r of answers) assert.equal(r.status, 200, r.text);
  assert.equal(ai.calls, before, "the AI was asked");
  // the log goes on after them (a later request's line is there)
  const mark = fs.readFileSync(S.logFile, "utf8").length;
  await report(S, three[0], "victory", NONE);
  await new Promise(r => setTimeout(r, 300));
  const log = fs.readFileSync(S.logFile, "utf8").slice(mark);
  assert.match(log, /\[대회\] z1 승리/, "the server log stopped after the overlapping builds");
  // the API that only moved the starts is gone
  const gone = await call(S.B, "POST", "/api/mission/new-starts", { headers: { ...user(who), ...NONE }, body: { scenarioId: SC } });
  assert.equal(gone.status, 404);
  assert.notEqual(gone.json?.code, "no_progress");
});
