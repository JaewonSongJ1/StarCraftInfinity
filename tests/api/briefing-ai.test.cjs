// T035 (items 12, 13): the briefing script the AI writes, end to end, with a fake AI in place of a real one.
// The server runs in its own workspace with the "ollama" provider pointed at a small HTTP server in this test,
// so no AI credits are spent and no key is needed. The fake answers the conference prompt with a script built
// from the participants the prompt names; each case breaks it a different way:
//   - a good script is used (source "ai")
//   - T105: a guest who speaks without having joined enters just before that line (the server mends it, source "ai",
//     log "(고침)"); a script that still breaks a rule is asked for once more with the problems listed, and the
//     built-in one goes in only when the second answer fails too (log "→ 기본 대본(검사 탈락)")
//   - "adjutant" for the adjutant's id (the real AI did this, T039) is read as the adjutant
//   - unquoted JSON keys (the real AI did this too) are read leniently
//   - an answer that cannot be read is asked for once more; two such answers fall back to the built-in script
//   - a city description with compass sides ("동쪽 진입로") reaches the AI without them, so a line copied from it
//     keeps the script (T050; every city of this workspace's taros_iv gets such a description)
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
const USER = { "X-User-Id": "aitester" };

let WS, B, proc, fake, LOG;
let logText = "";
let mode = "good";
let conferenceCalls = 0;
let lastPrompt = "";
let prompts = [];
const COMPASS = /(북서|북동|남서|남동|[동서남북]{1,2})\s*(쪽|방향)|\d{1,2}\s*시\s*방향/;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// A script that keeps every rule, from the ids and the address the prompt gives.
function scriptFor(prompt) {
  const cast = [...prompt.matchAll(/^\s*- "([^"]+)" = .*?, (ADJUTANT|ENEMY|ALLY)\b/gm)].map(m => ({ id: m[1], side: m[2] }));
  const address = (prompt.match(/starting with "([^"]+?),"/) || [])[1] || "사령관님";
  const adj = cast.find(c => c.side === "ADJUTANT").id;
  const guests = cast.filter(c => c.side !== "ADJUTANT").map(c => c.id);
  const events = [
    { type: "enter", who: adj },
    { type: "say", who: adj, ko: `${address}, 새 보고가 들어왔습니다.`, en: "A new report." },
    { type: "notice", who: adj, ko: "통신이 연결됩니다.", en: "A call." },
    ...guests.map(g => ({ type: "enter", who: g })),
    ...guests.map(g => ({ type: "say", who: g, ko: "우리 쪽 사정도 들어 두시오.", en: "Hear us." })),
    ...guests.map(g => ({ type: "leave", who: g })),
    { type: "say", who: adj, ko: "이번 작전의 목표를 완수해 주십시오.", en: "Complete the goal.", objective: true },
    { type: "leave", who: adj },
  ];
  return { title: "가짜 AI 작전", scene: "작전실에 낮은 경보음이 울립니다.", events, adj };
}

function answer(prompt) {
  if (!/VIDEO CONFERENCE/.test(prompt)) return "{}";   // other AI calls fall back to their built-in text
  conferenceCalls++;
  lastPrompt = prompt;
  prompts.push(prompt);
  const s = scriptFor(prompt);
  const json = () => JSON.stringify({ title: s.title, scene: s.scene, events: s.events });
  switch (mode) {
    case "good": return json();
    case "broken": s.events = s.events.filter(e => !(e.type === "enter" && e.who !== s.adj)); return json();   // guests speak without joining
    case "unknown": s.events.splice(1, 0, { type: "say", who: "nobody", ko: "누구도 아닌 자의 말.", en: "x" }); return json();   // no fix for a stranger
    case "unknown-then-good": if (conferenceCalls % 2 === 1) s.events.splice(1, 0, { type: "say", who: "nobody", ko: "누구도 아닌 자의 말.", en: "x" }); return json();
    case "alias": for (const e of s.events) if (e.who === s.adj) e.who = "adjutant"; return json();
    case "bare-keys": return json().replace(/"(title|scene|events|type|who|ko|en|objective)":/g, "$1:");
    case "garbage-then-good": return conferenceCalls % 2 === 1 ? "작전 브리핑을 준비 중입니다" : json();
    case "garbage": return "{ 이건 JSON이 아닙니다";
    case "copy-lore": {   // a guest repeats the city description, as an AI may
      const lore = ((prompt.match(/^Region Fixed Lore[^:]*: (.*)$/m) || [])[1] || "").trim().slice(0, 90);
      const say = s.events.find(e => e.type === "say" && e.who !== s.adj);
      say.ko = lore || "설명 없음";
      return json();
    }
    default: throw new Error(mode);
  }
}

test.before(async () => {
  if (!enabled) return;
  fake = http.createServer((req, res) => {
    let body = "";
    req.on("data", c => { body += c; });
    req.on("end", () => {
      let content = "{}";
      try {
        const msg = JSON.parse(body).messages || [];
        content = answer(msg.filter(m => m.role === "user").map(m => m.content).join("\n"));
      } catch (e) { content = "{}"; }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: { role: "assistant", content } }));
    });
  });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));

  WS = path.join(LOCAL_WS, "..", "ws-briefing-ai");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // Every city's description names compass sides, as about 30 real ones do (T050).
  const scPath = path.join(WS, "scenarios", "taros_iv", "scenario.json");
  const sc = JSON.parse(fs.readFileSync(scPath, "utf8").replace(/^\uFEFF/, ""));
  for (const n of sc.nodes) n.brief = `북동쪽 끝의 요새로, 동쪽 진입로와 3시 방향의 고갯길을 지킵니다. ${n.brief || ""}`;
  fs.writeFileSync(scPath, JSON.stringify(sc, null, 2));
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({
    mapsDir: maps,
    aiProvider: "ollama",
    aiBaseUrl: `http://127.0.0.1:${fake.address().port}`,
    aiModel: "fake"
  }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-briefing-ai.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("briefing-ai test server did not start");
});

test.after(() => {
  if (proc && proc.exitCode === null) proc.kill();
  if (fake) fake.close();
});

// Starts taros_iv, wins mission 1 and builds mission 2 with the fake in the given mode; returns the saved briefing.
async function missionTwo(m) {
  const scenarioId = "taros_iv";
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const qs = new URLSearchParams({ scenarioId, debugWin: "true", missionLimit: "10" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(w.status, 200, w.text);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
  mode = m;
  conferenceCalls = 0;
  prompts = [];
  const logFrom = fs.statSync(LOG).size;
  const n = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId, nodeId: st.json.worldState.selectedNodeId, missionLimit: 10, enableVoice: false } });
  assert.equal(n.status, 200, n.text);
  await new Promise(r => setTimeout(r, 300));
  logText = fs.readFileSync(LOG).subarray(logFrom).toString("utf8");
  const dir = path.join(WS, "campaign", "users", USER["X-User-Id"], "scenarios", scenarioId, "generated_specs");
  const file = fs.readdirSync(dir).filter(f => /^EP02_/.test(f) && f.endsWith(".json")).sort().pop();
  assert.ok(file, `no EP02 spec in ${fs.readdirSync(dir)}`);
  return JSON.parse(fs.readFileSync(path.join(dir, file), "utf8").replace(/^\uFEFF/, "")).briefing;
}

// [mode, script source, conference prompts, the log label after "미션 브리핑=fake(생각 없음)" (null: "미션 브리핑=내장")]
const cases = [
  ["good", "ai", 1, ""],
  ["broken", "ai", 1, "(고침)"],
  ["unknown", "builtin", 2, " 재요청 → 기본 대본(검사 탈락)"],
  ["unknown-then-good", "ai", 2, " 재요청"],
  ["alias", "ai", 1, ""],
  ["bare-keys", "ai", 1, ""],
  ["garbage-then-good", "ai", 2, " 재요청"],
  ["garbage", "builtin", 2, null],
  ["copy-lore", "ai", 1, ""],
];

for (const [m, source, calls, label] of cases) {
  test(`the AI's briefing script: ${m} → ${source} (T035)`, { skip: !enabled }, async () => {
    const b = await missionTwo(m);
    assert.equal(b.script.source, source, JSON.stringify(b.script).slice(0, 400));
    assert.equal(conferenceCalls, calls, "conference prompts sent to the AI");
    // T105: the log names what became of the script, on the [성능] and the debug line both
    const lines = logText.split(/\r?\n/).filter(l => /다음 미션 생성/.test(l));
    assert.equal(lines.length, 2, logText.slice(-1500));
    for (const l of lines) {
      const got = (l.match(/미션 브리핑=([^|]+?)\s*(?:\||$)/) || [])[1];
      assert.equal(got, label === null ? "내장" : "fake(생각 없음)" + label, l);
    }
    if (m === "broken") assert.match(logText, /\[브리핑\] 대본 고침: 들어오지 않은 .+이\(가\) 말하기 전에 들어옴을 넣음/);
    if (m === "unknown" || m === "unknown-then-good") {
      // the second prompt is the first one with the check's problems added
      assert.ok(prompts[1].startsWith(prompts[0]), "the retry prompt is not the first prompt plus the problems");
      assert.match(prompts[1].slice(prompts[0].length), /YOUR PREVIOUS ANSWER BROKE THESE RULES[\s\S]*- 사건 2: 모르는 인물 "nobody"/);
    }
    if (source === "ai") {
      assert.ok(b.script.events.every(e => e.who !== "adjutant"), JSON.stringify(b.script.events));
      // T092: the first white line is the server's "faction, place", not the AI's mood sentence
      assert.match(b.script.scene, /^헬리온 개척단, \S/);
    }
    if (m === "good") {
      // T056: the story the compiler builds reaches the AI: the place, the stakes, the battle's own facts.
      assert.match(lastPrompt, /  - Why here: \S/);
      assert.match(lastPrompt, /  - Why now: Last battle: /);
      assert.match(lastPrompt, /  - If the player wins: .* takes .*regions held/);
      assert.match(lastPrompt, /  - If the player loses: .* keeps /);
      assert.match(lastPrompt, /  - Battle facts the characters know: \S/);
      // Mission 2's type comes from the victory's random turn plan (T056 review): the target only in an assassination.
      if (/Mission type: ASSASSINATION/.test(lastPrompt))
        assert.match(lastPrompt, /  - Battle facts the characters know: .*the enemy commander .* leads them in person/);
      // The scenario lore reaches the AI without compass positions ("북서부 산업 지대" → "산업 지대").
      const lore = lastPrompt.split("--- SCENARIO LORE REFERENCE ---")[1].split("--- MISSION TYPE")[0];
      assert.match(lore, /산업 지대/);
      assert.doesNotMatch(lore, /북서부 산업 지대/);
      assert.doesNotMatch(lastPrompt, /저작자/);
    }
    if (m === "copy-lore") {
      const lore = (lastPrompt.match(/^Region Fixed Lore[^:]*: (.*)$/m) || [])[1] || "";
      assert.match(lore, /요새로, 진입로와 고갯길을 지킵니다/, lore);
      assert.doesNotMatch(lore, COMPASS, lore);
      assert.match(lastPrompt, /never write compass directions/);
    }
  });
}
