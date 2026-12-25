// T062: every AI call on Gemini Helium with a thinking level, its time and tokens in the log; the briefing prompt's
// third round; scenarios in development refuse a new campaign.
//   - (T102) the AI quality tier picks the model and thinking: high = turn plan on flash-lite without thinkingConfig,
//     the mission on helium with thinkingLevel low (room for the thoughts in maxOutputTokens); a model that refuses
//     thinking (HTTP 400) is called once more without it; each call writes one log line with time and tokens, never the key
//   - the prompt names the player character, the world's words, each character's register, reacting lines and
//     feelings in the punctuation; the checker tells a wipe-out order from a feeling, and register slips are recorded
//   - a scenario with status "in_development" (the Three Kingdoms) refuses a new campaign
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
const USER = { "X-User-Id": "helium" };
const KEY = "fake-key-T062-never-logged";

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
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

test.before(async () => {
  if (!enabled) return;
  // The fake Gemini: records each request; refuses thinkingConfig when asked to (like flash-lite).
  fake = http.createServer((req, res) => {
    let body = "";
    req.on("data", d => body += d);
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const json = JSON.parse(body || "{}");
      requests.push({ method: req.method, path: u.pathname, url: req.url, key: req.headers["x-goog-api-key"], body: json });
      if (req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "models/gemini-4-helium", supportedGenerationMethods: ["generateContent"] }] }));
        return;
      }
      if (refuseThinking && json.generationConfig && json.generationConfig.thinkingConfig) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: 400, message: "Thinking level is not supported for this model.", status: "INVALID_ARGUMENT" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "{\"status\":\"ok\"}" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1234, candidatesTokenCount: 56, thoughtsTokenCount: 789 }
      }));
    });
  });
  const fakePort = await freePort();
  await new Promise(r => fake.listen(fakePort, "127.0.0.1", r));

  WS = path.join(LOCAL_WS, "..", "ws-helium");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  // A settings file from before T102: no model, no aiQuality -> quality low (T163).
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "gemini", aiApiKey: KEY, aiModel: "" }, null, 2));
  const env = { ...process.env, SCI_GEMINI_BASE_URL: `http://127.0.0.1:${fakePort}` };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-helium.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("helium test server did not start");
});

test.after(() => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) fake.close();
});

const testAi = body => call(B, "POST", "/api/test-ai", { headers: USER, body: { aiProvider: "gemini", aiApiKey: KEY, ...body } });

test("an old settings file (no aiQuality) is quality low (T163): turn plan and mission on flash-lite without thinking; high puts the mission on helium thinking low; time and tokens in the log, never the key", { skip: !enabled }, async () => {
  requests.length = 0;
  const lo = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "earth_invasion", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(lo.status, 200, lo.text);
  const loMission = requests.find(q => q.body.generationConfig.maxOutputTokens === 8192);
  assert.ok(loMission, JSON.stringify(requests.map(q => [q.path, q.body.generationConfig])));
  assert.match(loMission.path, /\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(loMission.body.generationConfig.thinkingConfig, undefined);
  assert.ok(requests.every(q => !/helium/.test(q.path)), "low called the heavy model");

  // high (the page's tier, with this PC's key) as before
  requests.length = 0;
  const r = await call(B, "POST", "/api/start-campaign", { headers: { ...USER, "X-AI-Quality": "high" }, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  assert.ok(requests.length >= 2, `${requests.length} calls (turn plan and mission)`);
  for (const q of requests) {
    assert.equal(q.key, KEY);   // T070: in the x-goog-api-key header
    assert.ok(!q.url.includes("key=") && !q.url.includes(KEY), "the key is in the URL: " + q.url);
  }
  // T102: the turn plan (2,600 tokens) on the light model, no thinkingConfig; the briefing (8,192) on helium, low (+2,048)
  const plan = requests.find(q => q.body.generationConfig.maxOutputTokens === 2600);
  assert.ok(plan, JSON.stringify(requests.map(q => [q.path, q.body.generationConfig])));
  assert.match(plan.path, /\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(plan.body.generationConfig.thinkingConfig, undefined);
  const mission = requests.find(q => q.body.generationConfig.maxOutputTokens === 8192 + 2048);
  assert.ok(mission, JSON.stringify(requests.map(q => [q.path, q.body.generationConfig])));
  assert.match(mission.path, /\/v1beta\/models\/gemini-4-helium:generateContent$/);
  assert.deepEqual(mission.body.generationConfig.thinkingConfig, { thinkingLevel: "low" });
  await new Promise(res => setTimeout(res, 300));
  const log = fs.readFileSync(LOG, "utf8");
  assert.match(log, /\[AI 호출\] turn plan gemini\/gemini-3\.5-flash-lite 생각=none \d+ms 입력=1234 출력=56 생각토큰=789/);
  assert.match(log, /\[AI 호출\] mission gemini\/gemini-4-helium 생각=low/);
  assert.ok(!log.includes(KEY), "the key is in the server log");
});

test("the mission prompt carries the race's storyline directive from the data (T067: not an Earth-only rule)", { skip: !enabled }, async () => {
  requests.length = 0;
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const directive = readJson(path.join(WS, "scenarios", "valkarion_sector", "scenario.json")).raceStorylines.Terran.missionDirective;
  const texts = requests.map(q => JSON.stringify(q.body.contents || []));
  assert.ok(texts.some(t => t.includes(`Terran Storyline Goal: ${directive}`)), "no storyline goal in any prompt");
});

test("the connection test uses the tier's mission model; a model that refuses thinking is called once more without it; the tier is saved, the old thinking level dropped", { skip: !enabled }, async () => {
  requests.length = 0;
  // T163: low tests the light model, without thinking
  assert.equal((await testAi({ aiQuality: "low" })).status, 200);
  assert.equal(requests.length, 1);
  assert.match(requests[0].path, /gemini-3\.5-flash-lite/);
  assert.equal(requests[0].body.generationConfig.thinkingConfig, undefined);

  // a Gemini model typed in the settings does not count: the tier table decides (T102)
  requests.length = 0;
  assert.equal((await testAi({ aiQuality: "high", aiModel: "gemini-2.5-pro" })).status, 200);
  assert.match(requests[0].path, /gemini-4-helium/);
  assert.deepEqual(requests[0].body.generationConfig.thinkingConfig, { thinkingLevel: "low" });

  requests.length = 0;
  const none = await testAi({ aiQuality: "none" });
  assert.equal(none.status, 400);
  assert.match(none.json.message, /AI 없음/);
  assert.equal(requests.length, 0, "quality none called the AI");

  requests.length = 0;
  refuseThinking = true;
  try {
    const t = await testAi({ aiQuality: "high" });
    assert.equal(t.status, 200, t.text);
  } finally { refuseThinking = false; }
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].body.generationConfig.thinkingConfig, { thinkingLevel: "low" });
  assert.equal(requests[1].body.generationConfig.thinkingConfig, undefined);
  await new Promise(res => setTimeout(res, 300));
  const log = fs.readFileSync(LOG, "utf8");
  assert.match(log, /\[AI 호출\] connection test gemini\/gemini-4-helium 생각=low\(거부→없이 재시도\)/);
  assert.ok(!log.includes(KEY));

  // The tier is saved as none, low or high (T163): an unknown word becomes low; the old aiThinkingLevel is dropped.
  const s = await call(B, "POST", "/api/settings", { headers: USER, body: { aiProvider: "gemini", aiApiKey: KEY, aiModel: "", aiQuality: "low", aiThinkingLevel: "medium" } });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.json.settings.aiQuality, "low");
  assert.equal(s.json.settings.aiThinkingLevel, undefined);
  assert.ok(!("aiThinkingLevel" in readJson(path.join(WS, "campaign", "settings.json"))), "the old field is written again");
  const s2 = await call(B, "POST", "/api/settings", { headers: USER, body: { aiProvider: "gemini", aiApiKey: KEY, aiModel: "", aiQuality: "maximum" } });
  assert.equal(s2.json.settings.aiQuality, "low");
  assert.equal(s2.json.settings.aiApiKey, "", "the key goes back to the screen");
});

test("a scenario in development refuses a new campaign and says so in the list", { skip: !enabled }, async () => {
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "three_kingdoms", race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 409, r.text);
  assert.equal(r.json.code, "scenario_in_development");
  assert.match(r.json.error, /개발 중/);
  const list = await call(B, "GET", "/api/scenarios", { headers: USER });
  for (const s of list.json.scenarios.filter(x => x.type !== "tournament")) {   // a tournament has no scenario.json (T157)
    const status = readJson(path.join(WS, "scenarios", s.id, "scenario.json")).status;
    assert.equal(s.inDevelopment, status === "in_development", s.id);
  }
  assert.ok(list.json.scenarios.find(s => s.id === "three_kingdoms").inDevelopment);
});

test("the prompt names the player, the world's words, registers, reacting lines and feelings; the checker tells an order from a feeling", { skip: !enabled }, () => {
  const r = scxTool("briefing-samples", LOCAL_WS);
  assert.equal(r.status, 0, r.out);
  const samples = JSON.parse(r.out).samples;
  const taros = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "taros_iv", "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  for (const s of samples.filter(x => x.scenario !== "three_kingdoms")) {
    assert.match(s.prompt, /THE PLAYER is the \S.* NEVER speaks/, s.scenario);
    assert.match(s.prompt, /A REAL CONVERSATION: every line reacts to the line just before it/);
    assert.match(s.prompt, /FEELINGS IN THE PUNCTUATION/);
    assert.match(s.prompt, /Register: (존댓말|반말)/);
    assert.match(s.prompt, /WORDS THAT DO NOT BELONG HERE \(never use them\): .*목을 베다/);
    assert.match(s.prompt, /No sword-age phrases/);
  }
  const helion = samples.find(s => s.scenario === "taros_iv" && s.faction === "helion_syndicate");
  const pc = taros.factions.find(f => f.id === "helion_syndicate").playerCharacter;
  // T093: the player is called only by the title; the name is not in the prompt
  assert.ok(helion.prompt.includes(`THE PLAYER is the ${pc.title}`));
  assert.match(helion.prompt, new RegExp(`ONLY by the title "${pc.title}(님)?"`));
  assert.ok(!helion.prompt.includes(pc.name.split(" ").pop()));
  assert.ok(helion.prompt.includes(taros.vocabulary.use[0]));
  for (const s of samples.filter(x => x.scenario === "three_kingdoms")) assert.doesNotMatch(s.prompt, /No sword-age phrases/);

  // A survival: a feeling ("모조리 짓밟아 주마!") is fine, an order to wipe out is not.
  const survival = samples.find(s => s.scenario === "taros_iv" && s.type === "survival" && s.meeting === "enemy_taunt");
  assert.ok(survival, "no taros survival enemy_taunt sample");
  const check = mutate => {
    const script = JSON.parse(JSON.stringify(survival.script));
    mutate(script);
    const f = path.join(WS, `t062-${process.hrtime.bigint()}.json`);
    fs.writeFileSync(f, JSON.stringify(script));
    const c = scxTool("check-conference-script", LOCAL_WS, survival.scenario, survival.faction, survival.type, "-", survival.meeting, survival.relation, f);
    assert.equal(c.status, 0, c.out);
    return JSON.parse(c.out);
  };
  const adj = survival.cast.find(c => c.side === "adjutant").id;
  const setFirst = ko => sc => { sc.events.find(e => e.type === "say" && e.who === adj).ko = ko; };
  assert.deepEqual(check(setFirst("놈들이 오면 모조리 짓밟아 주겠습니다!")).problems, []);
  assert.ok(check(setFirst("적 기지를 모조리 쓸어버리십시오.")).problems.some(p => /섬멸 지시/.test(p)));
  assert.ok(check(setFirst("적을 섬멸하라!")).problems.some(p => /섬멸 지시/.test(p)));
  // A denied wipe-out is not an order (the third samples' rescue line).
  assert.deepEqual(check(setFirst("적을 전멸시킬 필요는 없습니다, 거점 사수에만 집중하십시오!")).problems, []);
  // Line endings and register slips are recorded, never refused.
  const notes = check(setFirst("이 정도면 버틴다. 걱정 마라."));
  assert.deepEqual(notes.problems, []);
  assert.match(notes.styleNotes[0], /^줄 끝: 마침표 \d+ · 느낌표 \d+ · 물음표 \d+/);
  assert.match(notes.styleNotes[1], /^분량: 대사와 알림 \d+줄, \d+자 \(요청 8~11줄, 400~550자\)$/);   // T086
  const formal = survival.cast.find(c => c.side === "adjutant");
  const adjDef = Object.values(taros.briefingCast.adjutants).find(a => a.id === formal.id);
  if (adjDef && adjDef.speechRegister === "formal" && !adjDef.registerNote) {
    assert.ok(notes.styleNotes.some(n => /말투: 존댓말 인물 .* 반말/.test(n)), JSON.stringify(notes.styleNotes));
    // …습니다 and …ㅂ니까 are polite, …테니까 is not: a polite line by the formal adjutant is no slip.
    const ok = check(setFirst("버틸 수 있습니까? 버텨야 합니다!"));
    assert.ok(!ok.styleNotes.some(n => /있습니까|합니다/.test(n)), JSON.stringify(ok.styleNotes));
    const slip = check(setFirst("곧 끝날 테니까."));
    assert.ok(slip.styleNotes.some(n => n.startsWith(`말투: 존댓말 인물 ${formal.name}`) && n.includes("테니까")), JSON.stringify(slip.styleNotes));
  }
});
