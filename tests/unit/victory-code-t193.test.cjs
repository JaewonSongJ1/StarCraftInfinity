// T193: the victory code box by the result buttons (the server side is T192, here answered by a fake server).
//  - the box shows only when the current mission or match has needsVictoryCode, and only while its button can be used;
//  - digits only, 4 of them; without 4 digits the button sends nothing and says so; Enter in the box presses the button;
//  - with a code, "승리하였습니까?" is not asked; without (last mission, older missions) it is asked as before (T191);
//  - victoryCode goes in the body of /api/complete-mission and /api/tournament/report, and again in the retry after a
//    replay pick; bad_victory_code: one line, the box focused, nothing else; a new mission empties the box;
//  - the "?" by the box carries the user's words; the banner and the play tip say where the code comes from.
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

test("war: the box shows only with needsVictoryCode, only while the update button is usable", async () => {
  const app = loadApp();
  war(app, { id: "M1", fileName: "a.scx", needsVictoryCode: false });
  assert.equal(app.el("victoryCodeWrap").hidden, true);
  war(app, { id: "M1", fileName: "a.scx" });
  assert.equal(app.el("victoryCodeWrap").hidden, true, "an older mission without the field asks no code");
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  assert.equal(app.el("victoryCodeWrap").hidden, false);
  assert.equal(app.el("inputVictoryCode").placeholder, "승리 코드");
  app.run(`liveCampaignPhase = "needs_next_mission"; syncVictoryCodeUi()`);
  assert.equal(app.el("victoryCodeWrap").hidden, true);
});

test("digits only, 4 of them; fewer sends nothing and says so; no 승리하였습니까?", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "9a9 07x5");
  assert.equal(app.el("inputVictoryCode").value, "9907");
  typeCode(app, "12");
  app.el("btnUpdateBattlefield").click();
  await tick();
  assert.equal(app.posts.length, 0);
  assert.equal(app.el("modalAskVictory").hidden, true, "no yes/no dialog for a mission with a code");
  assert.deepEqual(app.toasts(), ["승리 코드 4자리를 넣어 주세요."]);
  assert.deepEqual(app.focusLog, ["inputVictoryCode"]);
});

test("war: the code goes in the body; a wrong one says so, focuses the box and changes nothing", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "9907");
  app.el("btnUpdateBattlefield").click();
  await tick(40);
  assert.equal(app.posts.length, 1);
  assert.match(app.posts[0].url, /^\/api\/complete-mission\?/);
  assert.equal(app.posts[0].body.victoryCode, "9907");
  assert.doesNotMatch(app.posts[0].url, /debugWin/);
  assert.ok(app.toasts().includes("승리 코드가 맞지 않습니다."));
  assert.equal(app.focusLog.at(-1), "inputVictoryCode");
  assert.equal(app.run(`liveCampaignPhase`), "ready_to_play");
  assert.equal(app.el("inputVictoryCode").value, "9907", "the box keeps what was typed to fix it");
  assert.equal(app.run(`picks`), 0, "a refused code opens no replay picker");
});

test("Enter in the box presses the result button", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "bad_victory_code" } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "1234");
  await app.el("inputVictoryCode")._fire("keydown", { key: "a", preventDefault() {} });
  await tick();
  assert.equal(app.posts.length, 0, "other keys do nothing");
  let prevented = false;
  await app.el("inputVictoryCode")._fire("keydown", { key: "Enter", preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  await tick(40);
  assert.equal(app.posts.length, 1);
  assert.equal(app.posts[0].body.victoryCode, "1234");
});

test("war online: no LastReplay.rep, the picker opens and the retry carries the same code; a win empties the box", async () => {
  let n = 0;
  const app = loadApp({ "/api/complete-mission": () => (++n === 1 ? { status: 404, body: { ok: false } } : { status: 200, body: { ok: true } }) });
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  typeCode(app, "4321");
  app.el("btnUpdateBattlefield").click();
  await tick(40);
  assert.equal(app.run(`picks`), 1);
  await app.run(`handleReplayFileObject({ name: "a.rep", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`);
  await tick(40);
  assert.equal(app.posts.length, 2);
  assert.equal(app.posts[1].body.victoryCode, "4321");
  assert.equal(app.posts[1].body.replayFileName, "a.rep");
  assert.equal(app.el("inputVictoryCode").value, "");
});

test("a mission without a code still asks 승리하였습니까? and sends no victoryCode", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "x" } }) });
  war(app, { id: "M9", fileName: "z.scx", needsVictoryCode: false });
  typeCode(app, "5555");
  app.el("btnUpdateBattlefield").click();
  await tick();
  assert.equal(app.el("modalAskVictory").hidden, false);
  assert.equal(app.posts.length, 0);
  app.el("btnAskVictoryYes").click();
  await tick(40);
  assert.equal(app.posts.length, 1);
  assert.equal("victoryCode" in app.posts[0].body, false);
});

test("victory_code_required from the server shows the box even when the state here had no code", async () => {
  const app = loadApp({ "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "victory_code_required" } }) });
  war(app, { id: "M3", fileName: "c.scx" });
  assert.equal(app.el("victoryCodeWrap").hidden, true);
  app.el("btnUpdateBattlefield").click();
  await tick();
  app.el("btnAskVictoryYes").click();
  await tick(40);
  assert.equal(app.el("victoryCodeWrap").hidden, false);
  assert.ok(app.toasts().includes("승리 코드 4자리를 넣어 주세요."));
  assert.equal(app.focusLog.at(-1), "inputVictoryCode");
});

test("war debug mode: after 해당 게임 승리 the update goes with debugWin=true and no code", async () => {
  const app = loadApp({
    "/api/debug-simulate-win": () => ({ status: 200, body: { ok: true } }),
    "/api/complete-mission": () => ({ status: 400, body: { ok: false, code: "x" } })
  });
  app.run(`isDebugMode = true`);
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  await app.run(`onDebugWin()`);
  app.el("btnUpdateBattlefield").click();
  await tick(40);
  const upd = app.posts.find(p => p.url.startsWith("/api/complete-mission"));
  assert.match(upd.url, /debugWin=true/);
  assert.equal("victoryCode" in upd.body, false);
});

test("tournament: the box by 경기 결과 업데이트, the code in the report, retry with the file, a new match empties it", async () => {
  let n = 0;
  const app = loadApp({
    "/api/tournament/report": () => {
      n++;
      if (n === 1) return { status: 400, body: { ok: false, code: "bad_victory_code" } };
      if (n === 2) return { status: 404, body: { ok: false } };
      return { status: 200, body: { ok: true, action: "next", tournament: { progress: { phase: "ready_to_play", race: "Terran", currentMatch: { id: "t2", mission: { fileName: "t2.scx", needsVictoryCode: true } } } } } };
    }
  });
  tournament(app, { fileName: "t1.scx", needsVictoryCode: true });
  assert.equal(app.el("victoryCodeWrap").hidden, false);
  app.el("btnTournamentReport").click();
  await tick();
  assert.equal(app.posts.length, 0);
  typeCode(app, "1111");
  app.el("btnTournamentReport").click();
  await tick(40);
  assert.equal(app.posts[0].body.victoryCode, "1111");
  assert.ok(app.toasts().includes("승리 코드가 맞지 않습니다."));
  typeCode(app, "2222");
  app.el("btnTournamentReport").click();
  await tick(40);
  assert.equal(app.run(`picks`), 1);
  await app.run(`handleReplayFileObject({ name: "m.rep", size: 3, arrayBuffer: async () => new ArrayBuffer(3) })`);
  await tick(40);
  assert.equal(app.posts.length, 3);
  assert.equal(app.posts[2].body.victoryCode, "2222");
  assert.equal(app.posts[2].body.replayFileName, "m.rep");
  app.run(`syncVictoryCodeUi()`);
  assert.equal(app.el("inputVictoryCode").value, "");
  // A match without a code (the last one) asks 승리하였습니까? again.
  tournament(app, { fileName: "final.scx", needsVictoryCode: false }, "t6");
  assert.equal(app.el("victoryCodeWrap").hidden, true);
  app.el("btnTournamentReport").click();
  await tick();
  assert.equal(app.el("modalAskVictory").hidden, false);
});

test("a new mission empties the box, the same mission keeps it", () => {
  const app = loadApp();
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true, generatedAtUtc: "2026-12-26T00:00:00Z" });
  typeCode(app, "7777");
  app.run(`syncVictoryCodeUi()`);
  assert.equal(app.el("inputVictoryCode").value, "7777");
  war(app, { id: "M3", fileName: "c.scx", needsVictoryCode: true, generatedAtUtc: "2026-12-26T01:00:00Z" });
  assert.equal(app.el("inputVictoryCode").value, "");
});

test("words: the ? has the user's sentence; banner, tournament text and play tip say where the code comes from; English", () => {
  const app = loadApp();
  assert.equal(app.run(`t("vc_help")`), "게임에서 승리하면 게임 화면에 코드가 출력됩니다. 해당 코드를 입력해야 다음 미션이 해금됩니다.");
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  assert.match(html, /id="victoryCodeWrap" hidden>[\s\S]*?class="help-tip" id="victoryCodeHelp" tabindex="0"[^>]*>\?<span class="help-tip-box" data-i18n="vc_help">/);
  app.el("missionBannerText").textContent = app.run(`t("mission_banner_created")`);
  app.run(`updateHowToPlayTooltip("SCInfinity_TarosIV", "b.scx")`);
  war(app, { id: "M2", fileName: "b.scx", needsVictoryCode: true });
  assert.equal(app.el("missionBannerText").textContent, app.run(`t("mission_banner_code")`));
  assert.match(app.el("howToPlayTooltip").textContent, /승리 코드가 나옵니다\.$/);
  war(app, { id: "M9", fileName: "z.scx", needsVictoryCode: false });
  assert.equal(app.el("missionBannerText").textContent, app.run(`t("mission_banner_created")`));
  assert.doesNotMatch(app.el("howToPlayTooltip").textContent, /승리 코드/);
  app.run(`applyLanguage("en")`);
  assert.equal(app.run(`t("vc_help")`), "When you win, a code appears on the game screen. Enter that code to unlock the next mission.");
  assert.equal(app.run(`t("vc_bad")`), "The victory code is not right.");
  for (const k of ["vc_placeholder", "vc_aria", "vc_help_label", "vc_need", "mission_banner_code", "how_to_play_code", "tn_mission_text_code"]) {
    assert.notEqual(app.run(`t(${JSON.stringify(k)})`), k);
  }
});
