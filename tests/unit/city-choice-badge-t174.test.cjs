// T174: "선택 가능" over the cities the player can pick on the war map, "선택됨" over the picked one.
//  - only while the next battlefield is picked (after a result, before "다음 미션 생성"): not at the
//    start, not while a mission is played, not for an online guest;
//  - the tag is part of the city's group, so pressing it picks the city;
//  - tags of close cities do not cover each other or the cities and their names;
//  - no movement of its own, and the city ring stops with prefers-reduced-motion.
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
      if (k === "addEventListener") return () => {};
      if (k === "querySelectorAll") return () => [];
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

function loadApp() {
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
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document, AbortController,
    localStorage: memoryStorage(), sessionStorage: memoryStorage(),
    location: { protocol: "http:", hostname: "localhost", search: "", href: "http://x/index.html", origin: "http://x", pathname: "/" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }),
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
  return { run, json: code => JSON.parse(run(`JSON.stringify(${code})`)), el: id => sandbox.document.getElementById(id) };
}

// A war scenario with several cities to pick once the first mission is done.
function pickWarScenario(app) {
  const id = app.run(`(window.SCENARIOS.find(s => !isTournamentScenario(s) && (s.nodes || []).length > 8) || {}).id`);
  assert.ok(id, "a war scenario");
  app.run(`activeScenarioId = ${JSON.stringify(id)}`);
  return id;
}

function openChoice(app, id) {
  app.run(`campaignCfgMap[${JSON.stringify(id)}] = { ...getScenarioCfg(getScenario()), completed: 1 }; liveCampaignPhase = "needs_next_mission"`);
}

const mapHtml = app => { app.run("renderMap(getScenario())"); return String(app.el("strategicMap").innerHTML || ""); };
// The chunk of each city group, to see which group a tag sits in.
const cityChunks = html => html.split('<g class="map-node').slice(1);

test("no tag at the start or while a mission is played", () => {
  const app = loadApp();
  pickWarScenario(app);
  app.run(`liveCampaignPhase = "ready_to_play"`);
  assert.doesNotMatch(mapHtml(app), /city-choice-badge/);
  assert.equal(app.run("isCityChoiceOpen(getScenario())"), false);
});

test("while the next battlefield is picked: one tag per selectable city, inside its group; the picked one says 선택됨", () => {
  const app = loadApp();
  const id = pickWarScenario(app);
  openChoice(app, id);
  assert.equal(app.run("isCityChoiceOpen(getScenario())"), true);
  const html = mapHtml(app);
  const selectable = app.run("getSelectableNodeIds(getScenario()).size");
  assert.ok(selectable >= 2, `several cities to pick (${selectable})`);
  const chunks = cityChunks(html);
  const tagged = chunks.filter(c => c.includes("city-choice-badge"));
  assert.equal(tagged.length, selectable, "one tag per selectable city");
  for (const c of tagged) assert.ok(c.startsWith(' selectable"'), "the tag is part of a selectable city (pressing it picks the city)");
  assert.equal((html.match(/city-choice-badge is-selected/g) || []).length, 1);
  assert.equal((html.match(/>선택됨</g) || []).length, 1);
  assert.equal((html.match(/>선택 가능</g) || []).length, selectable - 1);
  const picked = app.run("selectedNodeId");
  const pickedChunk = chunks.find(c => c.includes(`data-id="${picked}"`));
  assert.match(pickedChunk, /is-selected/);
  // English
  app.run(`currentLang = "en"`);
  const en = mapHtml(app);
  assert.equal((en.match(/>Selectable</g) || []).length, selectable - 1);
  assert.equal((en.match(/>Selected</g) || []).length, 1);
});

test("no tag for an online guest, nor once the campaign is won", () => {
  const app = loadApp();
  const id = pickWarScenario(app);
  openChoice(app, id);
  app.run("serverLoginRequired = true; serverStateMode = 'online'");
  assert.equal(app.run("isCityChoiceOpen(getScenario())"), false);
  assert.doesNotMatch(mapHtml(app), /city-choice-badge/);
  app.run("serverLoginRequired = false");
  app.run("isConquestComplete = () => true");
  assert.equal(app.run("isCityChoiceOpen(getScenario())"), false);
});

test("tags of close cities do not cover each other, the cities or their names", () => {
  const app = loadApp();
  const nodes = [
    { id: "a", name: "알파" }, { id: "b", name: "브라보" }, { id: "c", name: "찰리" }, { id: "d", name: "델타 기지" }
  ];
  const pos = { a: { x: 300, y: 200 }, b: { x: 330, y: 205 }, c: { x: 300, y: 250 }, d: { x: 600, y: 300 } };
  const out = app.json(`layoutCityChoiceBadges(${JSON.stringify(nodes)}, ${JSON.stringify(pos)}, "a")`);
  const rect = b => ({ x1: b.cx - b.w / 2, x2: b.cx + b.w / 2, y1: b.cy - b.h / 2, y2: b.cy + b.h / 2 });
  const hit = (p, q) => p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2;
  const ids = Object.keys(out);
  assert.deepEqual(ids.sort(), ["a", "b", "c", "d"]);
  // A city far from the others keeps the tag over it; the picked city too.
  assert.ok(out.d.cy < pos.d.y && Math.abs(out.d.cx - pos.d.x) < 0.5, "over the city when there is room");
  assert.ok(out.a.cy < pos.a.y && Math.abs(out.a.cx - pos.a.x) < 0.5, "the picked city first");
  assert.ok(!hit(rect(out.a), rect(out.b)) && !hit(rect(out.a), rect(out.c)) && !hit(rect(out.b), rect(out.c)), "close tags apart");
  assert.ok(!hit(rect(out.d), rect(out.a)) && !hit(rect(out.d), rect(out.b)));
  // Not over another city's circle.
  const circle = (id, r) => ({ x1: pos[id].x - r, x2: pos[id].x + r, y1: pos[id].y - r, y2: pos[id].y + r });
  assert.ok(!hit(rect(out.a), circle("b", 12.5 + 5.5)), "a's tag clears b");
  assert.ok(!hit(rect(out.b), circle("a", 14.5 + 5.5)), "b's tag clears a");
  assert.equal(out.a.text, "선택됨");
  assert.equal(out.b.text, "선택 가능");
});

test("CSS: the tag has no movement, the city ring stops with reduced motion, colours from the variables", () => {
  const css = fs.readFileSync(path.join(CLIENT_DIR, "styles.css"), "utf8");
  const badgeRules = [...css.matchAll(/\.city-choice-badge[^{]*\{([^}]*)\}/g)].map(m => m[1]).join("\n");
  assert.ok(badgeRules.length > 0);
  assert.doesNotMatch(badgeRules, /animation|transition/);
  assert.match(badgeRules, /var\(--sc-green\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.flash-ring \{ animation: none; \}/);
  const src = fs.readFileSync(path.join(CLIENT_DIR, "js", "i18n.js"), "utf8");
  assert.match(src, /map_city_selectable: "선택 가능"/);
  assert.match(src, /map_city_selectable: "Selectable"/);
});
