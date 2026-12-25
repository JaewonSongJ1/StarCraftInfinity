// T107: a player's own key for Claude, Gemini, OpenAI and DeepSeek.
//   - each provider's call goes to its official address (the fake stands in through the operator-only SCI_*_BASE_URL
//     variables), with the key only in its auth header, the tier table's models and thinking settings, no temperature
//   - X-AI-BaseUrl and X-AI-Model are not read; an "ollama" key header is not taken
//   - /api/ai/check-key answers ok / invalid_key / quota / model_missing / network, and too_many past 5 a minute
//   - a refused key makes the mission without AI and says why (aiSource builtin_byok_*); the key is never in an
//     answer or the server log, even when the provider's error repeats it
// No real provider is called: no key, no credits.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { call } = require("../helpers/api.cjs");
const { scriptFor } = require("../helpers/conference-script.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const KEY = "sk-test-T107-abcdefghijklmnop";

let WS, B, LOG, proc, fake, evil;
const requests = [], evilRequests = [];
// mode: "ok" | an HTTP status to answer every call with | "drop" (close the connection)
const state = { mode: "ok", echoKey: false };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// The prompt text of a request in any of the four formats.
function promptOf(body) {
  const text = c => typeof c === "string" ? c : (c || []).map(p => p.text || "").join("\n");
  if (body.contents) return body.contents.map(c => text(c.parts)).join("\n");
  return (body.messages || []).filter(m => m.role === "user").map(m => text(m.content)).join("\n");
}

function answer(kind, body) {
  const prompt = promptOf(body);
  let content = "{}";   // the turn plan falls back to its built-in text
  if (/VIDEO CONFERENCE/.test(prompt)) {
    const s = scriptFor(prompt);
    content = JSON.stringify({ title: s.title, scene: s.scene, events: s.events });
  }
  if (kind === "claude") return { content: [{ type: "thinking", thinking: "" }, { type: "text", text: content }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } };
  if (kind === "gemini") return { candidates: [{ content: { parts: [{ text: content }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } };
  return { choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, completion_tokens_details: { reasoning_tokens: 2 } } };
}

function startFake(list) {
  const srv = http.createServer((req, res) => {
    let raw = "";
    req.on("data", d => raw += d);
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const kind = url.pathname.startsWith("/anthropic/") ? "claude" : url.pathname.startsWith("/gemini/") ? "gemini"
        : url.pathname.startsWith("/deepseek/") ? "deepseek" : "openai";
      const body = raw ? JSON.parse(raw) : {};
      list.push({ kind, path: url.pathname, url: req.url, headers: req.headers, body });
      if (state.mode === "drop") { req.socket.destroy(); return; }
      if (state.mode !== "ok") {
        const message = state.echoKey ? `Incorrect API key provided: ${KEY}. You can find your API key at the dashboard.` : `fake error ${state.mode}`;
        res.writeHead(Number(state.mode), { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(answer(kind, body)));
    });
  });
  return new Promise(r => srv.listen(0, "127.0.0.1", () => r(srv)));
}

test.before(async () => {
  if (!enabled) return;
  fake = await startFake(requests);
  evil = await startFake(evilRequests);
  const F = `http://127.0.0.1:${fake.address().port}`;

  WS = path.join(LOCAL_WS, "..", "ws-t107");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "none" }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|SCI_(GEMINI|OPENAI|ANTHROPIC|DEEPSEEK)|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, {
    SCI_GEMINI_BASE_URL: F + "/gemini", SCI_ANTHROPIC_BASE_URL: F + "/anthropic",
    SCI_OPENAI_BASE_URL: F + "/openai/v1", SCI_DEEPSEEK_BASE_URL: F + "/deepseek",
  });
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-t107.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T107 test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) {
    const done = new Promise(r => proc.once("exit", r));
    proc.kill();
    await done;
  }
  if (fake) fake.close();
  if (evil) evil.close();
});

let userSeq = 0;
const headers = (provider, quality, extra = {}) => ({ "X-User-Id": `byok-${++userSeq}`, "X-AI-Provider": provider, "X-AI-Key": KEY, "X-AI-Quality": quality, ...extra });
const logText = () => fs.readFileSync(LOG, "latin1");

async function start(h) {
  const r = await call(B, "POST", "/api/start-campaign", { headers: h, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// [provider, quality, path the call goes to, turn-plan model, mission model, auth header check, thinking check of the mission call]
// T163: three tiers; without the server's AI (as here) low goes on the player's own key, every call on the light model.
const ROUTES = [
  ["claude", "high", /^\/anthropic\/v1\/messages$/, "claude-haiku-5-5", "claude-sonnet-5-5"],
  ["openai", "high", /^\/openai\/v1\/chat\/completions$/, "gpt-6-luna", "gpt-6.2-sol"],
  ["deepseek", "high", /^\/deepseek\/chat\/completions$/, "deepseek-flash", "deepseek-v4-pro"],
  ["gemini", "high", /^\/gemini\/v1beta\/models\/gemini-4-helium:generateContent$/, "gemini-3.5-flash-lite", "gemini-4-helium"],
  ["claude", "low", /^\/anthropic\/v1\/messages$/, "claude-haiku-5-5", "claude-haiku-5-5"],
  ["openai", "low", /^\/openai\/v1\/chat\/completions$/, "gpt-6-luna", "gpt-6-luna"],
  ["deepseek", "low", /^\/deepseek\/chat\/completions$/, "deepseek-flash", "deepseek-flash"],
  ["gemini", "low", /^\/gemini\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/, "gemini-3.5-flash-lite", "gemini-3.5-flash-lite"],
];

const modelOf = q => q.body.model || (q.path.match(/models\/([^:]+):/) || [])[1];
const isMission = q => /VIDEO CONFERENCE/.test(promptOf(q.body));

for (const [provider, quality, missionPath, planModel, missionModel] of ROUTES) {
  test(`${provider} ${quality}: official address, the key in its header only, the tier's models, and the AI's script is used`, { skip: !enabled }, async () => {
    state.mode = "ok"; state.echoKey = false;
    requests.length = 0;
    const r = await start(headers(provider, quality));
    assert.equal(r.aiSource, "byok", JSON.stringify(requests.map(q => q.path)));
    assert.equal(r.aiSourceReason, null);
    assert.equal(r.aiMode, "byok_header");
    const plan = requests.find(q => !isMission(q));
    const mission = requests.find(isMission);
    assert.ok(plan && mission, JSON.stringify(requests.map(q => q.path)));
    assert.equal(modelOf(plan), planModel);
    assert.equal(modelOf(mission), missionModel);
    assert.match(mission.path, missionPath);
    for (const q of requests) {
      const auth = provider === "claude" ? q.headers["x-api-key"] : provider === "gemini" ? q.headers["x-goog-api-key"] : q.headers.authorization;
      assert.equal(auth, provider === "claude" || provider === "gemini" ? KEY : "Bearer " + KEY);
      assert.ok(!q.url.includes(KEY), "the key is in the URL");
      assert.equal(q.body.temperature, undefined, "no temperature");
    }
    const heavy = quality === "high";   // T163: only high puts the mission on the heavy model
    if (provider === "claude") {
      assert.equal(mission.headers["anthropic-version"], "2026-10-21");
      if (heavy) assert.deepEqual(mission.body.output_config, { effort: "low" });
      assert.deepEqual(mission.body.thinking, heavy ? undefined : { type: "disabled" });
      assert.deepEqual(plan.body.thinking, { type: "disabled" });
    }
    if (provider === "openai") {
      assert.equal(mission.body.reasoning_effort, heavy ? "low" : "none");
      assert.equal(plan.body.reasoning_effort, "none");
      assert.deepEqual(mission.body.response_format, { type: "json_object" });
      assert.ok(mission.body.max_completion_tokens > 0);
    }
    if (provider === "deepseek") {
      assert.deepEqual(mission.body.thinking, { type: heavy ? "enabled" : "disabled" });
      assert.equal(mission.body.reasoning_effort, heavy ? "low" : undefined);
      assert.deepEqual(mission.body.response_format, { type: "json_object" });
    }
    if (provider === "gemini") assert.deepEqual(mission.body.generationConfig.thinkingConfig, heavy ? { thinkingLevel: "low" } : undefined);
  });
}

test("X-AI-BaseUrl and X-AI-Model are not read, and an ollama key header is not taken", { skip: !enabled }, async () => {
  state.mode = "ok";
  requests.length = 0; evilRequests.length = 0;
  const E = `http://127.0.0.1:${evil.address().port}`;
  const r = await start(headers("openai", "high", { "X-AI-BaseUrl": E + "/v1", "X-AI-Model": "gpt-evil" }));
  assert.equal(evilRequests.length, 0, "the key went to an address the page gave");
  assert.ok(requests.length > 0);
  assert.ok(requests.every(q => q.body.model !== "gpt-evil"));
  assert.equal(r.aiSource, "byok");

  const o = await start({ "X-User-Id": "byok-ollama", "X-AI-Provider": "ollama", "X-AI-Key": KEY, "X-AI-BaseUrl": E });
  assert.notEqual(o.aiMode, "byok_header");
  assert.equal(o.aiSource, "builtin");
  assert.equal(evilRequests.length, 0);
});

// [fake answer, result]
const CHECKS = [["ok", "ok"], ["401", "invalid_key"], ["403", "invalid_key"], ["429", "quota"], ["402", "quota"], ["404", "model_missing"], ["500", "error"], ["drop", "network"]];

for (const [mode, result] of CHECKS) {
  test(`key check: a provider answering ${mode} → ${result}, without the key`, { skip: !enabled }, async () => {
    state.mode = mode; state.echoKey = true;
    try {
      for (const provider of ["claude", "openai", "deepseek", "gemini"]) {
        const r = await call(B, "POST", "/api/ai/check-key", { headers: headers(provider, "high") });
        assert.equal(r.status, 200, r.text);
        assert.equal(r.json.result, result, `${provider}: ${r.text}`);
        assert.equal(r.json.ok, result === "ok");
        assert.equal(r.json.provider, provider);
        assert.ok(!r.text.includes(KEY) && !r.text.includes(KEY.slice(3, 15)), "the key is in the answer: " + r.text);
      }
    } finally {
      state.mode = "ok"; state.echoKey = false;
    }
    assert.ok(!logText().includes(KEY.slice(3, 15)), "the key is in the server log");
  });
}

test("key check: no key or an unknown provider is missing_key; more than 5 a minute is too_many", { skip: !enabled }, async () => {
  assert.equal((await call(B, "POST", "/api/ai/check-key", { headers: { "X-User-Id": "kc-none" } })).json.result, "missing_key");
  assert.equal((await call(B, "POST", "/api/ai/check-key", { headers: { "X-User-Id": "kc-none", "X-AI-Provider": "ollama", "X-AI-Key": KEY } })).json.result, "missing_key");
  const h = { "X-User-Id": "kc-many", "X-AI-Provider": "openai", "X-AI-Key": KEY, "X-AI-Quality": "low" };
  const got = [];
  for (let i = 0; i < 6; i++) got.push((await call(B, "POST", "/api/ai/check-key", { headers: h })).status);
  assert.deepEqual(got, [200, 200, 200, 200, 200, 429]);
});

for (const [status, source, reason] of [["401", "builtin_byok_invalid_key", "invalid_key"], ["429", "builtin_byok_quota", "quota"], ["404", "builtin_byok_model_missing", "model_missing"], ["500", "builtin_ai_failed", "error"]]) {
  test(`a mission whose key the provider refuses with ${status} is built in, aiSource ${source}, and the key is in no answer or log`, { skip: !enabled }, async () => {
    state.mode = status; state.echoKey = true;
    let r;
    try {
      r = await start(headers("claude", "high"));
    } finally {
      state.mode = "ok"; state.echoKey = false;
    }
    assert.equal(r.aiSource, source);
    assert.equal(r.aiSourceReason, reason);
    assert.equal(r.aiUsed, false);
    assert.ok(!JSON.stringify(r).includes(KEY.slice(3, 15)));
    assert.ok(!logText().includes(KEY.slice(3, 15)), "the key is in the server log");
  });
}
