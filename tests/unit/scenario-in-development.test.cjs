// A scenario marked `status: "in_development"` in its data (T064) is listed as "(개발중)", dimmed,
// and cannot be started; a save that already exists for it can still be continued.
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
const DEV_ID = "three_kingdoms";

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

// Like the other app tests, but elements keep their click handlers so a test can press a button.
function loadApp() {
  const elements = new Map();
  const handlers = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") {
        return id => {
          if (!elements.has(id)) {
            const el = stub();
            el.addEventListener = (type, fn) => {
              if (type === "click") handlers.set(id, fn);
            };
            elements.set(id, el);
          }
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
  const click = id => {
    const fn = handlers.get(id);
    assert.ok(fn, `no click handler on #${id}`);
    return fn();
  };
  // The scenario is marked here, so the test does not depend on the data file having the mark yet.
  run(`window.SCENARIOS.find(s => s.id === "${DEV_ID}").status = "in_development"`);
  return { sandbox, run, el, click, calls };
}

// The HTML of one card in the scenario list.
function cardHtml(app, id) {
  const html = app.el("scenarioList").innerHTML;
  const start = html.indexOf(`data-id="${id}"`);
  assert.ok(start >= 0, `card ${id} is listed`);
  const open = html.lastIndexOf("<button", start);
  return html.slice(open, html.indexOf("</button>", start));
}

test("the card says (개발중), is dimmed and explains itself on hover", () => {
  const app = loadApp();
  app.run(`renderScenarioSelect()`);
  const card = cardHtml(app, DEV_ID);
  assert.ok(card.includes("(개발중)"), card);
  assert.match(card, /class="scenario-item[^"]*\bin-dev\b/);
  assert.match(card, /aria-disabled="true"/);
  assert.match(card, /title="아직 개발 중인 시나리오라 새로 시작할 수 없습니다\."/);
  assert.doesNotMatch(card, /신규/, "no 'new' badge on a scenario that cannot be started");

  const other = cardHtml(app, "earth_invasion");
  assert.doesNotMatch(other, /개발중|in-dev|aria-disabled/);
  assert.match(other, /신규/);

  app.run(`currentLang = "en"; renderScenarioSelect()`);
  const en = cardHtml(app, DEV_ID);
  assert.ok(en.includes("(In development)"), en);
  assert.match(en, /title="This scenario is still in development and cannot be started yet\."/);
});

test("the select screen never lands on a scenario in development", () => {
  const app = loadApp();
  app.run(`activeScenarioId = "${DEV_ID}"; renderScenarioSelect()`);
  assert.notEqual(app.run(`activeScenarioId`), DEV_ID);
  assert.match(app.el("scenarioList").innerHTML, /class="scenario-item active[^"]*" data-id="(?!three_kingdoms)/);
  assert.equal(app.el("btnSelectPlay").disabled, false);
});

test("a scenario in development does not start from any start button", async () => {
  const app = loadApp();
  // Forced past the select screen, which would not land here on its own.
  app.run(`activeScenarioId = "${DEV_ID}"`);
  assert.equal(app.run(`canStartNewScenario(getScenario())`), false);

  app.click("btnSelectPlay");
  assert.notEqual(app.el("introTitle").textContent, app.run(`getScenario().name`), "the intro did not open");
  assert.equal(app.el("toast").textContent, "아직 개발 중인 시나리오라 새로 시작할 수 없습니다.");

  app.run(`openScenarioIntro(getScenario())`);
  assert.notEqual(app.el("introTitle").textContent, app.run(`getScenario().name`));

  app.calls.fetch.length = 0;
  await app.click("btnIntroStart");
  assert.equal(app.run(`!!progressMap["${DEV_ID}"]`), false, "no campaign was started");
  assert.equal(app.run(`!!campaignCfgMap["${DEV_ID}"]`), false);
  assert.deepEqual(app.calls.fetch, []);
});

test("a save of a scenario in development can still be continued but not started over", async () => {
  const app = loadApp();
  app.run(`progressMap["${DEV_ID}"] = true; campaignCfgMap["${DEV_ID}"] = { limit: "10", completed: 3 };
    activeScenarioId = "${DEV_ID}"; renderScenarioSelect()`);
  assert.equal(app.run(`activeScenarioId`), DEV_ID, "a scenario with a save stays selectable");
  const card = cardHtml(app, DEV_ID);
  assert.ok(card.includes("(개발중)"));
  assert.doesNotMatch(card, /in-dev|aria-disabled/);
  assert.match(card, /진행 중/);
  assert.equal(app.el("btnSelectPlay").disabled, false);

  app.click("btnSelectPlay");
  assert.equal(app.el("modalContinue").hidden, false, "the continue dialog opens");
  assert.equal(app.el("btnContinueRestart").hidden, true, "starting over is not offered");

  // Even if the restart path is reached, the save is not wiped.
  app.click("btnContinueRestart");
  assert.notEqual(app.el("modalOverwriteConfirm").hidden, false);
  await app.click("btnOverwriteYes");
  assert.equal(app.run(`progressMap["${DEV_ID}"]`), true, "the save is kept");
  assert.equal(app.run(`campaignCfgMap["${DEV_ID}"].completed`), 3);
});

test("scenarios without the mark start as before", () => {
  const app = loadApp();
  app.run(`activeScenarioId = "earth_invasion"; renderScenarioSelect()`);
  assert.equal(app.run(`canStartNewScenario(getScenario())`), true);
  app.click("btnSelectPlay");
  assert.equal(app.el("introTitle").textContent, app.run(`getScenario().name`), "the intro opens");

  app.run(`progressMap["earth_invasion"] = true; onSelectPlay()`);
  assert.equal(app.el("btnContinueRestart").hidden, false, "starting over is still offered");
});
