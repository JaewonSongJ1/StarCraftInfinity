// T181: how many times, and how, the web server waits on Supabase while it makes a mission or lists the scenarios.
// Runs its own online server against the fake Supabase with a map pool in Storage and the server's AI on (the fake
// writes the briefing). Each API request writes one "[시간]" line (Server/RequestTiming.cs); the tests read those
// lines and fail when a request waits on the database more often than it should, so the round trips do not creep back.
//
// To measure like the web (Seoul to the database in Ireland, about 280 ms a round trip), run only this file with
//   SCI_SPEED_LATENCY_MS=280 SCI_SPEED_AI_MS=3500 SCI_SPEED_REPORT=1
// and it prints a table of the requests (total time, time waiting on Supabase, calls by kind).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call, login } = require("../helpers/api.cjs");
const { startFakeSupabase } = require("./supabase-fake.cjs");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);
const FIXTURES = path.resolve(__dirname, "..", "fixtures", "maps");
const SCENARIO = "taros_iv";
const TOURNAMENT = "starleague_2001";
const LATENCY = Number(process.env.SCI_SPEED_LATENCY_MS || 20);
const AI_MS = Number(process.env.SCI_SPEED_AI_MS || 0);
const REPORT = process.env.SCI_SPEED_REPORT === "1";
// The server runs as on Cloud Run, with one CPU (DOTNET_PROCESSOR_COUNT=1): .NET then starts with one thread-pool
// thread, and calls meant to go out together queue behind each other unless the server raises that (T181 review).
// SCI_SPEED_CPUS sets another count. A held answer waits at most a round trip or so for the others (GATHER_MS): calls
// that need a new thread first (half a second each in .NET) do not arrive in time, and the check fails.
const CPUS = process.env.SCI_SPEED_CPUS || "1";
const GATHER_MS = Math.max(150, LATENCY);

let fake, proc, B, LOG;
const rows = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// The pool in the fake Storage: every fixture map, as upload-map-pool puts it (catalog last, no layers files)
function putPool() {
  const objects = new Map();
  const catalog = JSON.parse(fs.readFileSync(path.join(FIXTURES, "catalog.json"), "utf8").replace(/^\uFEFF/, ""));
  for (const m of catalog.maps) objects.set(`official/${m.file.replace(/[^A-Za-z0-9!\-.*'() &$@=;:+,_]/g, "_")}`, fs.readFileSync(path.join(FIXTURES, m.file)));
  objects.set("official/catalog.json", Buffer.from(JSON.stringify(catalog)));
  fake.buckets.set("base-maps", { public: false, objects });
}

test.before(async () => {
  if (!enabled) return;
  fake = await startFakeSupabase({ latencyMs: LATENCY, aiLatencyMs: AI_MS });
  fake.state.aiMissions = true;
  putPool();
  const WS = path.join(ONLINE_WS, "..", "ws-speed");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(ONLINE_WS, dir), path.join(WS, dir), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.copyFileSync(path.join(ONLINE_WS, "campaign", "settings.json"), path.join(WS, "campaign", "settings.json"));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, {
    SCX_ONLINE_MODE: "true", SUPABASE_URL: fake.url, SUPABASE_SECRET_KEY: fake.key, DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_PROCESSOR_COUNT: CPUS,
    SERVER_AI_PROVIDER: "ollama", SERVER_AI_BASE_URL: fake.url + "/ai", SCI_GEMINI_BASE_URL: fake.url + "/gemini"
  });
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-speed.log");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env, stdio: ["ignore", fs.openSync(LOG, "w"), fs.openSync(LOG, "a")], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("speed test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) await fake.close();
  if (REPORT && rows.length) {
    const out = ["", `| 요청 | 총 | Supabase 기다림 | 호출 (왕복 ${LATENCY}ms, AI ${AI_MS}ms) |`, "|---|---|---|---|"];
    for (const r of rows) out.push(`| ${r.label} | ${r.total}ms | ${r.wait}ms | ${r.kinds} |`);
    process.stdout.write(out.join("\n") + "\n");
  }
});

// The timing line of the last request with this method and path: { total, wait, maxOpen, kinds: { DB: n, … } }
async function timingOf(method, urlPath) {
  const prefix = `[시간] ${method} ${urlPath.split("?")[0]} `;
  for (let i = 0; i < 40; i++) {
    const lines = fs.readFileSync(LOG, "utf8").split(/\r?\n/).filter(l => l.startsWith(prefix));
    if (lines.length) {
      const l = lines[lines.length - 1];
      const kinds = {}, ms = {};
      for (const m of l.matchAll(/\| (인증|DB|함수|Storage|AI|기타) (\d+)번 (\d+)ms/g)) { kinds[m[1]] = Number(m[2]); ms[m[1]] = Number(m[3]); }
      const wait = /기다림 (\d+)ms/.exec(l);
      const max = /동시 최대 (\d+)/.exec(l);
      return { line: l, total: Number(/총 (\d+)ms/.exec(l)[1]), wait: wait ? Number(wait[1]) : 0, maxOpen: max ? Number(max[1]) : 0, kinds, ms };
    }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error("no timing line for " + prefix);
}

// Calls the API and returns its answer with the timing line; the line is reset first so an older one is not read.
// gather { n, match }: the fake holds its answers to the matching calls until n of them wait at once (see
// supabase-fake.cjs), so a check of calls sent together does not depend on how busy the computer is
async function timed(label, h, method, urlPath, body, { gather = null } = {}) {
  fs.appendFileSync(LOG, "");
  const before = fs.readFileSync(LOG, "utf8").length;
  const callsBefore = fake.state.calls.length;
  fake.state.maxInFlight = 0;
  fake.state.gather = gather;
  const r = await call(B, method, urlPath, { headers: h, body });
  assert.equal(r.status, 200, `${label}: ${r.text}`);
  let t;
  for (let i = 0; i < 40; i++) {
    t = await timingOf(method, urlPath);
    if (fs.readFileSync(LOG, "utf8").lastIndexOf(t.line) >= before) break;
    await new Promise(res => setTimeout(res, 50));
  }
  const kinds = Object.entries(t.kinds).map(([k, n]) => `${k} ${n}번`).join(", ") || "없음";
  t.fakeMaxInFlight = fake.state.maxInFlight;
  fake.state.gather = null;
  rows.push({ label, total: t.total, wait: t.wait, kinds });
  // SCI_SPEED_TRACE=1: every call the fake saw for this request, in order
  if (process.env.SCI_SPEED_TRACE === "1") process.stdout.write(`\n# ${label}\n${fake.state.calls.slice(callsBefore).join("\n")}\n`);
  return { r, t };
}

// SCI_SPEED_NOASSERT=1 only measures (the table before a fix)
const check = (ok, msg) => { if (process.env.SCI_SPEED_NOASSERT !== "1") assert.ok(ok, msg); };
const db = t => (t.kinds.DB || 0) + (t.kinds["함수"] || 0);   // database round trips (tables and functions)

test("lists and mission requests wait on the database a bounded number of times", { skip: !enabled }, async () => {
  const u = await login(B);
  const h = u.headers;
  const n = (t, k) => t.kinds[k] || 0;

  let { t } = await timed("상태 (/api/state)", h, "GET", "/api/state");
  check(db(t) <= 1, t.line);

  ({ t } = await timed("시나리오 목록 (진행 없음)", h, "GET", "/api/scenarios?full=true"));
  check(db(t) === 1, "the list reads every scenario's progress in one read (was 5): " + t.line);

  ({ t } = await timed("캠페인 시작 (맵 처음 받음)", h, "POST", "/api/start-campaign", { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 },
    { gather: { n: 3, match: /^POST \/rest\/v1\/campaign_/, maxMs: GATHER_MS } }));   // the new campaign's three rows, saved together
  check(n(t, "AI") === 2, "the fake AI was asked for the world situation and the mission: " + t.line);
  // T181 (before: DB 4, functions 10, Storage 7): the day's count read once, a call's budget read and +1 at once,
  // no read after the mission is kept; the three new rows saved at once; map and layers file at once
  check(n(t, "DB") <= 4 && n(t, "함수") <= 6, "database calls: " + t.line);
  check(n(t, "Storage") <= 8, "Storage calls (catalog, map, layers, list, upload; the bucket made on the first upload): " + t.line);
  check(t.maxOpen >= 3, "independent calls go out at once: " + t.line);

  ({ t } = await timed("시나리오 목록 (진행 1개)", h, "GET", "/api/scenarios?full=true"));
  check(db(t) === 1, t.line);

  ({ t } = await timed("시나리오 화면 (/api/scenario-state)", h, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, undefined, { gather: { n: 3, match: /^GET \/rest\/v1\/campaign_/, maxMs: GATHER_MS } }));
  check(db(t) <= 3, t.line);
  check(t.maxOpen === db(t), "the campaign's three rows are read at once: " + t.line);
  check(t.fakeMaxInFlight >= 3, `the three reads reach the database together, each on its own connection (${t.fakeMaxInFlight} at once)`);

  ({ t } = await timed("다음 미션 (새 맵 받음)", h, "POST", "/api/generate-next-mission", { scenarioId: SCENARIO },
    { gather: { n: 3, match: /^GET \/rest\/v1\/campaign_/, maxMs: GATHER_MS } }));   // the campaign's three rows, read together
  check(n(t, "AI") === 1, t.line);
  // before: DB 4 one after another, functions 8, Storage 5
  check(n(t, "DB") <= 4 && n(t, "함수") <= 4, "database calls: " + t.line);
  check(n(t, "Storage") <= 5, t.line);
  check(t.maxOpen >= 3, "the campaign's rows are read at once: " + t.line);

  ({ t } = await timed("처음부터 다시 (reset-campaign)", h, "POST", "/api/reset-campaign", { scenarioId: SCENARIO }, { gather: { n: 4, match: /^(DELETE \/rest\/v1\/campaign_|POST \/storage\/v1\/object\/list\/)/, maxMs: GATHER_MS } }));
  check(t.maxOpen >= 4, "the three rows and the mission files are removed at once: " + t.line);
  check(t.fakeMaxInFlight >= 4, `removed together at the database (${t.fakeMaxInFlight} at once)`);

  ({ t } = await timed("대회 시작", h, "POST", "/api/tournament/start", { scenarioId: TOURNAMENT, race: "Terran" }));
  check(n(t, "DB") <= 1 && n(t, "Storage") <= 2, t.line);
});
