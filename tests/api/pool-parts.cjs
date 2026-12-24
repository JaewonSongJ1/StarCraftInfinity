// T136: "ScxTool check-pool-missions" in parts side by side. Each part (SCI_POOL_PART=k/n) builds the maps whose
// place in the pool list is k modulo n, and every mission keeps its number, tier, enemy race and seed of one full
// run, so the parts together check exactly what one run checks. The parts are added up here: one problem in any
// part fails, the notes of all parts must stay within the whole run's limit, and the missions built must add up
// to the whole run's count. Parts write only their own missions (names carry the mission number) and each takes
// its own temporary folder, so they do not meet.
"use strict";

const os = require("node:os");
const { spawn } = require("node:child_process");

/** How many parts run at once: a quarter of the CPUs, 2 to 8, so other test files and other work folders keep room. */
function poolParallel() {
  const cpus = typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length;
  return Math.max(2, Math.min(8, Math.floor(cpus / 4)));
}

function runOne(scxtool, args, env) {
  return new Promise(resolve => {
    const proc = spawn("dotnet", [scxtool, ...args], { env, windowsHide: true });
    const chunks = [];
    proc.stdout.on("data", d => chunks.push(d));
    proc.stderr.on("data", d => chunks.push(d));
    proc.on("close", status => resolve({ status, buf: Buffer.concat(chunks) }));
  });
}

/** Runs jobs (functions giving a promise) with at most `limit` at once; results in the jobs' order. */
async function limited(jobs, limit) {
  const results = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) { const i = next++; results[i] = await jobs[i](); }
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

/** Adds up the parts of one pool check. */
function addUp(parts, n) {
  const sums = { built: 0, compSkipped: 0, failed: 0, notes: 0, total: null, noteMax: null, types: null };
  const problems = [];
  for (const [k, p] of parts.entries()) {
    const text = p.buf.toString("utf8");
    const m = text.match(/\[pool-part\] (\d+)\/(\d+) built=(\d+) compSkipped=(\d+) types=(\d+) failed=(\d+) notes=(\d+) total=(\d+) noteMax=([\d.]+)/);
    if (!m || Number(m[1]) !== k || Number(m[2]) !== n) { problems.push(`part ${k}/${n} gave no summary (exit ${p.status}):\n${text.slice(-2000)}`); continue; }
    const [built, compSkipped, types, failed, notes, total] = m.slice(3, 9).map(Number);
    const noteMax = Number(m[9]);
    sums.built += built; sums.compSkipped += compSkipped; sums.failed += failed; sums.notes += notes;
    for (const [key, v] of [["total", total], ["noteMax", noteMax], ["types", types]]) {
      if (sums[key] === null) sums[key] = v;
      else if (sums[key] !== v) problems.push(`part ${k}/${n}: ${key} ${v}, other parts ${sums[key]}`);
    }
    if (p.status !== 0 && failed === 0 && notes <= noteMax) problems.push(`part ${k}/${n} exit ${p.status} without a problem:\n${text.slice(-2000)}`);
  }
  // every mission of the whole run is built by one part, or left out as a map of fewer than three starts
  if (sums.total !== null && sums.built + sums.compSkipped * sums.types !== sums.total)
    problems.push(`parts built ${sums.built} + left out ${sums.compSkipped * sums.types} missions, the whole run has ${sums.total}`);
  if (sums.failed > 0) problems.push(`${sums.failed} missions with problems`);
  if (sums.noteMax !== null && sums.notes > sums.noteMax) problems.push(`${sums.notes} "no room" notes, above the limit ${sums.noteMax}`);
  if (!sums.total) problems.push("no mission built");
  return { ok: problems.length === 0, problems, sums };
}

/**
 * Pool checks in parts. `runs` is a list of { pool, keep?, env? }; all their parts share one limit of processes
 * at once. Gives, a run each, { ok, problems, sums, out } where out is every part's output in part order.
 */
async function checkPoolInParts(scxtool, runs, opts = {}) {
  const n = opts.parts || poolParallel();
  const jobs = [];
  for (const run of runs)
    for (let k = 0; k < n; k++) {
      const args = ["check-pool-missions", run.pool, ...(run.keep ? [run.keep] : [])];
      jobs.push(() => runOne(scxtool, args, { ...process.env, ...(run.env || {}), SCI_POOL_PART: `${k}/${n}` }));
    }
  const results = await limited(jobs, opts.limit || poolParallel());
  return runs.map((run, r) => {
    const parts = results.slice(r * n, r * n + n);
    return { ...addUp(parts, n), out: parts.map(p => p.buf.toString(opts.encoding || "utf8")).join("\n") };
  });
}

module.exports = { checkPoolInParts, poolParallel };
