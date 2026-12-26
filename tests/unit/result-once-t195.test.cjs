// T195: a result or mission button sends once (the server side is T194).
//  - "전장 상황 업데이트" pressed twice fast, or Enter twice in the code box, sends one request; replay reading is
//    covered too; after a failure or an opened replay picker the button works again, and the retry with the picked
//    file goes through;
//  - "다음 미션 생성", a new campaign and a race change send once in the same way;
//  - 409 request_in_progress: one line (ko, en), no error box, no retry; the typed code and the progress stay;
//    starting over and the voice box keep what they had when the server reset or saved nothing.
// Loads the real client scripts into a sandbox with a catch-all fake DOM.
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

function element(id, focusLog) {
  const listeners = {};
  const base = stub();
  const el = new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener") return (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
      if (k === "removeEventListener") return (type, fn) => { listeners[type] = (listeners[type] || []).filter(f => f !== fn); };
      if (k === "click") return () => { for (const fn of [...(listeners.click || [])]) fn({ preventDefault() {}, target: el }); };
      if (k === "focus") return () => focusLog.push(id);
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

// routes: url prefix -> (body) => { status, body }. Every POST body is kept in posts.
function loadApp(routes = {}) {
  const elements = new Map();
  const focusLog = [];
  const docListeners = {};
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, element(id, focusLog)); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      if (k === "addEventListener") return (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); };
      return docBase[k];
    }
  });
  const posts = [];
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async (url, opts = {}) => {
      const u = String(url);
      if (opts.method === "POST" || /tournament\/state/.test(u)) posts.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
      for (const [prefix, fn] of Object.entries(routes)) {
        if (u.startsWith(prefix)) {
          const r = await fn(opts.body ? JSON.parse(opts.body) : null, u);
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
  const el = id => sandbox.document.getElementById(id);
  run(`var toasts = []; toast = m => toasts.push(String(m)); isDebugMode = false;
    shouldSendMapSnapshot = () => false; deployTournamentMission = async () => {}; renderWarRoom = () => {}; renderTournamentRoom = () => {};
    var picks = 0; document.getElementById("inputUploadReplay").addEventListener("click", () => { picks++; });
    window.LocalFolderBridge = { bytesToBase64: () => "QUJD", getStatus: () => ({ connected: false }) };`);
  for (const id of ["modalMapsGate", "modalResetScenario", "modalOverwriteConfirm", "modalContinue", "modalTournamentConfirm", "modalAskVictory"]) el(id).hidden = true;
  return {
    run, el, focusLog, posts,
    toasts: () => JSON.parse(run("JSON.stringify(toasts)"))
  };
}

const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const SC_TN = "starleague_2001";
const LIST_ENTRY = { id: SC_TN, name: "2001 스타리그", type: "tournament", status: "draft", playableRaces: ["Terran", "Zerg", "Protoss"], matchCount: 6 };

// A war mission: taros_iv with a current mission from the (fake) server.
function war(app, mission) {
  app.run(`activeScenarioId = "taros_iv"; liveCampaignPhase = "ready_to_play"; var WARM = ${JSON.stringify(mission)};
    getServerScenarioBundle = () => ({ worldState: { currentMission: WARM } }); isConquestComplete = () => false;`);
  app.el("btnUpdateBattlefield").hidden = false;
  app.el("btnUpdateBattlefield").disabled = false;
  app.run(`syncVictoryCodeUi()`);
}

// A tournament match: the current match's mission carries needsVictoryCode.
function tournament(app, mission, matchId = "t1") {
  app.run(`activeScenarioId = ${JSON.stringify(SC_TN)}; if (!SCENARIOS.some(s => s.id === ${JSON.stringify(SC_TN)})) SCENARIOS.push(tournamentScenarioFromListEntry(${JSON.stringify(LIST_ENTRY)}));
    rememberTournament(${JSON.stringify(SC_TN)}, { progress: { phase: "ready_to_play", race: "Terran", currentMatch: { id: ${JSON.stringify(matchId)}, mission: ${JSON.stringify(mission)} } } });`);
  app.el("btnTournamentReport").hidden = false;
  app.el("btnTournamentReport").disabled = false;
  app.run(`syncVictoryCodeUi()`);
}

const typeCode = (app, v) => { app.el("inputVictoryCode").value = v; app.el("inputVictoryCode")._fire("input"); };
const later = (ms, reply) => new Promise(r => setTimeout(() => r(reply), ms));
const BUSY = { status: 409, body: { ok: false, code: "request_in_progress", error: "앞의 요청을 처리하고 있습니다." } };
const BUSY_KO = "앞의 요청을 처리하고 있습니다. 잠시 뒤 다시 해 주세요.";
const count = (app, prefix) => app.posts.filter(p => p.url.startsWith(prefix)).length;
const keep = app => app.run(`var infos = []; showInfo = (title, text) => infos.push(String(text));
  ensureSignedInForOnlinePlay = () => true; confirmAiForNextMission = async () => true; ensureMissionFolderReady = async () => true;
  tryAutoDeployMissionToLocalFolder = async () => {}; enterWarRoom = async () => {}; announceMissionAiResult = () => {};`);

test("war: two fast presses (code given) send one update; the button works again after it ends", async () => {
  const app = loadApp({ "/api/complete-mission": () => later(60, { status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "9907");
  app.el("btnUpdateBattlefield").click();
  app.el("btnUpdateBattlefield").click();
  await tick(20);
  app.el("btnUpdateBattlefield").click();
  await tick(120);
  assert.equal(count(app, "/api/complete-mission"), 1);
  app.el("btnUpdateBattlefield").click();
  await tick(120);
  assert.equal(count(app, "/api/complete-mission"), 2, "free again after the refused code");
});

test("war: Enter twice in the code box sends one update", async () => {
  const app = loadApp({ "/api/complete-mission": () => later(60, { status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "1234");
  const enter = { key: "Enter", preventDefault() {} };
  app.el("inputVictoryCode")._fire("keydown", enter);
  app.el("inputVictoryCode")._fire("keydown", enter);
  await tick(150);
  assert.equal(count(app, "/api/complete-mission"), 1);
});

test("war: a press while the last replay is still being read does nothing", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  app.run(`var reads = 0; window.LocalFolderBridge = { bytesToBase64: () => "QUJD", getStatus: () => ({ connected: true }),
    readLastReplay: () => { reads++; return new Promise(r => setTimeout(() => r({ ok: true, replayBase64: "QUJD", fileName: "LastReplay.rep", lastModified: Date.now() }), 60)); } }`);
  typeCode(app, "1234");
  app.el("btnUpdateBattlefield").click();
  await tick(10);
  app.el("btnUpdateBattlefield").click();
  await tick(150);
  assert.equal(app.run(`reads`), 1);
  assert.equal(count(app, "/api/complete-mission"), 1);
});

test("war: after a failure, an opened picker (cancelled or used) the button works; the retry with the file goes through", async () => {
  let n = 0;
  const app = loadApp({ "/api/complete-mission": () => {
    n++;
    if (n === 1) return { status: 500, body: { ok: false, error: "서버 오류" } };
    if (n === 2) return { status: 404, body: { ok: false } };
    return { status: 400, body: { ok: false, code: "bad_victory_code" } };
  } });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "4321");
  app.el("btnUpdateBattlefield").click();
  await tick(40);
  app.el("btnUpdateBattlefield").click();   // after the 500: works; this one opens the picker (404)
  await tick(40);
  assert.equal(app.run(`picks`), 1);
  // the picker was cancelled: nothing comes back, and the button works
  app.el("btnUpdateBattlefield").click();
  await tick(40);
  assert.equal(count(app, "/api/complete-mission"), 3);
  // a picked file after an opened picker goes through
  await app.run(`handleReplayFileObject({ name: "a.rep", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`);
  await tick(40);
  assert.equal(count(app, "/api/complete-mission"), 4);
  assert.equal(app.posts.at(-1).body.replayFileName, "a.rep");
  assert.equal(app.posts.at(-1).body.victoryCode, "4321");
});

test("409 request_in_progress on the update: one line, no box, no retry; the code and the progress stay", async () => {
  const app = loadApp({ "/api/complete-mission": () => BUSY });
  keep(app);
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "9907");
  app.el("btnUpdateBattlefield").click();
  await tick(60);
  assert.equal(count(app, "/api/complete-mission"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
  assert.equal(app.run(`picks`), 0);
  assert.equal(app.el("inputVictoryCode").value, "9907");
  assert.equal(app.run(`liveCampaignPhase`), "ready_to_play");
});

test("다음 미션 생성 pressed twice sends one request; a 409 is one line, no box", async () => {
  const app = loadApp({ "/api/generate-next-mission": () => later(60, BUSY) });
  keep(app);
  app.run(`activeScenarioId = "taros_iv"; liveCampaignPhase = "needs_next_mission"; isConquestComplete = () => false`);
  app.el("btnNextMission").click();
  app.el("btnNextMission").click();
  await tick(150);
  assert.equal(count(app, "/api/generate-next-mission"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
  app.el("btnNextMission").click();
  await tick(150);
  assert.equal(count(app, "/api/generate-next-mission"), 2, "free again");
});

test("a new campaign pressed twice sends one start; a 409 is one line, no box", async () => {
  const app = loadApp({ "/api/start-campaign": () => later(60, BUSY) });
  keep(app);
  app.run(`activeScenarioId = "taros_iv"; selectedIntroRace = "Terran"; canStartNewScenario = () => true`);
  app.el("btnIntroStart").click();
  app.el("btnIntroStart").click();
  await tick(150);
  assert.equal(count(app, "/api/start-campaign"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
});

test("a race change confirmed twice sends one switch; a 409 is one line, no box, and the race, count and map go back", async () => {
  const app = loadApp({ "/api/switch-race": () => later(60, BUSY) });
  keep(app);
  app.run(`activeScenarioId = "taros_iv"; raceMap["taros_iv"] = "Terran"; pendingSwitchRace = "Zerg"; campaignCfgMap["taros_iv"] = { limit: "10", completed: 3, enableVoice: false };
    var ownersBefore = JSON.stringify(getScenario().nodes.map(n => n.owner))`);
  app.el("btnSwitchConfirmYes").click();
  app.el("btnSwitchConfirmYes").click();
  await tick(150);
  assert.equal(count(app, "/api/switch-race"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
  assert.equal(app.run(`raceMap["taros_iv"]`), "Terran");
  assert.equal(app.run(`getScenarioCfg(getScenario()).completed`), 3);
  assert.equal(app.run(`JSON.stringify(getScenario().nodes.map(n => n.owner)) === ownersBefore`), true);
});

test("tournament: two presses send one report; a 409 keeps the code and the match, asks no state again", async () => {
  const app = loadApp({ "/api/tournament/report": () => later(60, BUSY) });
  keep(app);
  tournament(app, { fileName: "t1.scx", needsVictoryCode: true });
  typeCode(app, "2222");
  app.el("btnTournamentReport").click();
  app.el("btnTournamentReport").click();
  await tick(150);
  assert.equal(count(app, "/api/tournament/report"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
  assert.equal(count(app, "/api/tournament/state"), 0);
  assert.equal(app.el("inputVictoryCode").value, "2222");
  assert.equal(app.run(`getTournament(${JSON.stringify(SC_TN)}).progress.currentMatch.id`), "t1");
});

test("tournament start and build: a 409 is one line, no box", async () => {
  const app = loadApp({ "/api/tournament/start": () => BUSY, "/api/tournament/build": () => BUSY });
  keep(app);
  tournament(app, { fileName: "t1.scx", needsVictoryCode: true });
  app.run(`selectedIntroRace = "Terran"; canStartNewScenario = () => true; delete progressMap[${JSON.stringify(SC_TN)}]`);
  await app.run(`startTournamentFromIntro(getScenario(), null)`);
  await app.run(`onTournamentBuild()`);
  assert.equal(count(app, "/api/tournament/start"), 1);
  assert.equal(count(app, "/api/tournament/build"), 1);
  assert.equal(app.toasts().filter(x => x === BUSY_KO).length, 2, JSON.stringify(app.toasts()));
  assert.equal(app.run(`infos.length`), 0);
});

test("starting over while the server is busy (409 on reset-campaign): one line, this browser's progress stays", async () => {
  const app = loadApp({ "/api/reset-campaign": () => BUSY });
  keep(app);
  app.run(`activeScenarioId = "taros_iv"; progressMap["taros_iv"] = true; raceMap["taros_iv"] = "Terran"; var introOpened = 0; openScenarioIntro = () => { introOpened++; }`);
  await app.run(`resetScenarioCompletely(getScenario(), true)`);
  assert.equal(count(app, "/api/reset-campaign"), 1);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(app.run(`progressMap["taros_iv"]`), true);
  assert.equal(app.run(`raceMap["taros_iv"]`), "Terran");
  assert.equal(app.run(`introOpened`), 0);
});

test("the voice box while the server is busy (409 on scenario-settings): one line, the box goes back", async () => {
  const app = loadApp({ "/api/scenario-settings": () => BUSY });
  keep(app);
  app.run(`activeScenarioId = "taros_iv"; campaignCfgMap["taros_iv"] = { limit: "10", completed: 0, enableVoice: false }`);
  const box = app.el("chkScenarioVoice");
  box.checked = true;
  await box._fire("change", { target: box, preventDefault() {} });
  await tick(30);
  assert.ok(app.toasts().includes(BUSY_KO), JSON.stringify(app.toasts()));
  assert.equal(box.checked, false);
  assert.equal(app.run(`getScenarioCfg(getScenario()).enableVoice`), false);
});

test("entering the war room: a state answer that comes back during the screen animation is drawn too", async () => {
  const app = loadApp();
  app.run(`activeScenarioId = "taros_iv"; progressMap["taros_iv"] = true; isStartLayoutKnown = () => true;
    var renders = []; renderWarRoom = () => renders.push(activeScreen); updateWrHeaderFactionUi = () => {}; updateHowToPlayTooltip = () => {}; window.LocalFolderBridge.scenarioDeployFolder = id => id; updateHowToPlayTooltip = () => {};
    showScreen = () => { screenAnimTimer = 1; }; fetchServerScenarioState = async () => true; activeScreen = "select";`);
  await app.run(`enterWarRoom()`);
  await tick(20);
  assert.equal(app.run(`renders.length`), 2, "drawn before the switch and again with the server's state");
  app.run(`renders = []; screenAnimTimer = null; showScreen = () => {}; activeScreen = "menu"`);
  await app.run(`enterWarRoom()`);
  await tick(20);
  assert.equal(app.run(`renders.length`), 1, "not drawn again once the player is on another screen");
});

test("the busy line in English; other errors keep the server's words", () => {
  const app = loadApp();
  assert.equal(app.run(`serverReplyErrorText({ status: 500 }, { error: "서버 오류" }, "x")`), "서버 오류");
  assert.equal(app.run(`serverReplyErrorText({ status: 409 }, { code: "other", error: "다른 409" }, "x")`), "다른 409");
  app.run(`applyLanguage("en")`);
  assert.equal(app.run(`serverReplyErrorText({ status: 409 }, ${JSON.stringify(BUSY.body)}, "x")`), "Your previous request is still being processed. Please try again in a moment.");
});
