#!/usr/bin/env node
// Builds client/data/scenarios.js from scenarios/<id>/scenario.json (T088).
// scenario.json is the only place scenario data is written; the client file is generated.
//
//   node scripts/build-client-scenarios.cjs          write client/data/scenarios.js
//   node scripts/build-client-scenarios.cjs --check  exit 1 if the file is not what this script would write
//
// The list holds every scenario.json as it is, the same objects the server sends with
// /api/scenarios?full=true, so opening index.html as a file shows the same data as the web.
// Order follows the server (ScenarioRepository.OrderScenarios): those in development last, then "order",
// then the default scenario, then playable / draft, then id.
// A tournament (scenario.json "type": "tournament", T170) is left out: the server lists it with its own small entry,
// and the screen before the server answers has nothing to play it with.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SCENARIOS_DIR = path.join(ROOT, "scenarios");
const OUT = path.join(ROOT, "client", "data", "scenarios.js");
const DEFAULT_SCENARIO_ID = "taros_iv";

const HEADER = [
  "// 자동 생성 — 직접 고치지 말고 scenarios/<id>/scenario.json을 고친 뒤 `node scripts/build-client-scenarios.cjs`를 실행하세요.",
  "// AUTO-GENERATED from scenarios/*/scenario.json by scripts/build-client-scenarios.cjs. Do not edit by hand.",
  ""
].join("\n");

function loadScenarios() {
  const list = [];
  for (const dir of fs.readdirSync(SCENARIOS_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const file = path.join(SCENARIOS_DIR, dir.name, "scenario.json");
    if (!fs.existsSync(file)) continue;
    let sc;
    try {
      sc = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    } catch (e) {
      throw new Error(`${path.relative(ROOT, file)}: ${e.message}`);
    }
    if (!sc || typeof sc.id !== "string" || !sc.id) throw new Error(`${path.relative(ROOT, file)}: no "id"`);
    const type = typeof sc.type === "string" ? sc.type.trim().toLowerCase() : "";
    if (type && type !== "war") continue;
    list.push(sc);
  }
  const statusRank = s => {
    const st = String(s.status || "").toLowerCase();
    return st === "in_development" ? 2 : st === "draft" ? 1 : 0;
  };
  const orderOf = s => (Number.isInteger(s.order) ? s.order : Number.MAX_SAFE_INTEGER);
  const byId = (a, b) => {
    const x = a.id.toLowerCase(), y = b.id.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  };
  return list.sort((a, b) =>
    (statusRank(a) === 2 ? 1 : 0) - (statusRank(b) === 2 ? 1 : 0) ||
    orderOf(a) - orderOf(b) ||
    (a.id.toLowerCase() === DEFAULT_SCENARIO_ID ? 0 : 1) - (b.id.toLowerCase() === DEFAULT_SCENARIO_ID ? 0 : 1) ||
    statusRank(a) - statusRank(b) ||
    byId(a, b));
}

function build() {
  return HEADER + "\nwindow.SCENARIOS = " + JSON.stringify(loadScenarios(), null, 2) + ";\n";
}

function main() {
  const text = build();
  if (process.argv.includes("--check")) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== text) {
      process.stderr.write("client/data/scenarios.js is out of date: run `node scripts/build-client-scenarios.cjs`\n");
      process.exit(1);
    }
    process.stdout.write("client/data/scenarios.js is up to date\n");
    return;
  }
  fs.writeFileSync(OUT, text);
  process.stdout.write(`wrote ${path.relative(ROOT, OUT)}\n`);
}

if (require.main === module) main();
module.exports = { build, loadScenarios };
