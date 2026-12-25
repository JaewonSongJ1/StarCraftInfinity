// T102: the AI quality tier picks every call's model and thinking level. T163: three tiers, none (AI 없음), low (낮음,
// default: every call on the light model) and high (높음: the mission on the heavy model).
//   - a saved quality "none" calls no AI at all: new campaign, region preview; /api/state says the tier
//   - the region preview goes to flash-lite without thinking, in high as in the old low (the page sends X-AI-Quality)
//   - the page's X-AI-Quality wins over the saved tier
// (high's turn plan / mission split and the old-settings default: ai-helium-t062; the server's own AI and BYOK: ai-paths-t070)
// A fake Gemini (SCI_GEMINI_BASE_URL, an operator-only variable) answers instead of Google: no key, no credits.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const USER = { "X-User-Id": "quality" };
const KEY = "fake-key-T102-never-logged";

let WS, B, proc, fake, LOG;
let refuseThinking = false;
const requests = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}
function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

test.before(async () => {
  if (!enabled) return;
  fake = http.createServer((req, res) => {
    let body = "";
    req.on("data", d => body += d);
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      requests.push({ path: u.pathname, key: req.headers["x-goog-api-key"], body: JSON.parse(body || "{}") });
      const preview = JSON.stringify({ overview: "적의 거점을 쳐야 합니다.", archetypeLabel: "거점" });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: preview }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }));
    });
  });
  const fakePort = await freePort();
  await new Promise(r => fake.listen(fakePort, "127.0.0.1", r));
  WS = path.join(LOCAL_WS, "..", "ws-quality");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "gemini", aiApiKey: KEY, aiModel: "", aiQuality: "none" }, null, 2));
  const env = { ...process.env, SCI_GEMINI_BASE_URL: `http://127.0.0.1:${fakePort}` };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-quality.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("quality test server did not start");
});

test.after(() => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) fake.close();
});

const previewBody = n => ({ scenarioId: "taros_iv", nodeId: "n" + n, nodeName: "시험 도시 " + n, ownerFactionName: "적", playerFactionName: "우리", playerRace: "Terran", playerNodeCount: 1, totalNodeCount: 10 });

test("a saved quality none calls no AI: new campaign and region preview; /api/state says none", { skip: !enabled }, async () => {
  requests.length = 0;
  const st = await call(B, "GET", "/api/state", { headers: USER });
  assert.equal(st.json.ai.aiQuality, "none");
  assert.equal(st.json.settings.aiQuality, "none");
  const gs = await call(B, "GET", "/api/settings", { headers: USER });
  assert.equal(gs.json.settings.aiQuality, "none");
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.aiUsed, false);
  const p = await call(B, "POST", "/api/preview-mission", { headers: USER, body: previewBody(1) });
  assert.equal(p.status, 200, p.text);
  assert.equal(p.json.usedAi, false);
  assert.equal(requests.length, 0, JSON.stringify(requests.map(q => q.path)));
});

test("the page's X-AI-Quality wins over the saved tier; the preview goes to flash-lite without thinking in high and low", { skip: !enabled }, async () => {
  for (const [n, tier] of [[2, "high"], [3, "low"]]) {
    requests.length = 0;
    const p = await call(B, "POST", "/api/preview-mission", { headers: { ...USER, "X-AI-Quality": tier }, body: previewBody(n) });
    assert.equal(p.status, 200, p.text);
    assert.equal(p.json.usedAi, true, tier + ": " + p.text);
    assert.equal(p.json.model, "gemini-3.5-flash-lite");
    assert.equal(requests.length, 1, tier);
    assert.match(requests[0].path, /\/models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(requests[0].body.generationConfig.thinkingConfig, undefined, tier);
    assert.equal(requests[0].key, KEY);
  }
});

// T104: the [성능] and [DEBUG] lines name the tier and each call apart ("내장" when the built-in logic answered).
test("the log lines show the tier and each call apart (T104)", { skip: !enabled }, async () => {
  const LOGF = path.join(WS, "..", "ws-quality.log");
  const before = fs.readFileSync(LOGF, "utf8").length;
  // quality none: nothing is called
  const off = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(off.status, 200, off.text);
  await new Promise(r => setTimeout(r, 300));
  let log = fs.readFileSync(LOGF, "utf8").slice(before);
  assert.match(log, /\[성능\] 캠페인 시작 .*\| AI 품질=없음 \| 전황 분석=내장 \| 미션 브리핑=내장/);
  assert.match(log, /\[DEBUG [^\]]*\] 미션 시작: .*\| AI 품질=없음 \| 전황 분석=내장 \| 미션 브리핑=내장 \| 맵=/);
  assert.doesNotMatch(log, /AI=사용|AI=미사용|전황 분석 AI=/);
  assert.ok(!log.includes(KEY));
  // quality high from the page: both calls go out; the fake's answers do not read, so both fall back to the built-in logic
  const mid = fs.readFileSync(LOGF, "utf8").length;
  const on = await call(B, "POST", "/api/start-campaign", { headers: { ...USER, "X-AI-Quality": "high" }, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(on.status, 200, on.text);
  await new Promise(r => setTimeout(r, 300));
  log = fs.readFileSync(LOGF, "utf8").slice(mid);
  assert.match(log, /\[AI 호출\] turn plan gemini\/gemini-3\.5-flash-lite 생각=none/);
  assert.match(log, /\[AI 호출\] mission gemini\/gemini-4-helium 생각=low/);
  assert.match(log, /\[성능\] 캠페인 시작 .*\| AI 품질=높음 \| 전황 분석=내장 \| 미션 브리핑=내장/);
  // quality low (T163): the mission on the light model too
  const mid2 = fs.readFileSync(LOGF, "utf8").length;
  const lo = await call(B, "POST", "/api/start-campaign", { headers: { ...USER, "X-AI-Quality": "low" }, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(lo.status, 200, lo.text);
  await new Promise(r => setTimeout(r, 300));
  log = fs.readFileSync(LOGF, "utf8").slice(mid2);
  assert.match(log, /\[AI 호출\] mission gemini\/gemini-3\.5-flash-lite 생각=none/);
  assert.doesNotMatch(log, /helium/);
  assert.match(log, /\[성능\] 캠페인 시작 .*\| AI 품질=낮음 \| 전황 분석=내장 \| 미션 브리핑=내장/);
});

// T133: the page draws its map picture from the written layout; a start that draws a new layout does not send it to
// the AI. A race switch keeps the layout, so its picture still goes.
test("start-campaign with a drawn layout does not send the page's map picture to the AI; a race switch still does (T133)", { skip: !enabled }, async () => {
  const picture = "data:image/png;base64,iVBORw0KGgo" + "A".repeat(200);
  const hasImage = q => JSON.stringify(q.body).includes("inlineData");
  requests.length = 0;
  const r = await call(B, "POST", "/api/start-campaign", { headers: { ...USER, "X-AI-Quality": "high" }, body: { scenarioId: "valkarion_sector", race: "Zerg", missionLimit: 10, enableVoice: false, mapImageBase64: picture } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.worldState.startLayout, "varied");
  assert.ok(requests.length > 0, "no AI call");
  assert.ok(!requests.some(hasImage), "the fixed-layout picture went to the AI");
  requests.length = 0;
  const s = await call(B, "POST", "/api/switch-race", { headers: { ...USER, "X-AI-Quality": "high" }, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false, mapImageBase64: picture } });
  assert.equal(s.status, 200, s.text);
  assert.ok(requests.some(hasImage), "the race switch's picture did not go to the AI");
});
