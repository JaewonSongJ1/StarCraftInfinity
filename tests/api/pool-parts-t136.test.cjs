// T136: the pool check in parts (SCI_POOL_PART=k/n, tests/api/pool-parts.cjs) checks exactly what one run does:
// the same missions, byte for byte, the same problem lines, and the parts' counts add up to the whole run's.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { checkPoolInParts, poolParallel } = require("./pool-parts.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "pool-parts-t136") : "";

// A small pool: five of the base maps with their terrain layers and catalog entries.
function smallPool() {
  const pool = path.join(DIR, "pool");
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(pool, { recursive: true });
  const catalog = JSON.parse(fs.readFileSync(path.join(REPO_MAPS, "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  const maps = catalog.maps.filter((m, i) => i % 7 === 0).slice(0, 5);
  for (const m of maps) {
    fs.copyFileSync(path.join(REPO_MAPS, m.file), path.join(pool, m.file));
    const layers = m.file.replace(/\.scx$/i, ".layers");
    if (fs.existsSync(path.join(REPO_MAPS, layers))) fs.copyFileSync(path.join(REPO_MAPS, layers), path.join(pool, layers));
  }
  fs.writeFileSync(path.join(pool, "catalog.json"), JSON.stringify({ ...catalog, maps }, null, 2));
  return { pool, count: maps.length };
}

const problemLines = out => out.split(/\r?\n/).filter(l => /\.scx \/ /.test(l)).sort();
const missions = dir => fs.readdirSync(dir).filter(f => /^CHECK_.*\.scx$/.test(f)).sort();

test("the pool check in parts builds the same missions as one run, and its counts add up (T136)", { skip: !enabled }, async () => {
  const { pool, count } = smallPool();
  const wholeKeep = path.join(DIR, "whole"), partsKeep = path.join(DIR, "parts");
  const whole = spawnSync("dotnet", [SCXTOOL, "check-pool-missions", pool, wholeKeep], { encoding: "utf8" });
  const [parts] = await checkPoolInParts(SCXTOOL, [{ pool, keep: partsKeep }], { parts: 3 });

  // the whole run's verdict and the parts' verdict agree
  assert.equal(parts.ok, whole.status === 0, parts.problems.join("; ") + "\n" + whole.stdout.slice(-1500));
  assert.deepEqual(problemLines(parts.out), problemLines(whole.stdout));
  // every mission of the whole run, built by one part, byte for byte
  const names = missions(wholeKeep);
  assert.equal(names.length, count * parts.sums.types);
  assert.equal(parts.sums.built, names.length);
  assert.equal(parts.sums.total, names.length);
  assert.deepEqual(missions(partsKeep), names);
  for (const f of names)
    assert.ok(fs.readFileSync(path.join(wholeKeep, f)).equals(fs.readFileSync(path.join(partsKeep, f))), `${f} differs between the whole run and its part`);
});

test("at most a quarter of the CPUs run parts at once, 2 to 8 (T136)", () => {
  const n = poolParallel();
  assert.ok(n >= 2 && n <= 8, String(n));
  assert.ok(n <= Math.max(2, require("node:os").availableParallelism() / 4), String(n));
});
