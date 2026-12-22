// T033: mission briefings that fit the mission type, with enemy leaders speaking and several patterns.
//   - "ScxTool briefing-samples" gives, for every mission type and briefing pattern, the AI prompt and the built-in
//     lines: survival, resource and rescue briefings never order an assault, enemy leaders speak in the enemy
//     patterns, three factions talk in the three-way pattern, 3-6 lines that fit the briefing box
//   - missions the server builds use several patterns over a campaign and pass check-mission (briefing checks)
//   - check-mission reports a portrait that talks without being on screen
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
const DIR = path.join(LOCAL_WS, "..", "briefing");
const USER_ID = "briefingtest";
const USER = { "X-User-Id": USER_ID };

// Words of an assault order; a survival, resource or rescue briefing must not use them.
const ASSAULT = /섬멸|쓸어|박살|궤멸|전멸|초토화|파괴|분쇄|압살|무너뜨리/;
const POSITION = /\{P\d+_CLOCK\}|\d\s*시\s*방향|\(\s*\d{1,2}\s*시\s*\)|o'?clock|(북서|북동|남서|남동)(쪽|방향)/i;
const PATTERNS = ["hq_hero", "intel_order", "enemy_taunt", "intercepted", "three_way"];

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

const plain = s => (s || "").replace(/[\x00-\x1f]/g, "");
// The spoken line inside `<color>Name: <color>"line"`.
const lineOf = s => { const m = /^[^:]+: "(.*)"$/s.exec(plain(s)); return m ? m[1] : plain(s); };

let samples;
test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("briefing-samples");
  assert.equal(r.status, 0, r.out);
  samples = JSON.parse(r.out);
});

test.after(async () => {
  for (const scenarioId of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
});

test("every mission type has built-in briefings in every pattern, 3-6 lines that fit the box", () => {
  const types = new Set(samples.map(s => s.type));
  assert.equal(types.size, 8, [...types].join(", "));
  for (const t of types) for (const p of PATTERNS) assert.ok(samples.some(s => s.type === t && s.pattern === p), `${t} ${p}`);
  for (const s of samples) {
    const speak = s.steps.filter(x => x.action === "speak");
    assert.ok(speak.length >= 3 && speak.length <= 6, `${s.type}/${s.pattern}: ${speak.length} lines`);
    const shown = new Set();
    for (const x of s.steps) {
      if (x.action === "show") shown.add(x.slot);
      if (x.action === "hide") shown.delete(x.slot);
      if (x.action !== "speak") continue;
      assert.ok(shown.has(x.slot), `${s.type}/${s.pattern}: slot ${x.slot} speaks off screen`);
      const line = lineOf(x.subtitle);
      assert.ok(line.length > 0 && line.length <= 95, `${s.type}/${s.pattern}: ${line.length} chars: ${line}`);
      assert.doesNotMatch(line, /[{}]|\((을|를|이|가|은|는|과|와)\)|을\(를\)|이\(가\)/, line);
      assert.doesNotMatch(line, POSITION, line);
      assert.ok(x.voice && x.voice.length <= 160, `${s.type}/${s.pattern}: voice line`);
    }
    // The last line is HQ's order.
    assert.equal(speak[speak.length - 1].speaker, "hq", `${s.type}/${s.pattern}`);
  }
});

test("survival, resource and rescue briefings never order an assault, and the prompt says so", () => {
  for (const s of samples.filter(s => ["survival", "resource_quota", "ally_rescue_defense"].includes(s.type))) {
    for (const x of s.steps.filter(x => x.action === "speak")) assert.doesNotMatch(lineOf(x.subtitle), ASSAULT, `${s.type}/${s.pattern}: ${plain(x.subtitle)}`);
    assert.match(s.prompt, /NEVER order the player to annihilate/, s.type);
  }
  for (const s of samples.filter(s => s.type === "survival")) {
    const all = s.steps.map(x => plain(x.subtitle)).join(" ");
    assert.match(all, /20분/, `${s.pattern}: no hold time`);
    assert.match(s.prompt, /SURVIVAL[\s\S]*hold out for 20 minutes[\s\S]*surrounded/);
  }
  // An annihilation briefing still is one.
  assert.ok(samples.filter(s => s.type === "annihilation").every(s => ASSAULT.test(s.steps.map(x => plain(x.subtitle)).join(" "))));
});

test("resource briefings say why minerals, gas or both are needed, after a setback too", () => {
  const want = { minerals: /미네랄 10,000/, gas: /가스 5,000/, both: /미네랄 10,000과 가스 5,000/ };
  // The first line (HQ's situation report) gives the reason, before the goal is named.
  const reason = { minerals: /^(?!.*가스).*미네랄/, gas: /^(?!.*미네랄).*가스/, both: /미네랄.*가스/ };
  for (const s of samples.filter(s => s.type === "resource_quota")) {
    const all = s.steps.map(x => plain(x.subtitle)).join(" ");
    assert.match(all, want[s.focus], `${s.focus}/${s.pattern}`);
    if (["hq_hero", "intel_order", "three_way"].includes(s.pattern)) assert.match(lineOf(s.steps.find(x => x.action === "speak").subtitle), reason[s.focus], `${s.focus}/${s.pattern}: no reason`);
    assert.match(s.prompt, s.focus === "gas" ? /gather 5,000 vespene gas/ : s.focus === "both" ? /10,000 minerals AND 5,000 vespene gas/ : /gather 10,000 minerals/);
  }
  const first = (focus, setback) => plain(samples.find(s => s.type === "resource_quota" && s.focus === focus && s.setback === setback && s.pattern === "hq_hero").steps.find(x => x.action === "speak").subtitle);
  for (const focus of ["minerals", "gas", "both"]) assert.notEqual(first(focus, true), first(focus, false), focus);
});

test("enemy leaders speak in the enemy patterns, and three factions talk in the three-way pattern", () => {
  for (const s of samples) {
    const speakers = s.steps.filter(x => x.action === "speak").map(x => x.speaker);
    if (["enemy_taunt", "intercepted", "three_way"].includes(s.pattern)) assert.ok(speakers.includes("enemy1"), `${s.type}/${s.pattern}`);
    else assert.ok(!speakers.includes("enemy1"), `${s.type}/${s.pattern}`);
    if (s.pattern === "three_way") {
      assert.ok(speakers.includes("enemy2"), `${s.type}: no second enemy`);
      assert.ok(s.steps.some(x => x.action === "show" && x.slot === 3));
      assert.match(s.prompt, s.relation === "allied" ? /are allied in this battle/ : /are hostile to each other/);
    }
    // Enemy portraits are not the player's.
    for (const x of s.steps.filter(x => x.action === "speak" && /^enemy/.test(x.speaker))) assert.ok(x.slot === 2 || x.slot === 3);
  }
  const allied = samples.find(s => s.pattern === "three_way" && s.relation === "allied").steps.map(x => plain(x.subtitle)).join(" ");
  const hostile = samples.find(s => s.pattern === "three_way" && s.relation === "hostile").steps.map(x => plain(x.subtitle)).join(" ");
  assert.notEqual(allied, hostile);
  // A faction that never negotiates gets no truce talk.
  assert.ok(samples.filter(s => s.setback).every(s => /never negotiates/.test(s.prompt)));
});

// ---- missions the server builds ----

function chkOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  const r = scxTool("dump-chk", scx, out);
  assert.equal(r.status, 0, r.out);
  const b = fs.readFileSync(out);
  fs.rmSync(out);
  return b;
}

function sections(b) {
  const out = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    out[name] = { start: p + 8, data: b.subarray(p + 8, p + 8 + size) };
    p += 8 + size;
  }
  return out;
}

function briefingLines(scx) {
  const s = sections(chkOf(scx));
  const strx = s["STRx"].data, mbrf = s["MBRF"].data, utf8 = new TextDecoder("utf-8");
  const str = id => { const off = strx.readUInt32LE(id * 4), end = strx.indexOf(0, off); return utf8.decode(strx.subarray(off, end < 0 ? strx.length : end)); };
  const out = [];
  for (let i = 0; i < 64; i++) {
    const a = 320 + i * 32;
    if (mbrf.readUInt8(a + 26) === 3) out.push(plain(str(mbrf.readUInt32LE(a + 4))));
  }
  return out;
}

async function download(json, name) {
  const dl = await call(B, "GET", json.downloadUrl, { headers: USER, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return scx;
}

async function start(scenarioId, race) {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function winAndNext(scenarioId, extra = {}) {
  const qs = new URLSearchParams({ scenarioId, debugWin: "true", missionLimit: "10" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(w.status, 200, w.text);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
  if (st.json.worldState.endingReached) return null;
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId, nodeId: st.json.worldState.selectedNodeId, missionLimit: 10, enableVoice: false, ...extra } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

function specPattern(scenarioId, file) {
  const found = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name === file && f.includes(USER_ID) && f.includes(scenarioId)) found.push(f); } };
  walk(path.join(LOCAL_WS, "campaign"));
  assert.equal(found.length, 1, `${file}: ${found}`);
  return JSON.parse(fs.readFileSync(found[0], "utf8")).briefing;
}

test("a campaign's missions use several briefing patterns and pass check-mission", async () => {
  const patterns = [];
  const first = await start("taros_iv", "Terran");
  const scx1 = await download(first, "m1.scx");
  assert.equal(scxTool("check-mission", scx1).status, 0);
  patterns.push(specPattern("taros_iv", "EP01_M01_Terran.json").openingPattern);
  for (let n = 2; n <= 5; n++) {
    const next = await winAndNext("taros_iv");
    if (!next) break;
    const scx = await download(next, `m${n}.scx`);
    const check = scxTool("check-mission", scx);
    assert.equal(check.status, 0, check.out);
    const lines = briefingLines(scx);
    assert.ok(lines.length >= 3 && lines.length <= 6, lines.join(" | "));
    patterns.push(specPattern("taros_iv", `EP02_M0${n}_Terran.json`).openingPattern);
  }
  assert.ok(patterns.every(p => PATTERNS.includes(p)), patterns.join(", "));
  assert.ok(new Set(patterns).size >= 3, `patterns: ${patterns.join(", ")}`);
});

test("a survival mission's briefing holds out instead of attacking, and an enemy leader can taunt", async () => {
  await start("earth_invasion", "Terran");
  const built = await winAndNext("earth_invasion", { debugMissionType: "survival", debugBriefingPattern: "enemy_taunt" });
  const scx = await download(built, "survival.scx");
  assert.equal(scxTool("check-mission", scx).status, 0);
  const lines = briefingLines(scx);
  assert.equal(lines.length, 4, lines.join(" | "));
  for (const l of lines) assert.doesNotMatch(l, ASSAULT, l);
  assert.match(lines.join(" "), /20분/);
  // The first speaker is a leader of the enemy faction, from scenario.json.
  const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "earth_invasion", "scenario.json"), "utf8"));
  const leaders = scenario.factions.filter(f => f.race !== "Terran").flatMap(f => f.leader.split("/").map(x => x.trim()));
  assert.ok(leaders.some(n => lines[0].startsWith(n + ":")), `${lines[0]} / ${leaders}`);
});

test("a three-way mission's briefing has both enemy leaders talking", async () => {
  await start("taros_iv", "Protoss");
  const built = await winAndNext("taros_iv", { debugMissionType: "three_way_choice", debugBriefingPattern: "three_way" });
  const scx = await download(built, "threeway.scx");
  assert.equal(scxTool("check-mission", scx).status, 0);
  const lines = briefingLines(scx);
  assert.equal(lines.length, 6, lines.join(" | "));
  const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "taros_iv", "scenario.json"), "utf8"));
  const speakers = lines.map(l => l.split(":")[0]);
  for (const race of ["Zerg", "Terran"]) {
    const names = scenario.factions.filter(f => f.race === race).flatMap(f => f.leader.split("/").map(x => x.trim()));
    assert.ok(speakers.some(s => names.includes(s)), `no ${race} leader among ${speakers}`);
  }
});

test("check-mission reports a portrait that talks without being on screen", () => {
  const good = path.join(DIR, "survival.scx");
  const bad = path.join(DIR, "no-portrait.scx");
  const buf = fs.readFileSync(good);
  const mbrf = sections(chkOf(good))["MBRF"].data;
  const at = buf.indexOf(mbrf);
  assert.ok(at > 0, "MBRF not stored as is");
  let changed = 0;
  for (let i = 0; i < 64; i++) {
    const a = at + 320 + i * 32;
    if (buf.readUInt8(a + 26) === 5) { buf.writeUInt8(1, a + 26); changed++; } // show portrait -> wait
  }
  assert.ok(changed > 0);
  fs.writeFileSync(bad, buf);
  const r = scxTool("check-mission", bad);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /화면에 없는 초상화/);
});
