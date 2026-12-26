// T194: one request at a time per user for the requests that make a mission or move the progress
// (handoff/T194-one-mission-request-at-a-time.md, the 약속 with T195).
//   - one of the same user's while another runs: 409 request_in_progress at once, nothing changed
//   - two missions asked at once: one is made, the other refused, and the file's victory code is the saved one
//   - after an error or an exception the next request runs
//   - other users and reads (state, download) never wait
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const DIR = path.join(LOCAL_WS, "..", "one-request");
const SC = "taros_iv";
const HOLD = 4000;

const H = user => ({ "X-User-Id": user });
const worldFile = user => path.join(LOCAL_WS, "campaign", "users", user, "scenarios", SC, "world_state.json");
const saved = user => JSON.parse(fs.readFileSync(worldFile(user), "utf8").replace(/^\uFEFF/, ""));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function codeIn(bytes, name) {
  const file = path.join(DIR, name);
  fs.writeFileSync(file, bytes);
  const r = spawnSync("dotnet", [SCXTOOL, "victory-code", file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop()).code;
}
async function fileCode(user, name) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: H(user) });
  const dl = await call(B, "GET", st.json.worldState.currentMission.downloadUrl, { headers: H(user), raw: true });
  assert.equal(dl.status, 200);
  return codeIn(dl.bytes, name);
}
async function begin(user) {
  await call(B, "POST", "/api/reset-campaign", { headers: H(user), body: { scenarioId: SC } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: H(user), body: { scenarioId: SC, race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const w = await call(B, "POST", `/api/complete-mission?scenarioId=${SC}&debugWin=true`, { headers: H(user), body: { scenarioId: SC, outcome: "victory", mode: "analyze" } });
  assert.equal(w.status, 200, w.text);
}
const generate = (user, qs = "") => call(B, "POST", `/api/generate-next-mission${qs}`, { headers: H(user), body: { scenarioId: SC, enableVoice: false } });
function refused(r, label) {
  assert.equal(r.status, 409, `${label}: ${r.text}`);
  assert.equal(r.json.code, "request_in_progress", label);
  assert.equal(r.json.ok, false, label);
  assert.match(r.json.error, /[가-힣]/, label);
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test.after(async () => {
  for (const u of ["t194a", "t194b", "t194c"]) await call(B, "POST", "/api/reset-campaign", { headers: H(u), body: { scenarioId: SC } });
});

test("while a user's mission is being made, their other progress requests get 409 at once; reads, downloads and other users go on", async () => {
  await begin("t194a");
  await begin("t194b");
  const before = fs.readFileSync(worldFile("t194a"), "utf8");
  let firstDone = false;
  const first = generate("t194a", `?debugHoldMs=${HOLD}`).then(r => { firstDone = true; return r; });
  await sleep(400);
  refused(await generate("t194a"), "generate");
  refused(await call(B, "POST", `/api/complete-mission?scenarioId=${SC}&debugWin=true`, { headers: H("t194a"), body: { scenarioId: SC, outcome: "victory" } }), "complete");
  refused(await call(B, "POST", "/api/switch-race", { headers: H("t194a"), body: { scenarioId: SC, race: "Zerg" } }), "switch-race");
  refused(await call(B, "POST", "/api/start-campaign", { headers: H("t194a"), body: { scenarioId: SC, race: "Zerg" } }), "start");
  refused(await call(B, "POST", "/api/reset-campaign", { headers: H("t194a"), body: { scenarioId: SC } }), "reset");
  refused(await call(B, "POST", "/api/scenario-settings", { headers: H("t194a"), body: { scenarioId: SC, missionLimit: 5 } }), "settings");
  for (const p of ["start", "report", "build"])
    refused(await call(B, "POST", `/api/tournament/${p}`, { headers: H("t194a"), body: { scenarioId: "starleague_2001", race: "Terran", outcome: "victory" } }), `tournament ${p}`);
  assert.ok(!firstDone, "a refusal waited for the request before it");
  assert.equal(fs.readFileSync(worldFile("t194a"), "utf8"), before, "a refused request changed the progress");
  // reads and downloads do not wait
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: H("t194a") });
  assert.equal(st.status, 200, st.text);
  const dl = await call(B, "GET", st.json.worldState.currentMission.downloadUrl, { headers: H("t194a"), raw: true });
  assert.equal(dl.status, 200);
  assert.equal((await call(B, "GET", "/api/state", { headers: H("t194a") })).status, 200);
  assert.ok(!firstDone, "a read waited");
  // another user is not held back
  const other = await call(B, "POST", "/api/scenario-settings", { headers: H("t194b"), body: { scenarioId: SC, enableVoice: false } });
  assert.equal(other.status, 200, other.text);
  assert.ok(!firstDone, "another user waited");
  assert.equal((await generate("t194b")).status, 200);
  // the first one ends well, and then the user's next request runs
  const r = await first;
  assert.equal(r.status, 200, r.text);
  assert.equal(await fileCode("t194a", "a1.scx"), saved("t194a").currentMission.victoryCode);
  assert.equal(await fileCode("t194b", "b1.scx"), saved("t194b").currentMission.victoryCode);
  const w = await call(B, "POST", `/api/complete-mission?scenarioId=${SC}&debugWin=true`, { headers: H("t194a"), body: { scenarioId: SC, outcome: "victory", mode: "analyze" } });
  assert.equal(w.status, 200, w.text);
});

test("two missions asked at once: one is made, the other refused, and the file's code is the saved one", async () => {
  await begin("t194c");
  const answers = await Promise.all([generate("t194c"), generate("t194c"), generate("t194c")]);
  const statuses = answers.map(a => a.status).sort();
  assert.deepEqual(statuses, [200, 409, 409], answers.map(a => a.text.slice(0, 200)).join("\n"));
  for (const a of answers.filter(a => a.status === 409)) refused(a, "at once");
  const code = await fileCode("t194c", "c1.scx");
  assert.ok(code >= 1000, "no code");
  assert.equal(code, saved("t194c").currentMission.victoryCode);
});

test("after an error or an exception the user's next request runs", async () => {
  await begin("t194a");
  // an exception inside the request: 500, and the turn is given back
  const failed = await generate("t194a", "?debugFail=true");
  assert.equal(failed.status, 500, failed.text);
  // an error answer (no such scenario)
  const missing = await call(B, "POST", "/api/generate-next-mission", { headers: H("t194a"), body: { scenarioId: "no_such_scenario" } });
  assert.equal(missing.status, 404, missing.text);
  const ok = await generate("t194a");
  assert.equal(ok.status, 200, ok.text);
  assert.equal(await fileCode("t194a", "a2.scx"), saved("t194a").currentMission.victoryCode);
});
