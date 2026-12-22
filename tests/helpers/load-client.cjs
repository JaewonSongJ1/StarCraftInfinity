// Loads the browser data/engine scripts into a sandbox so unit tests can use them without a browser.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const CLIENT = path.resolve(__dirname, "..", "..", "client");
const SCRIPTS = ["data/maps.js", "data/han_china_map.js", "data/scenarios.js", "territory-engine.js"];

function loadClient() {
  const sandbox = { console };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of SCRIPTS) {
    const file = path.join(CLIENT, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  return sandbox;
}

// A fresh deep copy of one scenario, so a test can mutate owners freely.
function freshScenario(sandbox, id) {
  const sc = sandbox.SCENARIOS.find(s => s.id === id);
  if (!sc) throw new Error(`unknown scenario ${id}`);
  return JSON.parse(JSON.stringify(sc));
}

// Small deterministic RNG (mulberry32) so simulated campaigns are reproducible.
function seededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { loadClient, freshScenario, seededRng };
