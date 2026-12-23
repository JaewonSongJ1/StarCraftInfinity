// T039: mission briefings as a video conference (T033's types and patterns absorbed); T056: the order of the
// conversation is the AI's, only the rules below hold, and a scenario may meet in person (no call words).
//   - "ScxTool briefing-samples" gives, for every scenario, race, mission type and meeting type, the AI prompt part,
//     the built-in script and the briefing steps: nobody speaks off screen, at most four on screen, enemies leave
//     before the goal, the script ends with the goal and everyone leaves, lines fit the box, no base positions,
//     survival/resource/rescue never order an assault
//   - "ScxTool check-conference-script" catches scripts (as the AI sends them) that break those rules
//   - missions the server builds use several meeting types over a campaign and pass check-mission (briefing checks)
//   - check-mission reports a portrait that talks without being on screen, or one left on screen at the end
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

// Words of an assault order; a survival, resource or rescue briefing must not use them (outside enemy lines).
const ASSAULT = /섬멸|쓸어|박살|궤멸|전멸|초토화|파괴|분쇄|압살|무너뜨리/;
const POSITION = /\{P\d+_CLOCK\}|\d\s*시\s*방향|\(\s*\d{1,2}\s*시\s*\)|o'?clock|(북서|북동|남서|남동)(쪽|방향)/i;
const MEETINGS = ["superior_order", "ally_proposal", "enemy_taunt", "intercepted", "three_way"];
const TYPES = ["annihilation", "survival", "resource_quota", "ally_rescue_defense", "timed_raid", "assassination", "three_way_choice", "commando"];
const SCENARIOS = ["taros_iv", "valkarion_sector", "three_kingdoms", "earth_invasion"];
// Words of calls and devices: never in a meeting in person (T056, the Three Kingdoms).
const CALL_WORDS = /통신|연결|채널|화상|교신|무전|송신|수신|신호|회선/;
const END_LINE = s => s.medium === "in_person" ? "회의를 마쳤습니다." : "화상 회의가 종료되었습니다.";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

const plain = s => (s || "").replace(/[\x00-\x1f]/g, "");
// The spoken line inside `<color>Name: <color>line`.
const lineOf = s => { const m = /^[^:]+: (.*)$/s.exec(plain(s)); return m ? m[1] : plain(s); };

let all, samples;
test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("briefing-samples", LOCAL_WS);
  assert.equal(r.status, 0, r.out);
  all = JSON.parse(r.out);
  samples = all.samples;
});

test.after(async () => {
  for (const scenarioId of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
});

const id = s => `${s.scenario}/${s.race}/${s.type}${s.focus ? ":" + s.focus : ""}/${s.meeting}`;
const sideOf = (s, who) => (s.cast.find(c => c.id === who) || {}).side;

/** The conference rules, checked again here from the script alone (not trusting ConferenceDirector.Check). */
function scriptProblems(s, script) {
  const out = [];
  const ev = script.events;
  const present = new Set();
  let lastObjective = -1, speech = 0;
  ev.forEach((e, i) => { if (e.objective) lastObjective = i; });
  ev.forEach((e, i) => {
    const side = sideOf(s, e.who);
    if (!side) out.push(`unknown ${e.who}`);
    if (e.type === "enter") {
      if (present.has(e.who)) out.push(`${e.who} enters twice`);
      present.add(e.who);
      if (present.size > 4) out.push("more than four on screen");
    } else if (e.type === "leave") {
      if (!present.has(e.who)) out.push(`${e.who} leaves without being there`);
      present.delete(e.who);
    } else {
      speech++;
      if (!present.has(e.who)) out.push(`${e.who} speaks off screen`);
      if (s.medium === "in_person" && CALL_WORDS.test(e.ko)) out.push(`call words in person: ${e.ko}`);
      if (!e.ko || e.ko.length > 250) out.push(`${e.ko?.length} chars`);
      if (POSITION.test(e.ko)) out.push(`position: ${e.ko}`);
      if (e.objective) {
        if (side === "enemy") out.push("an enemy tells the goal");
        if ([...present].some(w => sideOf(s, w) === "enemy")) out.push("goal told with an enemy present");
      }
      if (i > lastObjective) out.push("a line after the last goal");
      if (["survival", "resource_quota", "ally_rescue_defense"].includes(s.type) && side !== "enemy" && ASSAULT.test(e.ko)) out.push(`assault: ${e.ko}`);
    }
  });
  if (lastObjective < 0) out.push("no goal");
  if (present.size) out.push(`still on screen: ${[...present]}`);
  if (speech > 12) out.push(`${speech} lines`);   // T075: at most 20; T086: 12
  return out;
}

test("every scenario and race has built-in conferences of every meeting type for every mission type", () => {
  for (const sc of SCENARIOS) {
    const races = new Set(samples.filter(s => s.scenario === sc).map(s => s.race));
    assert.equal(races.size, 3, `${sc}: ${[...races]}`);
    for (const race of races) for (const m of MEETINGS) assert.ok(samples.some(s => s.scenario === sc && s.race === race && s.meeting === m), `${sc}/${race}/${m}`);
  }
  for (const t of TYPES) assert.ok(samples.some(s => s.type === t), t);
  for (const s of samples) {
    assert.deepEqual(s.problems, [], id(s));
    assert.ok(s.cast.length <= 4, `${id(s)}: ${s.cast.length} in the conference`);
  }
});

test("built-in scripts keep the conference rules", () => {
  for (const s of samples) {
    assert.deepEqual(scriptProblems(s, s.script), [], id(s));
    assert.ok(s.script.scene.length > 0 && s.script.scene.length <= 95, `${id(s)}: scene`);
    assert.ok(s.actions <= 64, `${id(s)}: ${s.actions} actions`);
  }
});

function stepProblems(steps) {
  const out = [];
  const shown = new Map();
  for (const x of steps) {
    if (x.action === "show") {
      if (x.slot < 0 || x.slot > 3) out.push(`slot ${x.slot}`);
      if (shown.has(x.slot)) out.push(`slot ${x.slot} taken`);
      shown.set(x.slot, x.speaker);
    }
    if (x.action === "hide") { if (!shown.has(x.slot)) out.push(`hide ${x.slot}`); shown.delete(x.slot); }
    if (x.action === "narrate" && plain(x.subtitle).length > 95) out.push(`narrate: ${x.subtitle}`);
    if (x.action !== "speak") continue;
    if (!shown.has(x.slot)) out.push(`slot ${x.slot} speaks off screen`);
    const line = lineOf(x.subtitle);
    if (!(line.length > 0 && line.length <= 250)) out.push(`${line.length} chars: ${line}`);
  }
  if (shown.size) out.push(`left on screen: ${[...shown.keys()]}`);
  return out;
}

test("briefing steps: portraits shown before they talk, one per slot, all hidden at the end, lines fit the box", () => {
  for (const s of samples) {
    assert.deepEqual(stepProblems(s.steps), [], id(s));
    const speak = s.steps.filter(x => x.action === "speak");
    assert.ok(speak.length >= 3, id(s));
    for (const x of speak) {
      assert.doesNotMatch(lineOf(x.subtitle), /[{}]|\((을|를|이|가|은|는|과|와)\)|을\(를\)|이\(가\)/, x.subtitle);
      if (!x.continued) assert.ok(x.voice && x.voice.length <= 160, `${id(s)}: voice line`);
    }
    // The adjutant sits in slot 0; the last step closes the conference.
    assert.equal(s.steps.find(x => x.action === "show").slot, 0);
    assert.equal(plain(s.steps[s.steps.length - 1].subtitle), END_LINE(s));
  }
});

// ---- scripts as the AI sends them ----

function checkScript(s, script) {
  const f = path.join(DIR, `script-${process.hrtime.bigint()}.json`);
  fs.writeFileSync(f, JSON.stringify(script));
  const r = scxTool("check-conference-script", LOCAL_WS, s.scenario, s.faction, s.type, s.focus || "-", s.meeting, s.relation, f);
  assert.equal(r.status, 0, r.out);
  return JSON.parse(r.out);
}

const find = (sc, race, type, meeting) => samples.find(s => s.scenario === sc && s.race === race && s.type === type && s.meeting === meeting);
const copy = s => JSON.parse(JSON.stringify(s.script));

// T086: the transmission box scrolls, so a speaker's turn is one line of up to 250 characters, and one speaker's
// lines in a row become one transmission (not a notice or the goal line).
test("a speaker's lines in a row are one transmission of up to 250 characters; a longer line is refused", () => {
  const s = find("taros_iv", "Terran", "survival", "enemy_taunt");
  const script = copy(s);
  const at = script.events.findIndex(e => e.type === "say" && sideOf(s, e.who) === "enemy");
  const say = script.events[at];
  const first = "가".repeat(55) + ". " + "나".repeat(60) + ".", second = "다".repeat(40) + "!";
  say.ko = first;
  script.events.splice(at + 1, 0, { type: "say", who: say.who, ko: second, en: "More." });
  const ok = checkScript(s, script);
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(stepProblems(ok.steps), []);
  const parts = ok.steps.filter(x => x.action === "speak" && /[가나다]{40}/.test(x.subtitle));
  assert.equal(parts.length, 1, JSON.stringify(parts));
  assert.equal(parts[0].continued, false);
  assert.equal(lineOf(parts[0].subtitle), `${first} ${second}`);
  say.ko = "라".repeat(260);
  script.events.splice(at + 1, 1);
  assert.ok(checkScript(s, script).problems.some(p => /250/.test(p)));
});

test("check-conference-script passes the built-in scripts and catches each broken rule, each by its own message", () => {
  const taunt = find("taros_iv", "Terran", "survival", "enemy_taunt");
  const order = find("earth_invasion", "Zerg", "annihilation", "superior_order");
  for (const s of [taunt, order]) assert.deepEqual(checkScript(s, s.script).problems, [], id(s));
  const enemy = taunt.cast.find(c => c.side === "enemy").id;
  const adj = taunt.cast.find(c => c.side === "adjutant").id;
  const goal = s => s.events.find(e => e.objective);
  const long = k => `${taunt.playerAddress}, ${"버텨야 합니다 ".repeat(9).trim()}. ${"원군이 옵니다 ".repeat(9).trim()} ${k}.`;
  // [sample, mutation, the message Check must give for it]
  const cases = {
    "speaks before entering": [taunt, s => { const i = s.events.findIndex(e => e.type === "enter" && e.who === enemy); s.events.splice(i, 0, { type: "say", who: enemy, ko: "미리 말한다.", en: "x" }); }, /들어오지 않은/],
    "speaks after leaving": [taunt, s => { const i = s.events.findIndex(e => e.type === "leave" && e.who === enemy); s.events.splice(i + 1, 0, { type: "say", who: enemy, ko: "아직 안 끝났다.", en: "x" }); }, /들어오지 않은/],
    "goal with an enemy present": [taunt, s => { const i = s.events.findIndex(e => e.type === "leave" && e.who === enemy); const [l] = s.events.splice(i, 1); s.events.splice(s.events.length - 1, 0, l); }, /적이 있는데 목표/],
    "nobody leaves": [taunt, s => { s.events = s.events.filter(e => e.type !== "leave"); }, /끝까지 남은/],
    "clock position": [taunt, s => { goal(s).ko = "적 기지는 5시 방향에 있습니다. 20분 동안 버티십시오."; }, /위치 표현/],
    "compass side": [taunt, s => { goal(s).ko = "적은 북쪽 고원 끝에 있습니다. 20분 동안 버티십시오."; }, /위치 표현/],
    // A compass side without 쪽/방향 (T056) outside a place name.
    "bare compass side": [taunt, s => { goal(s).ko = "적은 북부 능선에 진을 쳤습니다. 20분 동안 버티십시오."; }, /위치 표현/],
    "assault in survival": [taunt, s => { goal(s).ko = "적을 섬멸하십시오. 20분 동안 버티십시오."; }, /섬멸 지시/],
    "assault in survival, spaced": [taunt, s => { goal(s).ko = "적을 쓸어 버리십시오. 20분 동안 버티십시오."; }, /섬멸 지시/],
    "assault in survival, all of them": [taunt, s => { goal(s).ko = "적을 전부 처치하십시오. 20분 동안 버티십시오."; }, /섬멸 지시/],
    "an enemy tells the goal": [taunt, s => { s.events.find(e => e.type === "say" && e.who === enemy).objective = true; }, /적이 목표를 말함/],
    "no goal": [taunt, s => { for (const e of s.events) e.objective = false; }, /목표 대사 없음/],
    "unknown speaker": [taunt, s => { s.events.find(e => e.type === "say" && e.who === enemy).who = "someone_else"; }, /모르는 인물/],
    "enters twice": [taunt, s => { const i = s.events.findIndex(e => e.type === "enter" && e.who === enemy); s.events.splice(i + 1, 0, { type: "enter", who: enemy }); }, /이미 들어와/],
    // notices, which are not joined like one speaker's say lines (T086)
    "too many lines": [taunt, s => { const i = s.events.findIndex(e => e.objective); for (let k = 0; k < 30; k++) s.events.splice(i, 0, { type: "notice", who: adj, ko: "버텨야 합니다.", en: "Hold." }); }, /대사 \d+줄/],
    "a guest says nothing": [taunt, s => { s.events = s.events.filter(e => !(e.type === "say" && e.who === enemy)); }, /말하지 않음/],
  };
  for (const [name, [sample, mutate, want]] of Object.entries(cases)) {
    const script = copy(sample);
    mutate(script);
    const problems = checkScript(sample, script).problems;
    assert.ok(problems.some(p => want.test(p)), `${name}: ${JSON.stringify(problems)}`);
  }
  // T086: the most lines (12), each a long turn, stay within one trigger's 64 actions (T039 review, T056 one action
  // a line). Notices, so they are not joined. The action check stays in the checker as a guard.
  const full = copy(taunt);
  const i = full.events.findIndex(e => e.objective);
  const speech = () => full.events.filter(e => e.type === "say" || e.type === "notice").length;
  for (let k = 0; speech() < 12; k++) full.events.splice(i, 0, { type: "notice", who: adj, ko: long(k), en: "Hold." });
  for (const e of full.events) if (e.ko && e.type === "say" && e.who === adj) e.ko = e.objective ? long("20분") : long("x");
  assert.equal(speech(), 12);
  assert.deepEqual(checkScript(taunt, full).problems, []);
});

test("check-conference-script tidies what the AI writes: names in front, colour codes, the adjutant's role for its id", () => {
  const order = find("earth_invasion", "Zerg", "annihilation", "superior_order");
  const adj = order.cast.find(c => c.side === "adjutant").id;
  const named = copy(order);
  const say = named.events.find(e => e.type === "say" && e.who !== adj);
  const name = order.cast.find(c => c.id === say.who).name;
  const original = say.ko;
  say.ko = `${name} : ${original}`;                       // "이름 : 대사", spaced
  const goalLine = named.events.find(e => e.objective);
  const goalText = goalLine.ko;
  goalLine.ko = `\u0007${goalText.slice(0, 5)}<4>${goalText.slice(5)}`;   // a colour code inside the line
  for (const e of named.events) if (e.who === adj) e.who = "adjutant";   // the role for the id (real AI, T039)
  // Lines after the last goal are dropped (only leaves stay).
  named.events.splice(named.events.findLastIndex(e => e.objective) + 1, 0, { type: "say", who: adj, ko: "덧붙이자면...", en: "x" });
  const tidy = checkScript(order, named);
  assert.deepEqual(tidy.problems, []);
  assert.ok(tidy.script.events.some(e => e.ko === original), JSON.stringify(tidy.script.events));
  assert.ok(tidy.script.events.some(e => e.ko === goalText), JSON.stringify(tidy.script.events));
  assert.ok(tidy.script.events.every(e => e.who !== "adjutant"));
  assert.ok(!tidy.script.events.some(e => e.ko === "덧붙이자면..."));
});

test("an assassination target speaks for its side in the enemy meetings", () => {
  const ass = samples.filter(s => s.type === "assassination" && ["enemy_taunt", "intercepted"].includes(s.meeting));
  assert.ok(ass.length > 0);
  for (const s of ass) {
    assert.ok(s.cast.some(c => c.id === "target" && c.side === "enemy"), id(s));
    assert.ok(s.script.events.some(e => e.type === "say" && e.who === "target"), `${id(s)}: the target says nothing`);
  }
});

test("an adjutant who outranks the player speaks down to the player in the built-in script", () => {
  const polite = /습니다|십시오|습니까/;
  // taros_iv Terran: the adjutant is the player's superior; Zerg: a subordinate.
  for (const s of samples.filter(s => s.scenario === "taros_iv")) {
    const adj = s.cast.find(c => c.side === "adjutant").id;
    const lines = s.script.events.filter(e => e.ko && e.who === adj).map(e => e.ko);
    if (s.race === "Terran") for (const l of lines) assert.doesNotMatch(l, polite, `${id(s)}: ${l}`);
    if (s.race === "Zerg") assert.ok(lines.some(l => polite.test(l)), `${id(s)}: ${lines}`);
  }
});

test("the AI prompt names the cast, the rules and the script format", () => {
  assert.match(all.systemPrompt, /"events"/);
  assert.match(all.systemPrompt, /"objective": true/);
  assert.doesNotMatch(all.systemPrompt, /briefingLinesKo/);
  for (const s of samples) {
    for (const c of s.cast) assert.ok(s.prompt.includes(`"${c.id}"`), `${id(s)}: ${c.id}`);
    assert.ok(s.prompt.includes(`"${s.playerAddress}"`), id(s));
    assert.match(s.prompt, /While an enemy is present, never tell the mission goal or the plan/);
    assert.match(s.prompt, /Never say where anything is on the map/);
    assert.match(s.prompt, /STORY OF THIS MISSION[\s\S]*Why here: [\s\S]*If the player loses: /);
    assert.match(s.prompt, /PURPOSE OF THIS MEETING: /);
    assert.match(s.prompt, /These are only EXAMPLES/);
    assert.match(s.prompt, /Write AT LEAST 8 and at most 11 say\/notice events/);
    assert.match(s.prompt, /ALL LINES TOGETHER are 400 to 550 Korean characters/);   // T086: fewer lines, not longer ones
    assert.match(s.prompt, /ONE LINE IS ONE TURN/);
    if (s.medium === "in_person") assert.match(s.prompt, /MEETING IN PERSON[\s\S]*never 통신, 연결, 채널, 화상/, id(s));
    else assert.doesNotMatch(s.prompt, /MEETING IN PERSON/, id(s));
  }
});

test("survival, resource and rescue conferences never order an assault, and the prompt says so", () => {
  for (const s of samples.filter(s => ["survival", "resource_quota", "ally_rescue_defense"].includes(s.type))) {
    assert.match(s.prompt, /NEVER order the player to annihilate/, id(s));
  }
  for (const s of samples.filter(s => s.type === "survival")) {
    assert.match(s.script.events.filter(e => e.objective).map(e => e.ko).join(" "), /20분/, `${id(s)}: no hold time in the goal`);
    assert.match(s.prompt, /SURVIVAL[\s\S]*hold out for 20 minutes[\s\S]*surrounded/);
  }
  // An annihilation briefing still is one.
  for (const s of samples.filter(s => s.type === "annihilation")) assert.match(s.script.events.filter(e => e.objective).map(e => e.ko).join(" "), ASSAULT, id(s));
});

test("resource conferences say how much of what is needed", () => {
  const want = { minerals: /미네랄 10,000/, gas: /가스 5,000/, both: /미네랄 10,000과 가스 5,000/ };
  for (const s of samples.filter(s => s.type === "resource_quota")) {
    assert.match(s.script.events.map(e => e.ko || "").join(" "), want[s.focus], id(s));
    assert.match(s.prompt, s.focus === "gas" ? /gather 5,000 vespene gas/ : s.focus === "both" ? /10,000 minerals AND 5,000 vespene gas/ : /gather 10,000 minerals/);
  }
});

test("enemies talk in the enemy meetings, three factions in the three-way, allies in the others", () => {
  for (const s of samples) {
    const sides = s.script.events.filter(e => e.type === "say").map(e => sideOf(s, e.who));
    if (["enemy_taunt", "intercepted", "three_way"].includes(s.meeting)) assert.ok(sides.includes("enemy"), id(s));
    else assert.ok(!sides.includes("enemy") && sides.includes("ally"), id(s));
    if (s.meeting === "ally_proposal") assert.equal(s.cast.filter(c => c.side === "ally").length, 2, id(s));
    if (s.meeting === "three_way") {
      const factions = new Set(s.script.events.filter(e => e.type === "say" && sideOf(s, e.who) === "enemy").map(e => s.cast.find(c => c.id === e.who).factionId));
      assert.equal(factions.size, 2, `${id(s)}: enemy factions ${[...factions]}`);
      assert.match(s.prompt, s.relation === "allied" ? /are ALLIED this time: .*They never deny or question that they fight together/ : /are hostile to each other/);
    }
    const notice = s.script.events.find(e => e.type === "notice").ko;
    if (s.medium === "in_person") {
      // In person (T056): visitors come, a spy reports; no call at all.
      if (s.meeting === "intercepted") assert.match(notice, /엿들은|밀서/, id(s));
      else assert.match(notice, /찾아왔|와 있/, id(s));
      for (const e of s.script.events.filter(e => e.ko)) assert.doesNotMatch(e.ko, CALL_WORDS, `${id(s)}: ${e.ko}`);
    } else if (s.meeting === "intercepted") assert.match(notice, /가로챘/, id(s));
    else assert.match(notice, /통신이 들어왔(습니)?다/, id(s));
  }
  const text = (relation) => samples.find(s => s.meeting === "three_way" && s.relation === relation).script.events.map(e => e.ko || "").join(" ");
  assert.notEqual(text("allied"), text("hostile"));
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
    if ([3, 8].includes(mbrf.readUInt8(a + 26))) out.push(plain(str(mbrf.readUInt32LE(a + 4))));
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

// The saved spec's briefing, read from this account's own folder only (another test's reset may remove folders, T035).
function specBriefing(scenarioId, file) {
  const f = path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", scenarioId, "generated_specs", file);
  assert.ok(fs.existsSync(f), `${file} not at ${f}`);
  return JSON.parse(fs.readFileSync(f, "utf8")).briefing;
}

const castNames = (scenarioId, factionPred) => {
  const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", scenarioId, "scenario.json"), "utf8"));
  return Object.entries(scenario.briefingCast.factionMembers)
    .filter(([fid]) => factionPred(scenario.factions.find(f => f.id === fid)))
    .flatMap(([, ms]) => ms.map(m => m.name));
};

test("a campaign's missions use several meeting types and pass check-mission", async () => {
  const meetings = [];
  const first = await start("taros_iv", "Terran");
  const scx1 = await download(first, "m1.scx");
  assert.equal(scxTool("check-mission", scx1).status, 0);
  meetings.push(specBriefing("taros_iv", "EP01_M01_Terran.json").openingPattern);
  for (let n = 2; n <= 5; n++) {
    const next = await winAndNext("taros_iv");
    if (!next) break;
    const scx = await download(next, `m${n}.scx`);
    const check = scxTool("check-mission", scx);
    assert.equal(check.status, 0, check.out);
    const lines = briefingLines(scx);
    assert.ok(lines.length >= 5 && lines.length <= 62, lines.join(" | "));
    assert.equal(lines[lines.length - 1], "화상 회의가 종료되었습니다.");
    const b = specBriefing("taros_iv", `EP02_M0${n}_Terran.json`);
    meetings.push(b.openingPattern);
    assert.equal(b.script.meetingType, b.openingPattern);
    assert.equal(b.script.source, "builtin");   // no AI key in tests
  }
  assert.ok(meetings.every(p => MEETINGS.includes(p)), meetings.join(", "));
  assert.ok(new Set(meetings).size >= 3, `meetings: ${meetings.join(", ")}`);
});

test("a survival mission's conference holds out instead of attacking, with an enemy taunting first", async () => {
  await start("earth_invasion", "Terran");
  const built = await winAndNext("earth_invasion", { debugMissionType: "survival", debugBriefingPattern: "enemy_taunt" });
  const scx = await download(built, "survival.scx");
  assert.equal(scxTool("check-mission", scx).status, 0);
  const lines = briefingLines(scx);
  const enemies = castNames("earth_invasion", f => f.race !== "Terran");
  const speakers = lines.map(l => l.split(":")[0]);
  const lastEnemy = speakers.map(s => enemies.includes(s)).lastIndexOf(true);
  assert.ok(lastEnemy > 0, `no enemy among ${speakers}`);
  for (const [i, l] of lines.entries()) if (!enemies.includes(speakers[i])) assert.doesNotMatch(l, ASSAULT, l);
  // The goal (20 minutes) comes after the enemy has gone.
  assert.ok(lines.slice(lastEnemy + 1).some(l => /20분/.test(l)), lines.join(" | "));
  assert.equal(specBriefing("earth_invasion", "EP02_M02_Terran.json").openingPattern, "enemy_taunt");
});

// T090: the third samples' tool picked the enemy by size, so its overview and story named another enemy. The real
// mission path names one enemy everywhere: the enemy who taunts is of the faction the objectives tell to destroy.
test("the enemy in the conference is the enemy of the mission's objectives", async () => {
  const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "taros_iv", "scenario.json"), "utf8"));
  const factionOf = id => scenario.factions.find(f => (scenario.briefingCast.factionMembers[f.id] || []).some(m => m.id === id));
  await start("taros_iv", "Terran");
  for (let n = 2; n <= 3; n++) {
    const built = await winAndNext("taros_iv", { debugMissionType: "annihilation", debugBriefingPattern: "enemy_taunt" });
    if (!built) break;
    const spec = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", "taros_iv", "generated_specs", `EP02_M0${n}_Terran.json`), "utf8"));
    assert.equal(spec.briefing.openingPattern, "enemy_taunt");
    const enemyIds = new Set(spec.briefing.script.events.filter(e => e.type === "say").map(e => e.who).filter(id => factionOf(id) && factionOf(id).race !== "Terran"));
    assert.ok(enemyIds.size > 0, JSON.stringify(spec.briefing.script.events));
    for (const id of enemyIds) {
      const fac = factionOf(id);
      assert.ok(spec.objectives.some(o => o.includes(fac.name)), `${id} of ${fac.name}, objectives: ${spec.objectives.join(" / ")}`);
    }
  }
});

test("a three-way mission's conference has both enemy factions talking", async () => {
  await start("taros_iv", "Protoss");
  const built = await winAndNext("taros_iv", { debugMissionType: "three_way_choice", debugBriefingPattern: "three_way" });
  const scx = await download(built, "threeway.scx");
  assert.equal(scxTool("check-mission", scx).status, 0);
  const speakers = briefingLines(scx).map(l => l.split(":")[0]);
  for (const race of ["Zerg", "Terran"]) {
    const names = castNames("taros_iv", f => f.race === race);
    assert.ok(speakers.some(s => names.includes(s)), `no ${race} speaker among ${speakers}`);
  }
});

function mutateMbrf(good, bad, from, to) {
  const buf = fs.readFileSync(good);
  const mbrf = sections(chkOf(good))["MBRF"].data;
  const at = buf.indexOf(mbrf);
  assert.ok(at > 0, "MBRF not stored as is");
  let n = 0;
  for (let i = 0; i < 64; i++) { const a = at + 320 + i * 32; if (buf.readUInt8(a + 26) === from) { buf.writeUInt8(to, a + 26); n++; } }
  assert.ok(n > 0);
  fs.writeFileSync(bad, buf);
  return scxTool("check-mission", bad);
}

// T090: a line held shorter than its reading time is caught (a checker with the T083 rule turned off passes it),
// and every transmission keeps flags 4, "always display" (see ChkDocument.BriefingTransmission).
test("check-mission reports a line held shorter than its reading time; transmissions always display their text", () => {
  const good = path.join(DIR, "survival.scx");
  const buf = fs.readFileSync(good);
  const mbrf = sections(chkOf(good))["MBRF"].data;
  const at = buf.indexOf(mbrf);
  assert.ok(at > 0, "MBRF not stored as is");
  let n = 0;
  for (let i = 0; i < 64; i++) {
    const a = at + 320 + i * 32;
    if (buf.readUInt8(a + 26) !== 8) continue;
    assert.equal(buf.readUInt8(a + 28), 4, "transmission flags");
    buf.writeUInt32LE(500, a + 12);   // half a second: shorter than any line's reading time (3 s at least)
    n++;
  }
  assert.ok(n > 0, "no transmission");
  const bad = path.join(DIR, "short-lines.scx");
  fs.writeFileSync(bad, buf);
  const r = scxTool("check-mission", bad);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /읽을 시간이 모자란 대사 500ms/);
  assert.equal(scxTool("check-mission", good).status, 0);
});

test("check-mission reports a portrait that talks off screen, or stays on screen at the end", () => {
  const good = path.join(DIR, "survival.scx");
  let r = mutateMbrf(good, path.join(DIR, "no-portrait.scx"), 5, 1);   // show portrait -> wait
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /화면에 없는 초상화/);
  r = mutateMbrf(good, path.join(DIR, "no-hide.scx"), 6, 1);           // hide portrait -> wait
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /끝날 때 초상화/);
});

// T105: the server mends what it safely can before the check, so one misplaced line no longer costs the AI's script.
test("repair-conference-script: a speaker who never entered enters just before the line; extra enters and leaves go", () => {
  const s = find("taros_iv", "Terran", "survival", "enemy_taunt");
  const enemy = s.cast.find(c => c.side === "enemy").id;
  const script = copy(s);
  const at = script.events.findIndex(e => e.type === "enter" && e.who === enemy);
  script.events.splice(at, 1);                                                  // the enemy speaks without entering
  const firstLine = script.events.findIndex(e => e.who === enemy);
  script.events.splice(firstLine, 0, { type: "leave", who: enemy });            // and leaves before it was there
  const plainCheck = checkScript(s, script);
  assert.ok(plainCheck.problems.some(p => /들어오지 않은/.test(p)), JSON.stringify(plainCheck.problems));

  const f = path.join(DIR, `repair-${process.hrtime.bigint()}.json`);
  fs.writeFileSync(f, JSON.stringify(script));
  const r = scxTool("repair-conference-script", LOCAL_WS, s.scenario, s.faction, s.type, s.focus || "-", s.meeting, s.relation, f);
  assert.equal(r.status, 0, r.out);
  const got = JSON.parse(r.out);
  assert.deepEqual(got.problems, []);
  assert.equal(got.fixes.length, 2, JSON.stringify(got.fixes));
  assert.match(got.fixes[0], /^없는 .+의 나감을 뺌$/);
  assert.match(got.fixes[1], /^들어오지 않은 .+이\(가\) 말하기 전에 들어옴을 넣음$/);
  const i = got.script.events.findIndex(e => e.who === enemy);
  assert.equal(got.script.events[i].type, "enter");
  assert.equal(got.script.events[i + 1].type, "say");
  assert.deepEqual(stepProblems(got.steps), []);

  // a good script needs no mending
  fs.writeFileSync(f, JSON.stringify(s.script));
  const same = JSON.parse(scxTool("repair-conference-script", LOCAL_WS, s.scenario, s.faction, s.type, s.focus || "-", s.meeting, s.relation, f).out);
  assert.deepEqual([same.problems, same.fixes], [[], []]);
});
