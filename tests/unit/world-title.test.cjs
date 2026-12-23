// The world-situation title at the top of the war room (T053): the server may cut a long event line
// in the middle of "[...]"; the screen shows the whole line from the summary, or ends before the bracket.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CLIENT = path.resolve(__dirname, "..", "..", "client");
// The page scripts in index.html order (app code included), so a split of the app code needs no edit here.
const SCRIPTS = require("./client-scripts.cjs").clientScripts();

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
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, stub()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const store = new Map();
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear()
    },
    location: { protocol: "file:", hostname: "localhost", search: "", href: "file:///index.html" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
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
  return { sandbox, run: code => vm.runInContext(code, sandbox), el: id => document.getElementById(id) };
}

// What the server sent after a continent was cleared (seen in the T048 check).
const LINE = "오리온-IX — 여명 협곡 대륙 정복 완료 — 다음 원정지 [오리온-IX — 백금 고원 대륙] 상륙 개시!";
const CUT = LINE.slice(0, 34);
const SUMMARY = `${LINE} 전선의 힘의 균형이 급격히 요동치고 있습니다. 새로운 세력 구도에 맞춰 이번 턴의 작전 목표를 신중하게 선택하십시오.`;

test("the server's cut really ends inside the bracket", () => {
  assert.ok(CUT.endsWith("다음 원정지 ["), CUT);
});

test("a title cut inside [...] shows the whole line from the summary", () => {
  const app = loadApp();
  app.sandbox.__a = [CUT, SUMMARY];
  assert.equal(app.run(`tidyWorldSituationTitle(__a[0], __a[1])`), LINE);
});

test("without the line in the summary, the title ends before the bracket", () => {
  const app = loadApp();
  app.sandbox.__a = [CUT, "다른 요약 문장입니다."];
  assert.equal(app.run(`tidyWorldSituationTitle(__a[0], __a[1])`), "오리온-IX — 여명 협곡 대륙 정복 완료 — 다음 원정지…");
  app.sandbox.__a = ["적 함대 (북부 전선", ""];
  assert.equal(app.run(`tidyWorldSituationTitle(__a[0], __a[1])`), "적 함대…");
});

test("whole titles are shown unchanged", () => {
  const app = loadApp();
  for (const title of ["최종 결전의 서막", "턴 3 전선 전략 보고", "[속보] 북부 전선 붕괴", "적 함대 (북부) 상륙", ""]) {
    app.sandbox.__a = [title, SUMMARY];
    assert.equal(app.run(`tidyWorldSituationTitle(__a[0], __a[1])`), title);
  }
});

test("the war room banner uses it", () => {
  const app = loadApp();
  app.sandbox.__plan = { worldSituationTitle: CUT, worldSituationSummary: SUMMARY, turnNumber: 2 };
  app.run(`serverScenarioStateCache.set("valkarion_sector", { turnPlan: __plan, worldState: {} });
    renderTurnSituationBanner(window.SCENARIOS.find(s => s.id === "valkarion_sector"))`);
  assert.equal(app.el("tsbTitle").textContent, LINE);
});
