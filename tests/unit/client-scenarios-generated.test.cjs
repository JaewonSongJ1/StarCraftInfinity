// T088: client/data/scenarios.js is generated from scenarios/*/scenario.json.
// Fails when someone edits one without the other: fix scenario.json, then run
// `node scripts/build-client-scenarios.cjs`.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..", "..");
const { build } = require(path.join(ROOT, "scripts", "build-client-scenarios.cjs"));
const OUT = path.join(ROOT, "client", "data", "scenarios.js");

test("client/data/scenarios.js is what build-client-scenarios.cjs writes", () => {
  const current = fs.readFileSync(OUT, "utf8").replace(/\r\n/g, "\n");
  assert.ok(current === build(), "client/data/scenarios.js is out of date: run `node scripts/build-client-scenarios.cjs`");
});

test("every war scenario.json reaches the client unchanged, in the server's order", () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(OUT, "utf8"), ctx);
  const client = JSON.parse(JSON.stringify(ctx.window.SCENARIOS));
  const dirs = fs.readdirSync(path.join(ROOT, "scenarios"))
    .filter(d => fs.existsSync(path.join(ROOT, "scenarios", d, "scenario.json")))
    // T170: a tournament (type "tournament") comes from the server only
    .filter(d => !JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", d, "scenario.json"), "utf8")).type);
  assert.deepStrictEqual(client.map(s => s.id).sort(), dirs.slice().sort());
  for (const sc of client) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", sc.id, "scenario.json"), "utf8"));
    assert.deepStrictEqual(sc, json, sc.id);
  }
  const orders = client.map(s => (Number.isInteger(s.order) ? s.order : Infinity));
  assert.deepStrictEqual(orders, orders.slice().sort((a, b) => a - b));
});
