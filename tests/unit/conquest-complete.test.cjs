// Right panel after the campaign is won (T034): the city and mission preview give way to a
// "conquest complete" summary, and the next-mission button is hidden and refuses to run.
// Loads the real client scripts (app code included) into a sandbox with a catch-all fake DOM.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CLIENT = path.resolve(__dirname, "..", "..", "client");
// The page scripts in index.html order (app code included), so a split of the app code needs no edit here.
const SCRIPTS = require("./client-scripts.cjs").clientScripts();

// Any property read gives another stub, any call returns a stub, and values that are set are kept,
// so the app code can wire its buttons and render without a browser; the test reads back what was set.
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

function loadApp() {
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") {
        return id => {
          if (!elements.has(id)) elements.set(id, stub());
          return elements.get(id);
        };
      }
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const store = new Map();
  const calls = { fetch: [] };
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL,
    document,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear()
    },
    location: { protocol: "file:", hostname: "localhost", search: "", href: "file:///index.html" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async url => { calls.fetch.push(String(url)); return { ok: false, status: 500, json: async () => ({}) }; },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => stub(),
    Image: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of SCRIPTS) {
    const file = path.join(CLIENT, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  const run = code => vm.runInContext(code, sandbox);
  const el = id => sandbox.document.getElementById(id);
  return { sandbox, run, el, calls };
}

// Opens earth_invasion as a Zerg campaign; `ending` sets the server's endingReached flag.
function openEarth(app, { ending }) {
  app.run(`
    activeScenarioId = "earth_invasion";
    raceMap["earth_invasion"] = "Zerg";
    progressMap["earth_invasion"] = true;
    campaignCfgMap["earth_invasion"] = { limit: "10", completed: 5 };
    serverScenarioStateCache.set("earth_invasion", { worldState: {
      endingReached: ${!!ending},
      completedMissions: 5,
      history: [{}, {}, {}, {}, {}, {}]
    } });
    liveCampaignPhase = "ready_to_play";
  `);
  return app.run(`getScenario()`);
}

test("a running campaign still shows the city and its mission preview", () => {
  const app = loadApp();
  const sc = openEarth(app, { ending: false });
  assert.equal(app.run(`isConquestComplete(getScenario())`), false);
  app.run(`renderInspector(getScenario())`);
  const html = app.el("mapInspector").innerHTML;
  assert.match(html, /insp-lore/);
  assert.doesNotMatch(html, /conquestCompletePanel/);
  assert.ok(sc.nodes.length > 0);
});

test("after the server reports the ending, the panel shows the conquest result, not a city", () => {
  const app = loadApp();
  openEarth(app, { ending: true });
  assert.equal(app.run(`isConquestComplete(getScenario())`), true);
  app.run(`renderInspector(getScenario())`);
  const html = app.el("mapInspector").innerHTML;
  const headline = app.run(`getScenarioEndingInfo(getScenario()).headline`);
  assert.match(html, /conquestCompletePanel/);
  assert.ok(html.includes(headline), `headline ${headline}`);
  assert.ok(html.includes("6개 (승리 5회)"), "missions fought and won");
  // The banner under the map counts wins in the same words as the panel (T042).
  const banner = app.run(`getScenarioEndingInfo(getScenario()).fullBanner`);
  assert.ok(banner.includes("(승리 5회)"), banner); // the same 5 wins as the panel, not the 10-mission goal
  assert.doesNotMatch(banner, /미션 달성/);
  assert.ok(html.includes("승리 세력"));
  assert.ok(html.includes("시나리오 선택으로"));
  assert.doesNotMatch(html, /insp-lore|insp-mission-preview|미션 개요|지역 정보/);
});

test("a late mission preview cannot bring a city back", () => {
  const app = loadApp();
  openEarth(app, { ending: true });
  app.run(`renderInspectorHtml(getScenario(), getScenario().nodes[0], {
    regionLore: "LATE-LORE", missionOverview: "LATE-OVERVIEW", archetypeLabel: "x", tone: "emerald" }, "ready")`);
  const html = app.el("mapInspector").innerHTML;
  assert.match(html, /conquestCompletePanel/);
  assert.doesNotMatch(html, /LATE-LORE|LATE-OVERVIEW/);
});

test("a limited campaign marked completed here counts as complete without the server flag", () => {
  const app = loadApp();
  openEarth(app, { ending: false });
  app.run(`progressMap["earth_invasion"] = "completed"`);
  assert.equal(app.run(`isConquestComplete(getScenario())`), true);
  app.run(`campaignCfgMap["earth_invasion"] = { limit: "10", completed: 10 }; progressMap["earth_invasion"] = true;`);
  assert.equal(app.run(`isConquestComplete(getScenario())`), true);
  app.run(`campaignCfgMap["earth_invasion"] = { limit: "infinite", completed: 40 };`);
  assert.equal(app.run(`isConquestComplete(getScenario())`), false, "an endless campaign is never complete by count");
});

test("next mission and update buttons are hidden and disabled once complete", () => {
  const app = loadApp();
  openEarth(app, { ending: false });
  app.run(`updateActionButtonsUi()`);
  assert.equal(app.el("btnNextMission").hidden, false);
  assert.equal(app.el("btnUpdateBattlefield").hidden, false);

  openEarth(app, { ending: true });
  app.run(`updateActionButtonsUi()`);
  assert.equal(app.el("btnNextMission").hidden, true);
  assert.equal(app.el("btnNextMission").disabled, true);
  assert.equal(app.el("btnUpdateBattlefield").hidden, true);
  assert.equal(app.el("btnUpdateBattlefield").disabled, true);
});

// Without the guard onNextMission goes on to the Maps folder check and waits for a dialog answer,
// so a short timeout turns that into a quick failure.
test("generating a next mission after the conquest sends nothing to the server", { timeout: 10000 }, async () => {
  const app = loadApp();
  openEarth(app, { ending: true });
  app.sandbox.location.protocol = "http:";
  app.calls.fetch.length = 0;
  await app.run(`onNextMission()`);
  assert.deepEqual(app.calls.fetch.filter(u => u.includes("generate-next-mission")), []);
  assert.equal(app.el("toast").textContent, "정복을 마친 캠페인이라 다음 미션이 없습니다.");
});

test("the conquest panel is in English too", () => {
  const app = loadApp();
  openEarth(app, { ending: true });
  app.run(`currentLang = "en"; renderInspector(getScenario())`);
  const html = app.el("mapInspector").innerHTML;
  assert.ok(html.includes("Campaign Complete"));
  assert.ok(html.includes("Earth Conquered!"));
  assert.ok(html.includes("6 (5 wins)"));
  assert.ok(html.includes("To Scenario Select"));
  assert.ok(app.run(`getScenarioEndingInfo(getScenario()).fullBanner`).includes("(5 wins)"));
  // Faction names come from the scenario data (one language only); everything else is English.
  const victorName = app.run(`getFaction(getScenario(), getPlayerFactionId(getScenario())).name`);
  assert.doesNotMatch(html.split(victorName).join(""), /[가-힣]/, "no Korean left in the English panel");
});
