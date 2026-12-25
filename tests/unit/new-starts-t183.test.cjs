// T183: "시작 위치 바꾸기" in the mission panel, and a lost tournament match made again with other starts (T182).
//  - the button shows only when there is a current mission: a war mission being played, a tournament match with a file;
//    not while the next mission is to be made, once the campaign or the tournament is won, nor for an online guest;
//  - pressing it asks first, sends POST /api/mission/new-starts { scenarioId } once (not again while it waits),
//    and takes the new file the usual way; newMission: false shows the server's reason and takes no file;
//  - a tournament loss answered with newMission: true takes the new file and says so; false keeps the old words.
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
  const base = stub();
  return new Proxy({}, {
    get(t, k) {
      if (k === "addEventListener" || k === "removeEventListener") return () => {};
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector") return () => null;
      if (k === "dataset") return (t.dataset = t.dataset || {});
      if (k in t) return t[k];
      return base[k];
    },
    set(t, k, v) { t[k] = v; return true; }
  });
}

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
}

// routes: url prefix -> (opts) => { status, body } or a promise of it.
function loadApp(routes = {}) {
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
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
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
  // The sign-in and Maps folder checks have their own tests; what is shown, deployed and asked is recorded here.
  run(`ensureSignedInForOnlinePlay = () => true; ensureMissionFolderReady = async () => true;
    var shown = []; var toasts = []; var deployed = []; var asked = 0; var answer = true;
    showInfo = (title, text) => { shown.push({ title, text }); };
    toast = msg => { toasts.push(String(msg)); };
    tryAutoDeployMissionToLocalFolder = async (data, id) => { deployed.push({ kind: "war", fileName: data.fileName, downloadUrl: data.downloadUrl, id }); };
    deployTournamentMission = async (sc, m) => { deployed.push({ kind: "tournament", fileName: m && m.fileName }); };
    askNewStartsConfirm = async () => { asked++; return answer; };
    renderWarRoom = () => {}; renderTournamentRoom = () => {};`);
  return { run, json: code => JSON.parse(run(`JSON.stringify(${code})`)), el: id => sandbox.document.getElementById(id), calls };
}

const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const WAR_MISSION = { fileName: "EP01_Terran_M01.scx", downloadUrl: "/api/download-mission?file=EP01_Terran_M01.scx" };

function pickWar(app, { phase = "ready_to_play", mission = WAR_MISSION } = {}) {
  const id = app.run(`(window.SCENARIOS.find(s => !isTournamentScenario(s) && (s.nodes || []).length > 0) || {}).id`);
  assert.ok(id, "a war scenario");
  app.run(`activeScenarioId = ${JSON.stringify(id)}; activeScreen = "warroom"; progressMap[activeScenarioId] = true;
    campaignCfgMap[activeScenarioId] = { limit: "10", completed: 1, enableVoice: false };
    serverScenarioStateCache.set(activeScenarioId, { worldState: { campaignPhase: ${JSON.stringify(phase)}, currentMission: ${JSON.stringify(mission)} } });
    liveCampaignPhase = ${JSON.stringify(phase)};`);
  return id;
}

const TN_ID = "starleague_2001";
const tour = ({ phase = "ready_to_play", attempt = 1, file = "SL_ro16_A5.scx" } = {}) => ({
  scenarioId: TN_ID,
  progress: {
    phase, race: "Terran", player: { name: "임요환" },
    currentMatch: phase === "champion" ? null : { attempt, stageName: "16강", mission: file ? { fileName: file, downloadUrl: `/api/download-mission?file=${file}` } : null }
  }
});

function pickTournament(app, t = tour()) {
  app.run(`SCENARIOS.push(tournamentScenarioFromListEntry({ id: ${JSON.stringify(TN_ID)}, name: "스타리그", type: "tournament", playableRaces: ["Terran"] }));
    activeScenarioId = ${JSON.stringify(TN_ID)}; activeScreen = "warroom";
    rememberTournament(${JSON.stringify(TN_ID)}, ${JSON.stringify(t)});`);
}

const btn = app => app.el("btnNewStarts");
const sync = app => { app.run("syncNewStartsButton(getScenario())"); return { hidden: !!btn(app).hidden, disabled: !!btn(app).disabled }; };

test("war: shown while a mission is played, with its words; hidden before the next mission, once won, and for a guest", () => {
  const app = loadApp();
  pickWar(app);
  assert.deepEqual(sync(app), { hidden: false, disabled: false });
  assert.equal(btn(app).textContent, "시작 위치 바꾸기");
  assert.match(btn(app).title, /시작 위치만 바꿔 다시 만듭니다/);
  assert.match(btn(app).title, /하루 횟수는 줄지 않습니다/);
  // the war room's button update also updates this one
  btn(app).hidden = true;
  app.run("updateActionButtonsUi()");
  assert.equal(btn(app).hidden, false);

  app.run(`liveCampaignPhase = "needs_next_mission"`);
  assert.equal(sync(app).hidden, true, "a result was reported: the next mission is to be made");
  app.run(`liveCampaignPhase = "ready_to_play"; serverScenarioStateCache.get(activeScenarioId).worldState.currentMission = null`);
  assert.equal(sync(app).hidden, true, "no mission file");
  pickWar(app);
  app.run(`serverScenarioStateCache.get(activeScenarioId).worldState.endingReached = true`);
  assert.equal(sync(app).hidden, true, "the campaign is won");
  pickWar(app);
  app.run(`liveCampaignPhase = "ending"`);
  assert.equal(sync(app).hidden, true, "the ending");
  pickWar(app);
  app.run("serverLoginRequired = true");
  assert.equal(sync(app).hidden, true, "an online guest");
  app.run("serverLoginRequired = false");
  app.run(`currentLang = "en"`);
  sync(app);
  assert.equal(btn(app).textContent, "Change start positions");
});

test("tournament: shown with the current match's file; hidden with no file and once the tournament is won", () => {
  const app = loadApp();
  pickTournament(app);
  assert.deepEqual(sync(app), { hidden: false, disabled: false });
  app.run(`rememberTournament(${JSON.stringify(TN_ID)}, ${JSON.stringify(tour({ phase: "needs_mission", file: null }))})`);
  assert.equal(sync(app).hidden, true);
  app.run(`rememberTournament(${JSON.stringify(TN_ID)}, ${JSON.stringify(tour({ phase: "champion" }))})`);
  assert.equal(sync(app).hidden, true);
});

test("war: asks first, sends the scenario once, takes the new file and says so", async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const app = loadApp({
    "/api/mission/new-starts": async () => {
      await gate;
      return { status: 200, body: { ok: true, newMission: true, message: "자리를 바꿨습니다", worldState: { campaignPhase: "ready_to_play", currentMission: { fileName: "EP01_Terran_M01.scx", downloadUrl: "/api/download-mission?file=EP01_Terran_M01.scx&v=2" } } } };
    }
  });
  const id = pickWar(app);
  // "취소": nothing is sent
  app.run("answer = false");
  await app.run("onNewStarts()");
  assert.equal(app.run("asked"), 1);
  assert.equal(app.calls.filter(c => c.url === "/api/mission/new-starts").length, 0);

  app.run("answer = true");
  const first = app.run("onNewStarts()");
  await tick();
  assert.equal(btn(app).disabled, true, "not pressable while it is made");
  const second = app.run("onNewStarts()");   // a second press meanwhile
  release();
  await Promise.all([first, second]);
  const sent = app.calls.filter(c => c.url === "/api/mission/new-starts");
  assert.equal(sent.length, 1, "one request");
  assert.equal(sent[0].opts.method, "POST");
  assert.deepEqual(JSON.parse(sent[0].opts.body), { scenarioId: id });
  assert.deepEqual(app.json("deployed"), [{ kind: "war", fileName: "EP01_Terran_M01.scx", downloadUrl: "/api/download-mission?file=EP01_Terran_M01.scx&v=2", id }]);
  assert.ok(app.json("toasts").some(s => s.includes("새 파일로 플레이해 주세요")));
  assert.equal(app.json("shown").length, 0);
  assert.equal(btn(app).disabled, false, "pressable again");
  assert.equal(btn(app).hidden, false);
});

test("war: newMission false shows the server's reason and takes no file; an error shows its text", async () => {
  let reply = { status: 200, body: { ok: true, newMission: false, message: "이 미션은 지금 다시 만들 수 없습니다(미션 정보나 기본 맵이 이 서버에 없음). 지금 파일로 해 주세요." } };
  const app = loadApp({ "/api/mission/new-starts": () => reply });
  pickWar(app);
  await app.run("onNewStarts()");
  const shown = app.json("shown");
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "시작 위치를 바꾸지 못했습니다");
  assert.equal(shown[0].text, reply.body.message, "the server's reason as it is, said once");
  assert.equal(app.json("deployed").length, 0);

  reply = { status: 404, body: { ok: false, error: "진행 중인 미션이 없습니다." } };
  await app.run("onNewStarts()");
  assert.match(app.json("shown")[1].text, /진행 중인 미션이 없습니다/);
  // no reason sent: the page's own words
  reply = { status: 200, body: { ok: true, newMission: false } };
  await app.run("onNewStarts()");
  assert.match(app.json("shown")[2].text, /지금 파일로 그대로 플레이하면 됩니다/);
  assert.equal(app.json("deployed").length, 0);
  assert.equal(btn(app).disabled, false);
});

test("tournament: the new match file is taken from the answer's tournament", async () => {
  const app = loadApp({
    "/api/mission/new-starts": () => ({ status: 200, body: { ok: true, newMission: true, message: "", tournament: tour({ file: "SL_ro16_A5_b.scx" }) } })
  });
  pickTournament(app);
  await app.run("onNewStarts()");
  assert.deepEqual(app.json("deployed"), [{ kind: "tournament", fileName: "SL_ro16_A5_b.scx" }]);
  assert.equal(app.run(`getTournament(${JSON.stringify(TN_ID)}).progress.currentMatch.mission.fileName`), "SL_ro16_A5_b.scx");
  assert.equal(app.run("tournamentRequestBusy"), false);
  // not while another tournament request waits
  app.run("tournamentRequestBusy = true");
  await app.run("onNewStarts()");
  assert.equal(app.calls.filter(c => c.url === "/api/mission/new-starts").length, 1);
});

test("a lost tournament match made again with other starts takes the new file; otherwise the same words as before", async () => {
  let reply = null;
  const app = loadApp({ "/api/tournament/report": () => reply });
  pickTournament(app);
  app.run("isDebugMode = false");
  reply = { status: 200, body: { ok: true, action: "retry", newMission: true, tournament: tour({ attempt: 2, file: "SL_ro16_A5_c.scx" }) } };
  await app.run(`onTournamentReport("defeat")`);
  assert.deepEqual(app.json("deployed"), [{ kind: "tournament", fileName: "SL_ro16_A5_c.scx" }]);
  assert.ok(app.json("toasts").some(s => s.includes("시작 위치를 바꿔 새로 만들었습니다") && s.includes("새 파일로 다시 도전해 주세요") && s.includes("2번째 도전")));

  reply = { status: 200, body: { ok: true, action: "retry", newMission: false, tournament: tour({ attempt: 3 }) } };
  await app.run(`onTournamentReport("defeat")`);
  assert.equal(app.json("deployed").length, 1, "the same file: nothing taken");
  assert.equal(app.json("toasts").pop(), "같은 경기를 다시 합니다. (3번째 도전)");
});
