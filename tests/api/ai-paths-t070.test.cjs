// T070: the AI paths the T062 review checked only by hand, and the Gemini key's way to Google.
//   - the key goes in the x-goog-api-key header, never in the URL (generateContent and the model list)
//   - (T163) the server's own AI (SERVER_AI_PROVIDER/KEY) is always low: every call on flash-lite without thinking, also
//     when the page sends X-AI-Quality high; X-AI-Quality "none" calls nothing
//   - a player's own key (BYOK headers) with high: the mission on helium; with low the server's AI answers instead
//   - a scenario in development: a saved campaign goes on; start-campaign and switch-race without a save are refused
// A fake Gemini (SCI_GEMINI_BASE_URL, an operator-only variable) answers instead of Google: no key, no credits.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const SERVER_KEY = "fake-server-key-T070";
const BYOK_KEY = "fake-byok-key-T070";
const SAVER = { "X-User-Id": "paths-saver" };

let WS, B, proc, fake, fakePort, LOG;
const requests = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

async function startServer() {
  const env = { ...process.env, SCI_GEMINI_BASE_URL: `http://127.0.0.1:${fakePort}` };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, { SERVER_AI_PROVIDER: "gemini", SERVER_AI_KEY: SERVER_KEY, SERVER_AI_MODEL: "gemini-4-helium" });
  const port = await freePort();
  const log = fs.openSync(LOG, "a");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T070 test server did not start");
}
async function stopServer() {
  if (!proc || proc.exitCode !== null) return;
  const done = new Promise(r => proc.once("exit", r));
  proc.kill();
  await done;
}

test.before(async () => {
  if (!enabled) return;
  fake = http.createServer((req, res) => {
    let body = "";
    req.on("data", d => body += d);
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, path: new URL(req.url, "http://x").pathname, key: req.headers["x-goog-api-key"], body: JSON.parse(body || "{}") });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.method === "GET") {
        res.end(JSON.stringify({ models: [{ name: "models/gemini-4-helium", supportedGenerationMethods: ["generateContent"] }] }));
        return;
      }
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "{\"status\":\"ok\"}" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3 }
      }));
    });
  });
  fakePort = await freePort();
  await new Promise(r => fake.listen(fakePort, "127.0.0.1", r));

  WS = path.join(LOCAL_WS, "..", "ws-t070");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "none" }, null, 2));
  LOG = path.join(WS, "..", "ws-t070.log");
  fs.writeFileSync(LOG, "");
  await startServer();
});

test.after(async () => {
  await stopServer();
  if (fake) fake.close();
});

function assertKeyOnlyInHeader(key) {
  assert.ok(requests.length > 0, "no call reached Gemini");
  for (const q of requests) {
    assert.equal(q.key, key, q.url);
    assert.ok(!q.url.includes("key=") && !q.url.includes(key), "the key is in the URL: " + q.url);
  }
}

test("the server's own key never goes out with the heavy model or thinking, even when the page asks for high; quality none calls nothing", { skip: !enabled }, async () => {
  requests.length = 0;
  const r = await call(B, "POST", "/api/start-campaign", { headers: { ...SAVER, "X-AI-Quality": "high" }, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.aiSource === "server" || r.json.aiSource === "builtin_ai_failed", true, r.json.aiSource);
  assertKeyOnlyInHeader(SERVER_KEY);
  const isMission = q => /VIDEO CONFERENCE/.test(JSON.stringify(q.body));
  const plan = requests.find(q => !isMission(q));
  const mission = requests.find(isMission);
  assert.ok(plan && mission, JSON.stringify(requests.map(q => [q.path, q.body.generationConfig.maxOutputTokens])));
  for (const q of requests) {
    assert.match(q.path, /gemini-3\.5-flash-lite/, JSON.stringify(requests.map(q => q.path)));
    assert.equal(q.body.generationConfig.thinkingConfig, undefined);
    // T167: the server's key writes no more than its price counts (2,000 tokens, not the caller's 2,600 / 8,192)
    assert.equal(q.body.generationConfig.maxOutputTokens, 2000, q.path);
  }

  requests.length = 0;
  const off = await call(B, "POST", "/api/start-campaign", { headers: { ...SAVER, "X-AI-Quality": "none" }, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(off.status, 200, off.text);
  assert.equal(requests.length, 0, "quality none called the AI");
  assert.equal(off.json.aiUsed, false);
});

test("a player's own key (BYOK) with high: turn plan on flash-lite, the mission on helium, the key only in the header; with low the server's key answers", { skip: !enabled }, async () => {
  requests.length = 0;
  const lo = await call(B, "POST", "/api/start-campaign", {
    headers: { "X-User-Id": "paths-byok-low", "X-AI-Provider": "gemini", "X-AI-Key": BYOK_KEY, "X-AI-Quality": "low" },
    body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10, enableVoice: false }
  });
  assert.equal(lo.status, 200, lo.text);
  assertKeyOnlyInHeader(SERVER_KEY);
  assert.ok(requests.every(q => /gemini-3\.5-flash-lite/.test(q.path)));

  requests.length = 0;
  const r = await call(B, "POST", "/api/start-campaign", {
    headers: { "X-User-Id": "paths-byok", "X-AI-Provider": "gemini", "X-AI-Key": BYOK_KEY, "X-AI-Model": "gemini-4-helium", "X-AI-Quality": "high" },
    body: { scenarioId: "taros_iv", race: "Zerg", missionLimit: 10, enableVoice: false }
  });
  assert.equal(r.status, 200, r.text);
  assertKeyOnlyInHeader(BYOK_KEY);
  assert.ok(requests.length >= 2);
  for (const q of requests) {
    const plan = q.body.generationConfig.maxOutputTokens === 2600;
    assert.match(q.path, plan ? /gemini-3\.5-flash-lite/ : /gemini-4-helium/);
    assert.deepEqual(q.body.generationConfig.thinkingConfig, plan ? undefined : { thinkingLevel: "low" });
  }
  const maxes = requests.map(q => q.body.generationConfig.maxOutputTokens);
  assert.ok(maxes.includes(2600) && maxes.includes(10240), JSON.stringify(maxes));
});

// T167: the model list and /api/test-ai are gone; the page's key check (/api/ai/check-key) is the one left.
test("the key check sends the key in the header, not the URL", { skip: !enabled }, async () => {
  requests.length = 0;
  const t = await call(B, "POST", "/api/ai/check-key", { headers: { ...SAVER, "X-AI-Provider": "gemini", "X-AI-Key": BYOK_KEY, "X-AI-Quality": "high" }, body: {} });
  assert.equal(t.status, 200, t.text);
  assert.equal(t.json.result, "ok", t.text);
  assertKeyOnlyInHeader(BYOK_KEY);
  await new Promise(res => setTimeout(res, 300));
  const log = fs.readFileSync(LOG, "utf8");
  for (const k of [SERVER_KEY, BYOK_KEY]) assert.ok(!log.includes(k), "a key is in the server log");
});

test("a scenario put in development: the saved campaign goes on; no new one by start-campaign or switch-race", { skip: !enabled }, async () => {
  // The save made above (valkarion_sector, paths-saver), then the scenario goes into development (read at start).
  await stopServer();
  const f = path.join(WS, "scenarios", "valkarion_sector", "scenario.json");
  const sc = readJson(f);
  sc.status = "in_development";
  fs.writeFileSync(f, JSON.stringify(sc, null, 2));
  await startServer();

  const fresh = { "X-User-Id": "paths-fresh" };
  const start = await call(B, "POST", "/api/start-campaign", { headers: fresh, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(start.status, 409, start.text);
  // switch-race without a save would start a new campaign: refused the same way (T070).
  requests.length = 0;
  const sw = await call(B, "POST", "/api/switch-race", { headers: fresh, body: { scenarioId: "valkarion_sector", race: "Zerg", missionLimit: 10 } });
  assert.equal(sw.status, 409, sw.text);
  assert.equal(JSON.parse(sw.text).code, "scenario_in_development");
  assert.equal(requests.length, 0, "the refused switch called the AI");

  // The saved campaign opens and goes on.
  const st = await call(B, "GET", "/api/scenario-state?scenarioId=valkarion_sector", { headers: SAVER });
  assert.equal(st.status, 200, st.text);
  const next = await call(B, "POST", "/api/generate-next-mission", { headers: SAVER, body: { scenarioId: "valkarion_sector" } });
  assert.equal(next.status, 200, next.text);
  const swSaved = await call(B, "POST", "/api/switch-race", { headers: SAVER, body: { scenarioId: "valkarion_sector", race: "Zerg", missionLimit: 10 } });
  assert.equal(swSaved.status, 200, swSaved.text);
});
