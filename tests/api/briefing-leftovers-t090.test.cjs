// T090: small briefing leftovers.
//   - someone in the meeting with the player's title ("정신체 오르쿠스" with the player cerebrate 넥사르): the prompt
//     and the built-in script call the player by name, never by the bare title
//   - position words: "정북 방향", "기지북쪽", "동서 방면" are positions; "(동쪽) 진입로" leaves no empty brackets
//   - the turn plan's texts from the AI lose their map directions, place names keep theirs ("북부 여명 평원")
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
const USER = { "X-User-Id": "t090", "X-AI-Provider": "gemini", "X-AI-Key": "fake-byok-key-T090", "X-AI-Model": "gemini-4-helium" };

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out);
  return out;
}
const position = (...a) => JSON.parse(scxTool("position-text", ...a));

test("someone with the player's title in the meeting: the player is called by name", { skip: !enabled }, () => {
  const samples = JSON.parse(scxTool("briefing-samples", LOCAL_WS)).samples;
  const twins = samples.filter(s => s.scenario === "valkarion_sector" && s.race === "Zerg" && s.cast.some(c => c.name.includes("오르쿠스")));
  assert.ok(twins.length > 0, "no meeting of 넥사르 with 오르쿠스");
  for (const s of twins) {
    assert.match(s.prompt, /holds the player's title "정신체" too, so NEVER call the player by the bare title/, `${s.type}/${s.meeting}`);
    for (const e of s.script.events.filter(e => e.ko)) {
      // every 정신체님 is 정신체 넥사르님
      assert.doesNotMatch(e.ko.replaceAll("정신체 넥사르", ""), /정신체님/, `${s.type}/${s.meeting}: ${e.ko}`);
    }
  }
  // a commander with a 사령관 in the meeting: every 사령관님 is 서 사령관님, the short form (T092; a two-word name finds its form, "하딘 사령관")
  const earth = samples.filter(s => s.scenario === "earth_invasion" && s.race === "Terran" && /holds the player's title "사령관"/.test(s.prompt));
  assert.ok(earth.length > 0);
  for (const s of earth) for (const e of s.script.events.filter(e => e.ko))
    assert.doesNotMatch(e.ko.replaceAll("서 사령관님", ""), /사령관님/, e.ko);
  const taros = samples.find(s => s.scenario === "taros_iv" && s.race === "Terran" && /holds the player's title/.test(s.prompt));
  assert.match(taros.prompt, /like "하딘 사령관/);
  assert.doesNotMatch(taros.prompt, /bare title \("사령관", "사령관"\)/);
  // without a twin nothing changes
  const plain = samples.filter(s => s.scenario === "taros_iv" && s.race === "Zerg");
  assert.ok(plain.length > 0 && plain.every(s => !/holds the player's title/.test(s.prompt)));
});

test("position words: 정북 방향, 기지북쪽, 동서 방면, and no brackets left empty", { skip: !enabled }, () => {
  for (const [text, removed] of [
    ["정북 방향의 고지를 확보하라", "고지를 확보하라"],
    ["적 기지북쪽에 매복이 있다", "적 기지 매복이 있다"],
    ["증원이 동서 방면으로 몰려온다", "증원이 몰려온다"],
    ["(동쪽) 진입로를 막아라", "진입로를 막아라"],
  ]) {
    const r = position(text);
    assert.equal(r.has, true, text);
    assert.equal(r.remove, removed, text);
    assert.doesNotMatch(r.marked, /\(\s*\)/, text);
  }
  // still words, not positions (T067)
  for (const t of ["적 수송대의 이동 방향을 차단하라", "이동방향을 바꾼다", "정동진에서 만난다", "북부 여명 평원을 지켜라"]) {
    const r = position(t, "북부 여명 평원");
    assert.equal(r.has, false, t);
    assert.equal(r.remove, t);
  }
});

// The fake Gemini writes a turn plan with directions in its texts; every other call gets a reply that is no
// mission, so the mission falls back to the built-in one.
let fake, fakePort, proc, B, WS;
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

test("the turn plan's AI texts lose their map directions; place names keep theirs", { skip: !enabled }, async () => {
  fake = http.createServer((req, res) => {
    let body = "";
    req.on("data", d => body += d);
    req.on("end", () => {
      const text = JSON.stringify(JSON.parse(body || "{}"));   // the prompt as text, its Korean unescaped
      let answer = "{\"status\":\"ok\"}";
      if (text.includes("CANDIDATE CITIES")) {
        const cands = [...text.matchAll(/nodeId='([^']+)', name='([^']+)'/g)].map(m => ({ id: m[1], name: m[2] }));
        answer = JSON.stringify({
          worldSituationTitle: "북쪽 전선의 격돌",
          worldSituationSummary: "북부 전선에서 군체가 집결하고 있습니다. 북부 여명 평원은 아직 버티고 있습니다.",
          worldSituationTheme: "zerg",
          isMajorEvent: false,
          missionOffers: cands.map(c => ({
            nodeId: c.id, title: "정북 방향 고지 탈환", missionType: "annihilation", archetypeLabel: "전진 공세", tone: "info",
            overview: `${c.name} 일대에서 적 증원이 동서 방면으로 몰려옵니다. 정북 방향의 고지를 먼저 확보하십시오.`,
            choiceTag: "STANDARD_ADVANCE", diplomacyTargetFactionId: "", diplomacyDelta: 0, diplomacyPreview: "", effectPreview: ""
          }))
        });
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: answer }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }));
    });
  });
  fakePort = await freePort();
  await new Promise(r => fake.listen(fakePort, "127.0.0.1", r));
  WS = path.join(LOCAL_WS, "..", "ws-t090");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ mapsDir: maps, aiProvider: "none" }, null, 2));
  const env = { ...process.env, SCI_GEMINI_BASE_URL: `http://127.0.0.1:${fakePort}` };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-t090.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  try {
    const deadline = Date.now() + 60000;
    for (;;) {
      try { if ((await fetch(B + "/health")).ok) break; } catch { /* starting */ }
      if (Date.now() > deadline) throw new Error("T090 test server did not start");
      await new Promise(r => setTimeout(r, 300));
    }
    const st = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "valkarion_sector", race: "Terran", missionLimit: 10, enableVoice: false } });
    assert.equal(st.status, 200, st.text);
    const r = await call(B, "POST", "/api/generate-turn-plan", { headers: USER, body: { scenarioId: "valkarion_sector" } });
    assert.equal(r.status, 200, r.text);
    const plan = r.json.turnPlan;
    assert.equal(plan.usedAi, true, JSON.stringify(plan).slice(0, 300));
    assert.equal(plan.worldSituationSummary, "전선에서 군체가 집결하고 있습니다. 북부 여명 평원은 아직 버티고 있습니다.");
    const ai = plan.missionOffers.filter(o => o.overview.includes("일대에서 적 증원이"));
    assert.ok(ai.length > 0, JSON.stringify(plan.missionOffers.map(o => o.overview)));
    for (const o of ai) {
      assert.equal(o.overview, `${o.nodeName} 일대에서 적 증원이 몰려옵니다. 고지를 먼저 확보하십시오.`);
      assert.equal(o.title, "고지 탈환");
    }
  } finally {
    if (proc && proc.exitCode === null) { const done = new Promise(r => proc.once("exit", r)); proc.kill(); await done; }
    fake.close();
  }
});
