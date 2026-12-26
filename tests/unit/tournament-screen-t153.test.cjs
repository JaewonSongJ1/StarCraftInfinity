// T153: the tournament scenario type in the game screens (docs/DESIGN_GUIDE.md 7, docs/TOURNAMENT_SCENARIO.md 13).
//  - the scenario list takes a tournament entry from /api/scenarios without a definition;
//  - the bracket picture draws what the server sends (empty seats, the player's path, the current match,
//    scores only when a set is shown, the champion) and puts every server name in as text;
//  - the inspector and mission panel use the war room's markup with the match words, no attempt count (T185);
//  - starting over or changing race with a tournament in progress asks first; "경기 결과 업데이트" reports a win
//    straight away with outcome "victory" only (T185: a lost match is not reported); the war screens stay as they were.
// Loads the real client scripts (app code included) into a sandbox with a catch-all fake DOM.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

function stub() {
  const kept = {};
  return new Proxy(function () {}, {
    get(t, k) {
      if (k in kept) return kept[k];
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return function* () {};
      if (k === "then" || typeof k === "symbol") return undefined;
      if (k === "length") return 0;
      return stub();
    },
    set(t, k, v) { kept[k] = v; return true; },
    apply() { return stub(); }
  });
}

function element() {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "_fire") return async type => { for (const fn of listeners[type] || []) await fn({ preventDefault() {}, target: el }); };
      if (k === "dataset") return (t.dataset = t.dataset || {});
      if (k in t) return t[k];
      return base[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return el;
}

function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { _map: m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}

// The local build (no account needed, the server deploys into its own Maps folder). routes: url prefix
// -> (opts) => { status, body }.
function loadApp({ routes = {}, local = memoryStorage(), protocol = "http:" } = {}) {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      return docBase[k];
    }
  });
  const calls = [];
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: local, sessionStorage: memoryStorage(),
    location: { protocol, hostname: "localhost", search: "", href: `${protocol}//x/index.html`, origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async (url, opts = {}) => {
      calls.push({ url: String(url), opts });
      for (const [prefix, fn] of Object.entries(routes)) {
        if (String(url).startsWith(prefix)) {
          const r = await fn(opts);
          return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  const json = code => JSON.parse(run(`JSON.stringify(${code})`));
  return { run, json, el: id => sandbox.document.getElementById(id), calls, local };
}

const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const SC_ID = "starleague_2001";
const ODD = "[NC]<b>Ye`ll&Ow)";   // an id-like name with the characters the task names, and markup

const LIST_ENTRY = {
  id: SC_ID, name: "2001 스타리그", subtitle: "대진표를 따라 우승까지", description: "설명 <i>그대로</i>", selectNote: "안내 한 줄",
  type: "tournament", status: "draft", playableRaces: ["Terran", "Zerg", "Protoss"], matchCount: 6,
  hasProgress: false, completed: false, completedMissions: 0, playerRace: ""
};

const group = (id, members, games, advanced = null) => ({ id, members, games, rematch: null, advanced, ref: `ro16.${id}`, note: null });
const game = (id, a, b, winner, status) => ({ id, date: "2001-07-13", map: null, a, b, winner, ref: `x.${id}`, status });

// A tournament as the server sends it (13.2): the Terran player before the first match, or later.
function tournament({ attempt = 1, phase = "ready_to_play", stage = "ro16", entrants = true } = {}) {
  const champion = phase === "champion";
  const ro16 = [
    group("A", ["임요환", ODD, "기록 제외", "김신덕"], [game("g1", "임요환", ODD, "임요환", "played"), game("g5", "김신덕", "임요환", null, champion ? "player_win" : "current")],
      champion ? ["임요환", "김신덕"] : null),
    group("B", ["박정석", "조정현", "홍진호", "김정민"], [game("g1", "박정석", "조정현", null, "upcoming")]),
    group("C", ["이창훈", "이윤재", "장진남", "변길섭"], []),
    group("D", ["임성춘", "이근택", "박경태", "정유석"], [])
  ];
  const seatedLater = champion || stage !== "ro16";
  const ro8 = [
    { id: "A", members: seatedLater ? ["임요환", "조정현", "장진남", "이근택"] : null, games: [], rematch: null, advanced: champion ? ["임요환", "조정현"] : null },
    { id: "B", members: seatedLater ? ["홍진호", "박정석", "변길섭", "임성춘"] : null, games: [], rematch: null, advanced: champion ? ["홍진호", "박정석"] : null }
  ];
  const series = (id, a, b, sets, winner) => ({ id, date: "2001-08-24", a, b, sets, score: [sets.filter(s => s.winner === a).length, sets.filter(s => s.winner === b).length], winner, status: "upcoming" });
  const semi = champion
    ? [series("A", "임요환", "조정현", [{ set: 1, winner: "임요환", status: "played" }, { set: 2, winner: "임요환", status: "player_win" }], "임요환"),
       series("B", "홍진호", "박정석", [{ set: 1, winner: "홍진호", status: "played" }], "홍진호")]
    : [series("A", null, null, [{ set: 1, winner: null, status: "upcoming" }], null), series("B", null, null, [{ set: 1, winner: null, status: "upcoming" }], null)];
  const fin = champion
    ? series("final", "임요환", "홍진호", [1, 2, 3].map(n => ({ set: n, winner: "임요환", status: "player_win" })), "임요환")
    : series("final", null, null, [1, 2, 3].map(n => ({ set: n, winner: null, status: "upcoming" })), null);
  return {
    scenarioId: SC_ID, name: "2001 스타리그", subtitle: "부제", description: "설명", status: "draft", selectNote: "안내 한 줄",
    info: { name: "스타리그", endingName: "코카콜라 <스타리그>", stages: [{ id: "ro16", name: "16강" }, { id: "ro8", name: "8강" }, { id: "semi", name: "4강" }, { id: "third", name: "3·4위전" }, { id: "final", name: "결승" }] },
    races: {
      Terran: { player: { name: "임요환", race: "Terran" }, history: "real", story: "TERRAN-STORY 실제로는 재경기까지", notice: null },
      Zerg: { player: { name: "홍진호", race: "Zerg" }, history: "alternate", story: "ZERG-STORY 이 편에서는", notice: null },
      Protoss: { player: { name: "박정석", race: "Protoss" }, history: "alternate", story: "PROTOSS-STORY 가정", notice: null }
    },
    entrants: entrants ? [
      { name: "임요환", race: "Terran" }, { name: ODD, race: "Zerg" }, { name: "기록 제외", race: "Zerg", excluded: true }, { name: "김신덕", race: "Zerg" },
      { name: "박정석", race: "Protoss" }, { name: "조정현", race: "Terran" }, { name: "홍진호", race: "Zerg" }, { name: "김정민", race: "Terran" }
    ] : undefined,
    progress: {
      race: "Terran", player: { name: "임요환", race: "Terran" }, history: "real", phase,
      currentMatchId: champion ? null : "t1", today: champion ? "2001-09-08" : "2001-07-13", wins: champion ? 6 : 0, totalMatches: 6,
      matches: [],
      currentMatch: champion ? null : {
        id: "t1", stageName: "16강 A조", set: null, date: "2001-07-13", opponent: { name: "김신덕", race: "Zerg" }, map: { id: "m", name: "네오 <레가시>" },
        attempt,
        mission: { fileName: "SL01_Terran_Ro16.scx", downloadUrl: "/api/missions/download?x", deployPath: "C:/sc/Maps\\SCInfinity_Starleague2001\\SL01_Terran_Ro16.scx", generatedAtUtc: "2026-12-24T00:00:00Z" },
        briefing: { line: "캐스터: <img src=x onerror=alert(1)> 만납니다.", objectives: ["코카콜라 스타리그 16강 A조 5경기 임요환(당신) vs 김신덕", "상대에게 GG를 받아내고 승리하세요."] }
      },
      ending: champion ? { text: "임요환 선수가 <스타리그>에서 우승하였습니다.", finePrint: null } : null,
      results: []
    },
    bracket: { stages: [
      { id: "ro16", groups: ro16, seated: true },
      { id: "ro8", groups: ro8, seated: seatedLater },
      { id: "semi", series: semi, seated: champion },
      { id: "final", series: [fin], seated: champion }
    ] }
  };
}

function loadReady(extraRoutes = {}) {
  const routes = {
    "/api/state": () => ({ status: 200, body: { ok: true, mapsDirExists: true, settings: {} } }),
    "/api/scenarios": () => ({ status: 200, body: { ok: true, scenarios: [LIST_ENTRY] } }),
    ...extraRoutes
  };
  const app = loadApp({ routes });
  // The sign-in, AI limit and Maps folder checks have their own tests: here they let the start go on.
  app.run(`ensureSignedInForOnlinePlay = () => true; confirmAiForNextMission = async () => true; ensureMissionFolderReady = async () => true; tryAutoDeployMissionToLocalFolder = async () => {};`);
  return app;
}

test("the scenario list takes a tournament entry that has no definition", async () => {
  const app = loadReady({ "/api/scenarios": () => ({ status: 200, body: { ok: true, scenarios: [{ ...LIST_ENTRY, hasProgress: true, playerRace: "Zerg" }] } }) });
  assert.equal(await app.run("syncServerScenariosSummary()"), true);
  const sc = app.json(`SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)})`);
  assert.equal(sc.type, "tournament");
  assert.equal(sc.arc, "대진표를 따라 우승까지");
  assert.deepEqual([sc.nodes, sc.factions, sc.heroes], [[], [], []]);
  assert.equal(app.run(`progressMap[${JSON.stringify(SC_ID)}]`), true);
  assert.equal(app.run(`raceMap[${JSON.stringify(SC_ID)}]`), "Zerg");
  assert.equal(app.run(`isTournamentScenario(getScenario())`), app.run(`activeScenarioId === ${JSON.stringify(SC_ID)}`));
  // war scenarios are not tournaments
  const war = loadApp();
  assert.equal(war.run(`SCENARIOS.some(s => isTournamentScenario(s))`), false);
});

test("the bracket before the first match: player row, current match, opponent, empty seats, names as text", () => {
  const app = loadReady();
  app.run(`var T0 = ${JSON.stringify(tournament())}`);
  const svg = String(app.run("buildTournamentBracketSvg(T0)"));
  assert.ok(svg.startsWith('<svg id="bracketMap" viewBox="0 0 860 500"'));
  // every server name goes in as text
  assert.equal(svg.includes("<b>"), false);
  assert.ok(svg.includes("[NC]&lt;b&gt;Ye`ll&amp;Ow)"));
  // one current box with the "지금" tag, the player row, the opponent row dashed
  assert.equal((svg.match(/class="box now"/g) || []).length, 1);
  assert.equal((svg.match(/>지금</g) || []).length, 1);
  assert.equal((svg.match(/class="row me"/g) || []).length, 1);
  assert.equal((svg.match(/class="row opp"/g) || []).length, 1);
  // seats not filled yet: 8강 two groups of 4, 4강 two of 2, 결승 2 = 14 empty rows, and the champion slot
  assert.equal((svg.match(/class="row empty"/g) || []).length, 14);
  assert.ok(svg.includes('class="champ-slot"'));
  assert.equal(svg.includes('class="champ-nm"'), false);
  // no links before anyone went up; no scores when no set is shown
  assert.equal((svg.match(/class="link/g) || []).length, 0);
  assert.equal(svg.includes('class="nm sc"'), false);
  // excluded entrant: dim italic row, its race mark dim too; a race from entrants colours the "(Z)" after the name (T197)
  assert.ok(/class="row x"/.test(svg));
  assert.ok(svg.includes('>기록 제외<tspan class="rc" fill="#7d6f6b">(Z)</tspan></text>'));
  assert.ok(svg.includes('<tspan class="rc" fill="#a855f7">(Z)</tspan>'));
  // one race mark per name: no coloured square before it any more
  assert.equal(svg.includes('<g class="rc">'), false);
  // a seated series whose sets are not shown yet has no score either (0:0 would read as a result)
  app.run(`T0.bracket.stages[2].series[0].a = "임요환"; T0.bracket.stages[2].series[0].b = "조정현"`);
  const seated = String(app.run("buildTournamentBracketSvg(T0)"));
  assert.ok(seated.includes('>조정현<tspan class="rc" fill="#3b82f6">(T)</tspan></text>'));
  assert.equal(seated.includes('class="nm sc"'), false);
  // nothing the bracket must not carry: dates, maps
  assert.equal(svg.includes("2001-07-13"), false);
});

test("the bracket without entrants keeps known races and greys the rest", () => {
  const app = loadReady();
  app.run(`var T1 = ${JSON.stringify(tournament({ entrants: false }))}`);
  const svg = String(app.run("buildTournamentBracketSvg(T1)"));
  assert.ok(svg.includes('>임요환<tspan class="rc" fill="#3b82f6">(T)</tspan>'));    // the player (races.Terran)
  assert.ok(svg.includes('<tspan class="rc" fill="#a855f7">(Z)</tspan>'));          // the opponent (currentMatch)
  assert.ok(svg.includes(">이창훈</text>"));                                         // unknown: no mark
  assert.equal(app.run(`tournamentRaceOf(T1, "박정석")`), "Protoss");
  assert.equal(app.run(`tournamentRaceOf(T1, "이창훈")`), null);
});

test("the champion bracket: the player's path in race colour, scores, the champion's name", () => {
  const app = loadReady();
  app.run(`var T2 = ${JSON.stringify(tournament({ phase: "champion" }))}`);
  const svg = String(app.run("buildTournamentBracketSvg(T2)"));
  assert.equal(svg.includes('class="box now"'), false);
  assert.ok(svg.includes('<text class="champ-nm"'));
  assert.ok(svg.includes('>임요환<tspan class="rc" fill="#3b82f6">(T)</tspan></text>'));
  assert.ok(/class="champ-nm"[^>]*>임요환<tspan class="rc" fill="#3b82f6">\(T\)<\/tspan><\/text>/.test(svg));
  // ro16 -> ro8 -> semi -> final -> trophy: four links of the player's own
  assert.equal((svg.match(/class="link me"/g) || []).length, 4);
  // the out rows are dim: ro16 A has two that did not go up
  assert.ok((svg.match(/class="row out"|class="row x out"/g) || []).length >= 2);
  // shown sets give the score: final 3:0
  assert.ok(svg.includes('text-anchor="end">3</text>'));
});

test("inspector and mission panel: match words, no attempt count, server text as text", () => {
  const app = loadReady();
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament())}); renderTournamentRoom(getScenario())`);
  assert.equal(app.el("missionBannerTitle").textContent, "16강 A조 경기 미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
  assert.equal(app.el("missionBannerText").textContent, "승리한 뒤 아래 '경기 결과 업데이트'를 눌러 주세요. 패배하면 동일한 파일로 다시 게임을 시작하시면 됩니다.");
  assert.equal(app.el("wrMissionProgress").textContent, "2001.07.13 · 0 / 6 경기 승리");
  const insp = String(app.el("mapInspector").innerHTML);
  assert.ok(insp.includes("insp-title") && insp.includes("insp-lore"));
  // T161: no commentary booth lines on the right panel, even when the match has a briefing
  assert.equal(insp.includes("insp-mission-preview"), false);
  assert.equal(insp.includes("onerror") || insp.includes("캐스터:") || insp.includes("만납니다"), false);
  assert.ok(insp.includes("네오 &lt;레가시&gt;"));
  // no route story on the progress screen, not even the player's own (T144 기록만 4)
  for (const s of ["TERRAN-STORY", "ZERG-STORY", "PROTOSS-STORY"]) assert.equal(insp.includes(s), false, s);
  assert.ok(String(app.el("tournamentMap").innerHTML).includes('id="bracketMap"'));

  // older progress that kept losses (attempt 3) is drawn the same, without "(n번째 도전)" (T185)
  app.run(`var OLD = ${JSON.stringify(tournament({ attempt: 3 }))}; OLD.progress.losses = 2; rememberTournament(${JSON.stringify(SC_ID)}, OLD); renderTournamentRoom(getScenario())`);
  assert.equal(app.el("missionBannerTitle").textContent, "16강 A조 경기 미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
  assert.equal(app.el("btnTournamentReport").hidden, false);
  // English
  app.run(`applyLanguage("en")`);
  app.run(`renderTournamentRoom(getScenario())`);
  assert.equal(app.el("missionBannerTitle").textContent, "The 16강 A조 match mission is ready. See How to Play.");
  assert.match(app.el("missionBannerText").textContent, /^After you win, click 'Update match result' below\. If you lose, start the game again with the same file\.$/);
});

test("a won tournament: the champion scene first, then the bracket; no mission panel", () => {
  const app = loadReady();
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament({ phase: "champion" }))}); renderTournamentRoom(getScenario())`);
  assert.equal(app.run(`progressMap[${JSON.stringify(SC_ID)}]`), "completed");
  assert.ok(String(app.el("tournamentMap").innerHTML).includes("cs-stage"));
  assert.equal(app.el("missionCtaPanel").hidden, true);
  const insp = String(app.el("mapInspector").innerHTML);
  assert.ok(insp.includes("insp-complete"));
  assert.ok(insp.includes("코카콜라 &lt;스타리그&gt; 우승"));
  assert.ok(insp.includes("임요환 선수가 &lt;스타리그&gt;에서 우승하였습니다."));
  assert.ok(insp.includes("대진표 보기"));
  app.run(`tournamentChampionView.set(${JSON.stringify(SC_ID)}, "bracket"); renderTournamentRoom(getScenario())`);
  assert.ok(String(app.el("tournamentMap").innerHTML).includes('id="bracketMap"'));
  assert.ok(String(app.el("mapInspector").innerHTML).includes("우승 장면 다시 보기"));
});

test("starting over with a tournament in progress asks first; No sends nothing", async () => {
  let starts = 0;
  const app = loadReady({ "/api/tournament/start": () => { starts++; return { status: 200, body: { ok: true, action: "started", tournament: tournament() } }; } });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`progressMap[${JSON.stringify(SC_ID)}] = true; var asked = 0; askTournamentConfirm = async () => { asked++; return false; }`);
  await app.run(`startTournamentFromIntro(getScenario(), null)`);
  assert.equal(app.run("asked"), 1);
  assert.equal(starts, 0);
  // Yes starts the chosen race
  app.run(`askTournamentConfirm = async () => { asked++; return true; }; selectedIntroRace = "Protoss"`);
  await app.run(`startTournamentFromIntro(getScenario(), null)`);
  assert.equal(starts, 1);
  const body = JSON.parse(app.calls.find(c => c.url === "/api/tournament/start").opts.body);
  assert.deepEqual(body, { scenarioId: SC_ID, race: "Protoss" });
  // no progress: no question
  app.run(`delete progressMap[${JSON.stringify(SC_ID)}]; asked = 0`);
  await app.run(`startTournamentFromIntro(getScenario(), null)`);
  assert.equal(app.run("asked"), 0);
  assert.equal(starts, 2);
});

test("the report button sends a win straight away (no outcome to pick); the next match or the title follows", async () => {
  let reply = null;
  const app = loadReady({ "/api/tournament/report": () => reply });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament())}); var deployed = 0; deployTournamentMission = async () => { deployed++; }`);
  // no outcome dialog left in the page or the code
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  assert.doesNotMatch(html, /modalTournamentResult|btnTournamentLoss|졌습니다/);
  assert.equal(app.run(`typeof openTournamentResultModal`), "undefined");
  reply = { status: 200, body: { ok: true, action: "next", tournament: tournament({ stage: "ro8" }) } };
  await app.run(`onTournamentReport()`);
  const sent = JSON.parse(app.calls.filter(c => c.url.startsWith("/api/tournament/report")).pop().opts.body);
  assert.deepEqual(sent, { scenarioId: SC_ID, outcome: "victory" });
  assert.equal(app.run("deployed"), 1);
  reply = { status: 200, body: { ok: true, action: "champion", tournament: tournament({ phase: "champion" }) } };
  await app.run(`onTournamentReport()`);
  assert.equal(JSON.parse(app.calls.filter(c => c.url.startsWith("/api/tournament/report")).pop().opts.body).outcome, "victory");
  assert.equal(app.run(`tournamentChampionView.get(${JSON.stringify(SC_ID)})`), "ending");
  assert.equal(app.run(`progressMap[${JSON.stringify(SC_ID)}]`), "completed");
});

test("online without LastReplay.rep: the replay picker opens and the win is sent again with the file", async () => {
  const replies = [{ status: 404, body: { ok: false, error: "리플레이 파일을 찾을 수 없습니다" } }, { status: 200, body: { ok: true, action: "next", tournament: tournament({ stage: "ro8" }) } }];
  const app = loadReady({ "/api/tournament/report": () => replies.shift() });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament())}); var picks = 0; document.getElementById("inputUploadReplay").click = () => { picks++; }; deployTournamentMission = async () => {}`);
  await app.run(`onTournamentReport()`);
  assert.equal(app.run("picks"), 1);
  assert.equal(app.run("pendingTournamentReport"), true);
  // the picked file goes the way battle-flow.js hands it on
  app.run(`window.LocalFolderBridge = { bytesToBase64: () => "QUJD" }`);
  await app.run(`handleReplayFileObject({ name: "a.rep", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`);
  const sent = JSON.parse(app.calls.filter(c => c.url.startsWith("/api/tournament/report")).pop().opts.body);
  assert.deepEqual(sent, { scenarioId: SC_ID, outcome: "victory", replayBase64: "QUJD", replayFileName: "a.rep" });
  assert.equal(app.run("pendingTournamentReport"), false);
  // a file picked with no report waiting sends nothing
  const before = app.calls.length;
  await app.run(`handleReplayFileObject({ name: "b.rep", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`);
  assert.equal(app.calls.length, before);
});

test("pressed by mistake: a connected Maps folder whose last replay is older than the match file sends nothing", async () => {
  const app = loadReady({ "/api/tournament/report": () => ({ status: 200, body: { ok: true, action: "next", tournament: tournament({ stage: "ro8" }) } }) });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)})); isDebugMode = false`);
  const t = tournament();
  t.progress.currentMatch.mission.generatedAtUtc = "2026-12-26T10:00:00Z";
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(t)}); var toasts = []; toast = m => toasts.push(String(m));
    window.LocalFolderBridge = { getStatus: () => ({ connected: true }), readLastReplay: async () => ({ ok: true, replayBase64: "QUJD", fileName: "LastReplay.rep", lastModified: Date.parse("2026-12-26T09:00:00Z") }) }`);
  await app.run(`onTournamentReport()`);
  assert.equal(app.calls.filter(c => c.url.startsWith("/api/tournament/report")).length, 0);
  assert.match(app.json("toasts").pop(), /아직 이 경기를 하지 않았습니다/);
});

test("the war screens keep their own path: renderWarRoom and renderMap only hand a tournament on", () => {
  const app = loadReady();
  app.run(`SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)})); var handed = 0; renderTournamentRoom = () => { handed++; }`);
  app.run(`renderWarRoom(SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)}))`);
  assert.equal(app.run("handed"), 1);
  assert.equal(app.run(`renderMap(SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)}))`), undefined);
  // a war scenario draws as before and takes the war room back
  app.run(`var modeOff = 0; const _m = setWarRoomTournamentMode; setWarRoomTournamentMode = on => { if (!on) modeOff++; return _m(on); }`);
  app.run(`activeScenarioId = "taros_iv"; renderWarRoom(getScenario())`);
  assert.equal(app.run("handed"), 1);
  assert.equal(app.run("modeOff"), 1);
  // reset forgets the cached tournament
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament())})`);
  return app.run(`resetScenarioCompletely(SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)}))`).then(() => {
    assert.equal(app.run(`getTournament(${JSON.stringify(SC_ID)})`), null);
  });
});

test("every new tournament word is in Korean and English", () => {
  const app = loadApp();
  const ko = app.json(`Object.keys(I18N.ko).filter(k => k.startsWith("tn_"))`);
  const en = app.json(`Object.keys(I18N.en).filter(k => k.startsWith("tn_"))`);
  assert.ok(ko.length >= 40);
  assert.deepEqual([...en].sort(), [...ko].sort());
  // every tn_ key the code uses exists
  const src = fs.readFileSync(path.join(CLIENT_DIR, "js", "tournament.js"), "utf8") + fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const used = new Set([...src.matchAll(/["'](tn_[a-z_]+)["']/g)].map(m => m[1]));
  for (const k of used) assert.ok(ko.includes(k), k);
});

test("needs_mission: the mission panel offers \"경기 다시 만들기\", which asks the server once and goes on", async () => {
  let builds = 0;
  const app = loadReady({ "/api/tournament/build": () => { builds++; return { status: 200, body: { ok: true, action: "rebuilt", tournament: tournament() } }; } });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  const missing = tournament();
  missing.progress.phase = "needs_mission";
  missing.progress.currentMatch.mission = null;
  missing.progress.currentMatch.briefing = null;
  app.run(`activeScreen = "warroom"; rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(missing)}); renderTournamentRoom(getScenario())`);
  assert.equal(app.el("btnTournamentBuild").hidden, false);
  assert.equal(app.el("btnTournamentReport").hidden, true);
  assert.equal(app.el("missionBannerTitle").textContent, "16강 A조 경기 미션을 만들지 못했습니다.");
  assert.equal(String(app.el("mapInspector").innerHTML).includes("insp-lore"), true);   // match info stays without a mission
  // two clicks before the answer: one request
  await Promise.all([app.run("onTournamentBuild()"), app.run("onTournamentBuild()")]);
  assert.equal(builds, 1);
  const body = JSON.parse(app.calls.find(c => c.url === "/api/tournament/build").opts.body);
  assert.deepEqual(body, { scenarioId: SC_ID });
  assert.equal(app.el("btnTournamentBuild").hidden, true);
  assert.equal(app.el("btnTournamentReport").hidden, false);
  assert.equal(app.el("missionBannerTitle").textContent, "16강 A조 경기 미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
});

test("start and report are sent once even when clicked twice before the answer", async () => {
  let starts = 0, reports = 0;
  const app = loadReady({
    "/api/tournament/start": async () => { starts++; await tick(30); return { status: 200, body: { ok: true, action: "started", tournament: tournament() } }; },
    "/api/tournament/report": async () => { reports++; await tick(30); return { status: 200, body: { ok: true, action: "next", tournament: tournament() } }; }
  });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  await Promise.all([app.run(`startTournamentFromIntro(getScenario(), null)`), app.run(`startTournamentFromIntro(getScenario(), null)`)]);
  assert.equal(starts, 1);
  await Promise.all([app.run(`onTournamentReport()`), app.run(`onTournamentReport()`)]);
  assert.equal(reports, 1);
  // and the next click after the answer goes through
  await app.run(`onTournamentReport()`);
  assert.equal(reports, 2);
});

test("a win whose next mission could not be made: the server's state is taken, the rebuild button shows", async () => {
  const after = tournament();
  after.progress.phase = "needs_mission";
  after.progress.currentMatch.mission = null;
  const app = loadReady({
    "/api/tournament/report": () => ({ status: 500, body: { ok: false, code: "tournament_build_failed", error: "미션 파일을 만들지 못했습니다" } }),
    "/api/tournament/state": () => ({ status: 200, body: { ok: true, hasProgress: true, tournament: after } })
  });
  app.run(`activeScenarioId = ${JSON.stringify(SC_ID)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)})); activeScreen = "warroom"`);
  app.run(`rememberTournament(${JSON.stringify(SC_ID)}, ${JSON.stringify(tournament())})`);
  await app.run(`onTournamentReport()`);
  assert.equal(app.run(`getTournament(${JSON.stringify(SC_ID)}).progress.phase`), "needs_mission");
  assert.equal(app.el("btnTournamentBuild").hidden, false);
});

test("T154: a decided series with a set not shown has no score; a full or running one keeps it", () => {
  const app = loadReady();
  app.run(`var T3 = ${JSON.stringify(tournament({ phase: "champion" }))}`);
  // semi B: 홍진호 won, set 2 has no record -> would read "1 : 0"
  app.run(`T3.bracket.stages[2].series[1].sets.push({ set: 2, winner: null, status: "unknown" })`);
  const svg = String(app.run("buildTournamentBracketSvg(T3)"));
  const box = name => { const i = svg.indexOf(`>${name}<tspan`); return svg.slice(i, i + 200); };
  // semi A (2 : 0, both sets shown) keeps its score; semi B shows none
  assert.ok(/4강 A[\s\S]*text-anchor="end">2<\/text>/.test(svg));
  const semiB = svg.slice(svg.indexOf(">4강 B<"), svg.indexOf(">결승<", svg.indexOf(">4강 B<")));
  assert.equal(semiB.includes('class="nm sc"'), false);
  // a running series (no winner yet) still counts the sets shown so far
  app.run(`T3.bracket.stages[3].series[0].winner = null; T3.bracket.stages[3].series[0].sets[2] = { set: 3, winner: null, status: "current" }; T3.bracket.stages[3].series[0].score = [2, 0]`);
  const running = String(app.run("buildTournamentBracketSvg(T3)"));
  const fin = running.slice(running.indexOf(">결승<", running.indexOf(">4강 B<")));
  assert.ok(fin.includes('text-anchor="end">2</text>'));
  assert.ok(box("임요환").length > 0);
});

test("T154: the intro says 선수 선택 and 대회 시작 for a tournament, its own words for a war scenario", () => {
  const app = loadReady();
  app.run(`var _doc = document; var fakeEls = {
    '#screen-intro .race-picker-label[data-i18n="race_select_label"]': { textContent: "", dataset: { i18n: "race_select_label" } },
    "#btnIntroStart": { textContent: "", dataset: { i18n: "intro_start" } } };
    document = new Proxy({}, { get: (t, k) => k === "querySelector" ? sel => fakeEls[sel] || null : _doc[k] })`);
  app.run(`SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)})); setIntroTournamentMode(SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)}))`);
  assert.equal(app.run(`fakeEls["#btnIntroStart"].textContent`), "대회 시작 ▶");
  assert.equal(app.run(`fakeEls['#screen-intro .race-picker-label[data-i18n="race_select_label"]'].textContent`), "선수 선택");
  app.run(`setIntroTournamentMode(SCENARIOS.find(s => s.id === "taros_iv"))`);
  assert.equal(app.run(`fakeEls["#btnIntroStart"].textContent`), "작전 개시 ▶");
  assert.equal(app.run(`fakeEls['#screen-intro .race-picker-label[data-i18n="race_select_label"]'].textContent`), "시작 종족 선택");
  app.run(`applyLanguage("en"); setIntroTournamentMode(SCENARIOS.find(s => s.id === ${JSON.stringify(SC_ID)}))`);
  assert.equal(app.run(`fakeEls["#btnIntroStart"].textContent`), "Start Tournament ▶");
  assert.equal(app.run(`fakeEls['#screen-intro .race-picker-label[data-i18n="race_select_label"]'].textContent`), "Select Player");
  app.run(`document = _doc`);
});
