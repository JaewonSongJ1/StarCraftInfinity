// T197: the victory code is checked in the browser before it is sent (the server side is T196, here a fake server);
// the mission panel's two lines; (T)/(P)/(Z) after the players' names in a tournament.
//  - victoryCodeCheck = { salt, iterations, hash } (PBKDF2-HMAC-SHA256 of the 4 digits, 32 bytes, base64): a wrong
//    code sends nothing, shows no busy screen and says "승리 코드가 맞지 않습니다." at once; a right one goes as before;
//  - null, a check that does not fit, or a browser without crypto.subtle: sent as before, the server decides;
//  - two presses while the check runs: one request (or one line);
//  - first line "{미션} 미션이 생성되었습니다. 플레이 방법을 참고해주세요.", second line what to press and what to do
//    after a loss; the folder and the file only in the "?";
//  - one race mark, "(T)", after a name in the bracket and in the match panel.
// Loads the real client scripts into a sandbox with a catch-all fake DOM.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const nodeCrypto = require("node:crypto");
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

function element(id, focusLog) {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "removeEventListener") return (type, fn) => { listeners[type] = (listeners[type] || []).filter(f => f !== fn); };
      if (k === "click") return () => { for (const fn of [...(listeners.click || [])]) fn({ preventDefault() {}, target: el }); };
      if (k === "focus") return () => focusLog.push(id);
      if (k === "select") return () => focusLog.push(`${id}:select`);
      if (k === "_fire") return async (type, evt) => { for (const fn of [...(listeners[type] || [])]) await fn(evt || { preventDefault() {}, target: el }); };
      if (k === "dataset") return (t.dataset = t.dataset || {});
      if (k in t) return t[k];
      return base[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
  return el;
}

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}

// routes: url prefix -> (body) => { status, body }. Every POST body is kept in posts. noCrypto: a browser without WebCrypto.
function loadApp(routes = {}, { noCrypto = false } = {}) {
  const elements = new Map();
  const focusLog = [];
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element(id, focusLog)); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      if (k === "addEventListener") return () => {};
      return docBase[k];
    }
  });
  const posts = [];
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    TextEncoder, atob, Uint8Array, ArrayBuffer,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async (url, opts = {}) => {
      const u = String(url);
      if (opts.method === "POST") posts.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
      for (const [prefix, fn] of Object.entries(routes)) {
        if (u.startsWith(prefix)) {
          const r = fn(opts.body ? JSON.parse(opts.body) : null, u);
          return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
        }
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, getComputedStyle: () => stub(), Image: function () { return stub(); }, Audio: function () { return stub(); }
  };
  if (!noCrypto) sandbox.crypto = globalThis.crypto;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of clientScripts()) {
    const file = path.join(CLIENT_DIR, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  const el = id => sandbox.document.getElementById(id);
  run(`var toasts = []; toast = m => toasts.push(String(m)); isDebugMode = false; var busyShown = 0; showBusyOverlay = () => { busyShown++; };
    shouldSendMapSnapshot = () => false; deployTournamentMission = async () => {}; renderWarRoom = () => {}; renderTournamentRoom = () => {};
    var picks = 0; document.getElementById("inputUploadReplay").addEventListener("click", () => { picks++; });
    window.LocalFolderBridge = { bytesToBase64: () => "QUJD", getStatus: () => ({ connected: false }), scenarioDeployFolder: (id, f) => f || id };`);
  for (const id of ["modalMapsGate", "modalResetScenario", "modalOverwriteConfirm", "modalContinue", "modalTournamentConfirm", "modalAskVictory"]) el(id).hidden = true;
  return { run, el, focusLog, posts, toasts: () => JSON.parse(run("JSON.stringify(toasts)")), busy: () => run("busyShown") };
}

const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const SC_TN = "starleague_2001";
const LIST_ENTRY = { id: SC_TN, name: "2001 스타리그", type: "tournament", status: "draft", playableRaces: ["Terran", "Zerg", "Protoss"], matchCount: 6 };

// What the server keeps with a mission (T196): PBKDF2-HMAC-SHA256 of the 4 digits.
function checkFor(code, iterations = 1000) {
  const salt = nodeCrypto.randomBytes(16);
  const hash = nodeCrypto.pbkdf2Sync(Buffer.from(String(code), "ascii"), salt, iterations, 32, "sha256");
  return { salt: salt.toString("base64"), iterations, hash: hash.toString("base64") };
}

function war(app, mission) {
  app.run(`activeScenarioId = "taros_iv"; liveCampaignPhase = "ready_to_play"; var WARM = ${JSON.stringify(mission)};
    getServerScenarioBundle = () => ({ worldState: { currentMission: WARM } }); isConquestComplete = () => false;`);
  app.el("btnUpdateBattlefield").hidden = false;
  app.el("btnUpdateBattlefield").disabled = false;
  app.run(`syncVictoryCodeUi()`);
}

function tournament(app, mission, matchId = "t1") {
  app.run(`activeScenarioId = ${JSON.stringify(SC_TN)}; if (!SCENARIOS.some(s => s.id === ${JSON.stringify(SC_TN)})) SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}));
    rememberTournament(${JSON.stringify(SC_TN)}, { progress: { phase: "ready_to_play", race: "Terran", currentMatch: { id: ${JSON.stringify(matchId)}, mission: ${JSON.stringify(mission)} } } });`);
  app.el("btnTournamentReport").hidden = false;
  app.el("btnTournamentReport").disabled = false;
  app.run(`syncVictoryCodeUi()`);
}

const typeCode = (app, v) => { app.el("inputVictoryCode").value = v; app.el("inputVictoryCode")._fire("input"); };
const BAD = () => ({ status: 400, body: { ok: false, code: "bad_victory_code" } });

// Waits until the press has finished (the check is real PBKDF2 and takes its time).
async function settle(app) {
  for (let i = 0; i < 200; i++) {
    await tick(10);
    if (!app.run("resultPressBusy") && !app.run("warRequestBusy") && !app.run("tournamentRequestBusy")) return;
  }
  throw new Error("the press did not finish");
}

test("war: a wrong code is told at once: nothing sent, no busy screen, the box focused and selected", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821") });
  typeCode(app, "4812");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 0);
  assert.equal(app.busy(), 0);
  assert.deepEqual(app.toasts(), ["승리 코드가 맞지 않습니다."]);
  assert.deepEqual(app.focusLog.slice(-2), ["inputVictoryCode", "inputVictoryCode:select"]);
  assert.equal(app.run("liveCampaignPhase"), "ready_to_play");
  assert.equal(app.el("inputVictoryCode").value, "4812");
  assert.equal(app.run("picks"), 0);
});

test("war: a right code is sent as before, with the code in the body (real 200000 rounds)", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821", 200000) });
  typeCode(app, "4821");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "4821");
  assert.equal(app.busy(), 1);
  // the server still decides: its "wrong" is handled as before
  assert.ok(app.toasts().includes("승리 코드가 맞지 않습니다."));
  assert.equal(app.focusLog.at(-1), "inputVictoryCode:select");
});

test("no check (null, older missions): sent at once, the server decides", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: null });
  typeCode(app, "1111");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "1111");
  assert.ok(app.toasts().includes("승리 코드가 맞지 않습니다."));
});

test("cannot check here (no crypto.subtle, or a check that does not fit): sent as before", async () => {
  const noSubtle = loadApp({ "/api/complete-mission": BAD }, { noCrypto: true });
  war(noSubtle, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821") });
  typeCode(noSubtle, "1111");
  noSubtle.el("btnUpdateBattlefield").click();
  await settle(noSubtle);
  assert.equal(noSubtle.posts.length, 1);

  const app = loadApp();
  const good = checkFor("4821");
  const odd = [
    { ...good, hash: Buffer.alloc(16).toString("base64") },     // not 32 bytes
    { ...good, salt: "" },
    { ...good, salt: "%%%" },                                   // not base64
    { ...good, iterations: 0 },
    { ...good, iterations: 1.5 },
    { ...good, iterations: 1e9 },                               // would take too long here
    "x", 7
  ];
  for (const c of odd) {
    assert.equal(await app.run(`victoryCodeMatchesCheck("1111", ${JSON.stringify(c)})`), null, JSON.stringify(c));
  }
  assert.equal(await app.run(`victoryCodeMatchesCheck("4821", ${JSON.stringify(good)})`), true);
  assert.equal(await app.run(`victoryCodeMatchesCheck("4822", ${JSON.stringify(good)})`), false);
});

test("two presses while the check runs: one request; with a wrong code one line", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821", 200000) });
  typeCode(app, "4821");
  app.el("btnUpdateBattlefield").click();
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  typeCode(app, "0000");
  app.el("btnUpdateBattlefield").click();
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  assert.equal(app.toasts().filter(x => x === "승리 코드가 맞지 않습니다.").length, 2, "one from the server before, one now");
});

test("tournament: a wrong code is told at once, a right one reported; debug mode sends it with debugWin", async () => {
  const app = loadApp({ "/api/tournament/report": BAD });
  tournament(app, { fileName: "t1.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("5150") });
  typeCode(app, "5151");
  app.el("btnTournamentReport").click();
  await settle(app);
  assert.equal(app.posts.length, 0);
  assert.equal(app.busy(), 0);
  assert.deepEqual(app.toasts(), ["승리 코드가 맞지 않습니다."]);
  typeCode(app, "5150");
  app.el("btnTournamentReport").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "5150");
  // debug: the server does not look at the code (debugWin), so a wrong one is not stopped here either
  app.run("isDebugMode = true");
  typeCode(app, "0000");
  app.el("btnTournamentReport").click();
  await settle(app);
  assert.equal(app.posts.length, 2);
});

test("a match or mission without a code still asks 승리하였습니까?", async () => {
  const app = loadApp();
  tournament(app, { fileName: "final.scx", needsVictoryCode: false, victoryCodeCheck: null }, "t6");
  app.el("btnTournamentReport").click();
  await tick();
  assert.equal(app.el("modalAskVictory").hidden, false);
  assert.equal(app.posts.length, 0);
});

test("mission panel: '{미션} 미션이 생성되었습니다. 플레이 방법을 참고해주세요.' and the second line; folder and file only in the ?", () => {
  const app = loadApp();
  app.run(`updateHowToPlayTooltip("SCInfinity_TarosIV", "b.scx")`);
  app.el("missionBannerText").textContent = app.run(`t("mission_banner_created")`);
  war(app, { id: "M2", title: "카르타고 방어전", fileName: "b.scx", needsVictoryCode: true });
  assert.equal(app.el("missionBannerTitle").textContent, "카르타고 방어전 미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
  assert.equal(app.el("missionBannerText").textContent, "승리하면 화면에 출력되는 승리 코드를 아래에 입력하고 '전장 상황 업데이트'를 눌러 주세요. 패배하면 동일한 파일로 다시 게임을 시작하시면 됩니다.");
  // the "?" is as it was
  assert.equal(app.el("howToPlayTooltip").textContent, "StarCraft 를 실행하고 싱글 플레이 > 브루드 워 > 사용자 지정 플레이에 들어간 다음, SCInfinity_TarosIV 폴더에서 b.scx 를 선택하세요. 이기면 게임 화면에 승리 코드가 나옵니다.");
  war(app, { id: "M9", nodeName: "카르타고", fileName: "z.scx", needsVictoryCode: false });
  assert.equal(app.el("missionBannerTitle").textContent, "카르타고 미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
  assert.equal(app.el("missionBannerText").textContent, "승리한 뒤 아래 '전장 상황 업데이트'를 눌러 주세요. 패배하면 동일한 파일로 다시 게임을 시작하시면 됩니다.");
  war(app, { id: "M10", fileName: "y.scx" });
  assert.equal(app.el("missionBannerTitle").textContent, "미션이 생성되었습니다. 플레이 방법을 참고해주세요.");
  for (const k of ["mission_banner_created", "mission_banner_code", "tn_mission_text", "tn_mission_text_code", "mission_banner_title", "tn_mission_title"]) {
    assert.doesNotMatch(app.run(`t(${JSON.stringify(k)})`), /\{folder\}|\{file\}|폴더/, k);
  }
  assert.equal(app.run(`t("tn_mission_text_code")`), "승리하면 화면에 출력되는 승리 코드를 아래에 입력하고 '경기 결과 업데이트'를 눌러 주세요. 패배하면 동일한 파일로 다시 게임을 시작하시면 됩니다.");
  assert.equal(app.run(`t("tn_mission_text")`), "승리한 뒤 아래 '경기 결과 업데이트'를 눌러 주세요. 패배하면 동일한 파일로 다시 게임을 시작하시면 됩니다.");
  app.run(`applyLanguage("en")`);
  war(app, { id: "M2", title: "Carthage", fileName: "b.scx", needsVictoryCode: true });
  assert.equal(app.el("missionBannerTitle").textContent, "Mission Carthage generated. See How to Play.");
  for (const k of ["mission_banner_title_named", "mission_banner_code", "tn_mission_text", "tn_mission_text_code"]) {
    assert.doesNotMatch(app.run(`t(${JSON.stringify(k)})`), /[가-힣]/, k);
  }
});

// A tournament with a bracket: group A (임요환, 김신덕 playing g5 as 김신덕 vs 임요환), semi series.
function tourWithBracket(phase = "ready_to_play") {
  return {
    entrants: [{ name: "임요환", race: "Terran" }, { name: "김신덕", race: "Zerg" }, { name: "박정석", race: "Protoss" }, { name: "제외", race: "Zerg", excluded: true }],
    info: { stages: [{ id: "ro16", name: "16강" }, { id: "semi", name: "4강" }] },
    bracket: { stages: [
      { id: "ro16", groups: [{ id: "A", members: ["임요환", "김신덕", "박정석", "제외"], games: [
        { id: "g1", a: "임요환", b: "박정석", status: "played", winner: "임요환" },
        { id: "g5", a: "김신덕", b: "임요환", status: phase === "champion" ? "player_win" : "current" }] }] }
    ] },
    progress: {
      phase, race: "Terran", player: { name: "임요환", race: "Terran" },
      currentMatch: phase === "champion" ? null : { id: "g5", stageName: "16강 A조", opponent: { name: "김신덕", race: "Zerg" }, map: { name: "네오 정글 스토리" }, date: "2001-07-13" }
    }
  };
}

test("race marks: (T)/(P)/(Z) after the name, one mark per name in the bracket; unknown names have none", () => {
  const app = loadApp();
  app.run(`var TB = ${JSON.stringify(tourWithBracket())}`);
  assert.equal(app.run(`tournamentNameWithRace(TB, "임요환")`), "임요환(T)");
  assert.equal(app.run(`tournamentNameWithRace(TB, "박정석")`), "박정석(P)");
  assert.equal(app.run(`tournamentNameWithRace(TB, "김신덕")`), "김신덕(Z)");
  assert.equal(app.run(`tournamentNameWithRace(TB, "누구")`), "누구");
  const svg = String(app.run("buildTournamentBracketSvg(TB)"));
  assert.ok(svg.includes('>임요환<tspan class="rc" fill="#3b82f6">(T)</tspan></text>'));
  assert.ok(svg.includes('>박정석<tspan class="rc"'));
  assert.ok(svg.includes('>제외<tspan class="rc" fill="#7d6f6b">(Z)</tspan></text>'));
  assert.equal(svg.includes('<g class="rc">'), false, "no coloured square before the name any more");
  assert.equal((svg.match(/\(T\)/g) || []).length, 1, "one mark for the one Terran on the bracket");
});

test("match panel: the match as the bracket orders it, '김신덕(Z) vs 임요환(T)'; the champion with (T); server names as text", () => {
  const app = loadApp();
  app.run(`activeScenarioId = ${JSON.stringify(SC_TN)}; SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}))`);
  app.run(`var TB = ${JSON.stringify(tourWithBracket())}`);
  assert.deepEqual(JSON.parse(app.run(`JSON.stringify(tournamentCurrentPair(TB))`)), ["김신덕", "임요환"]);
  app.run(`renderTournamentInspector(getScenario(), TB, false)`);
  const insp = String(app.el("mapInspector").innerHTML);
  const pair = insp.slice(insp.indexOf('id="tournamentMatchPair"'));
  assert.match(pair, /김신덕\(Z\)<\/span> <span class="tn-vs">vs<\/span> <span class="tn-name"[^>]*>임요환\(T\)</);
  assert.equal(insp.includes("insp-race-icon"), false, "no icon beside the (Z)");
  // no current game in the bracket: the player first, then the opponent
  app.run(`TB.bracket.stages[0].groups[0].games[1].status = "upcoming"`);
  assert.deepEqual(JSON.parse(app.run(`JSON.stringify(tournamentCurrentPair(TB))`)), ["임요환", "김신덕"]);
  // a name from the server is text
  app.run(`TB.progress.currentMatch.opponent = { name: "<b>x</b>", race: "Zerg" }`);
  app.run(`renderTournamentInspector(getScenario(), TB, false)`);
  assert.equal(String(app.el("mapInspector").innerHTML).includes("<b>x</b>"), false);
  // champion
  app.run(`var TC = ${JSON.stringify(tourWithBracket("champion"))}; TC.progress.ending = { text: "" }; renderTournamentInspector(getScenario(), TC, false)`);
  const champ = String(app.el("mapInspector").innerHTML);
  assert.ok(champ.includes(">임요환(T)</span>"));
  assert.equal(champ.includes("insp-race-icon"), false);
});

// --- the same code pressed again goes to the server (review of T196: the check here may be an older mission's) ---

// Stands in for the server's state reads after a refusal: counts them and puts the server's mission in place.
function stubStateReads(app, nextWarMission) {
  app.run(`activeScreen = "warroom"; var stateReads = 0; var renders = 0; renderWarRoom = () => { renders++; };
    fetchServerScenarioState = async () => { stateReads++; ${nextWarMission ? `WARM = ${JSON.stringify(nextWarMission)};` : ""} return true; };
    fetchTournamentState = async id => { stateReads++; return getTournament(id); };`);
}

test("a code the check called wrong, pressed again unchanged: the second press goes to the server", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821") });
  stubStateReads(app);
  typeCode(app, "1234");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 0, "the first press: told here, nothing sent");
  assert.equal(app.busy(), 0);
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1, "the second press of the same code: the server decides");
  assert.equal(app.posts[0].body.victoryCode, "1234");
  assert.equal(app.toasts().filter(x => x === "승리 코드가 맞지 않습니다.").length, 2, "told here, then by the server");
  // the server refused it too: its state is read again and drawn
  await tick(20);
  assert.equal(app.run("stateReads"), 1);
  assert.equal(app.run("renders"), 1);
  // a third press counts from the start again: told here first
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
});

test("another code, or another mission, starts the count over", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821"), generatedAtUtc: "a" });
  stubStateReads(app);
  for (const c of ["1111", "2222", "1111"]) {
    typeCode(app, c);
    app.el("btnUpdateBattlefield").click();
    await settle(app);
  }
  assert.equal(app.posts.length, 0, "1111, 2222, 1111: each a first press");
  // a new mission: the same digits are checked here again
  typeCode(app, "1111");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1, "1111 twice in a row goes");
  typeCode(app, "3333");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  war(app, { id: "M3", fileName: "c.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("4821"), generatedAtUtc: "b" });
  typeCode(app, "3333");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1, "3333 on a new mission is a first press");
  // a right code is never held back
  typeCode(app, "4821");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 2);
});

test("an older mission's check on the page: the new mission's code goes on the second press and is taken", async () => {
  // the page holds M1's check (code 1111); the server moved on to M2 (code 2222) in another tab
  const app = loadApp({ "/api/complete-mission": () => ({ status: 200, body: { ok: true } }) });
  war(app, { id: "M1", fileName: "old.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("1111") });
  typeCode(app, "2222");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 0);
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "2222");
  assert.equal(app.run("liveCampaignPhase"), "needs_next_mission");
  assert.equal(app.el("inputVictoryCode").value, "");
});

test("tournament: the same code twice goes to the server; a refusal reads the state again", async () => {
  const app = loadApp({ "/api/tournament/report": BAD });
  tournament(app, { fileName: "t1.scx", needsVictoryCode: true, victoryCodeCheck: checkFor("5150") });
  stubStateReads(app);
  typeCode(app, "7777");
  app.el("btnTournamentReport").click();
  await settle(app);
  app.el("btnTournamentReport").click();
  await settle(app);
  await tick(20);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "7777");
  assert.equal(app.run("stateReads"), 1);
});

test("a refusal of a code the check here let through, or with no check, reads no state again", async () => {
  const app = loadApp({ "/api/complete-mission": BAD });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, victoryCodeCheck: null });
  stubStateReads(app);
  typeCode(app, "1234");
  app.el("btnUpdateBattlefield").click();
  await settle(app);
  await tick(20);
  assert.equal(app.posts.length, 1);
  assert.equal(app.run("stateReads"), 0);
});
