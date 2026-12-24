// T056: the briefing as a free conversation with story and characters.
//   - a 12-line conference (the most lines since T086; 20 since T075) fits the one briefing trigger: one transmission action a line, the lines in order,
//     split lines one after the other with a silent sound, everyone speaking on screen, check-mission passes
//   - the prompt carries the story, the meeting's purpose (not an order), the characters' traits and 8-11 lines (14-18 before T086, 20-28 before T075)
//   - a scenario that meets in person (the Three Kingdoms) never uses call words, and the checker refuses them
//   - a compass side inside a scenario's place name is that place's name; outside one it is a position
//   - two enemies the scenario does not let ally stay hostile; only people active in the campaign year take part
//   - SCENARIO.md reaches the prompt by importance (timeline, characters), never with its author line
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "briefing-t056") : "";
const CALL_WORDS = /통신|연결|채널|화상|교신|무전|송신|수신|신호|회선/;

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}
const data = (...a) => { const r = scxTool("briefing-data", LOCAL_WS, ...a); assert.equal(r.status, 0, r.out); return r.out.trim(); };
const plain = s => (s || "").replace(/[\x00-\x1f]/g, "");

let samples;
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("briefing-samples", LOCAL_WS);
  assert.equal(r.status, 0, r.out);
  samples = JSON.parse(r.out).samples;
});

function sections(b) {
  const out = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    out[name] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  return out;
}

// T075: the most lines a script may have is 20 (was 30); T086: 12, a speaker's lines in a row joined.
const N = 12;
test(`a ${N}-line conference is one briefing trigger of at most 64 actions, its lines in order`, { skip: !enabled }, () => {
  const pool = path.resolve(__dirname, "..", "fixtures", "maps");   // our own fixed map (T125)
  const r = scxTool("briefing-order-map", pool, "(4)Original_Twilight_Corners128.scx", DIR, String(N));
  assert.equal(r.status, 0, r.out);
  const scx = r.out.trim().split(/\r?\n/)[0].trim();
  const chk = path.join(DIR, "order.chk");
  assert.equal(scxTool("dump-chk", scx, chk).status, 0);
  const s = sections(fs.readFileSync(chk));
  const strx = s.STRx, mbrf = s.MBRF;
  const str = id => { const off = strx.readUInt32LE(id * 4), end = strx.indexOf(0, off); return strx.toString("utf8", off, end < 0 ? strx.length : end); };
  assert.equal(mbrf.length, 2400, "one briefing trigger");
  const acts = [];
  for (let i = 0; i < 64; i++) {
    const a = 320 + i * 32, type = mbrf.readUInt8(a + 26);
    if (type) acts.push({ type, slot: mbrf.readUInt32LE(a + 16), text: mbrf.readUInt32LE(a + 4), wav: mbrf.readUInt32LE(a + 8), time: mbrf.readUInt32LE(a + 12), num: mbrf.readUInt32LE(a + 20), mod: mbrf.readUInt8(a + 27) });
  }
  assert.ok(acts.length <= 64);
  // No old four-action lines: no play-wav, no talking portrait, no text message but the scene and the end.
  assert.ok(!acts.some(a => a.type === 2 || a.type === 7), acts.map(a => a.type).join(" "));
  assert.equal(acts.filter(a => a.type === 3).length, 2);
  const shown = new Set();
  const lines = [];
  for (const a of acts) {
    if (a.type === 5) shown.add(a.slot);
    if (a.type === 6) shown.delete(a.slot);
    if (a.type !== 8) continue;
    assert.ok(shown.has(a.slot), `slot ${a.slot} speaks off screen`);
    // T083: the briefing waits for the Time field; the modifier is left at subtract 0, as in Blizzard's briefings
    assert.equal(a.mod, 9, "duration modifier");
    assert.equal(a.num, 0, "duration modifier amount");
    assert.ok(a.time >= 3000, `line time ${a.time}`);
    assert.ok(a.wav > 0, "a transmission without a sound");
    lines.push({ text: plain(str(a.text)), wav: str(a.wav) });
  }
  assert.equal(shown.size, 0);
  // Each line is spoken in its speaker's slot: everyone shown on screen speaks in their own slot (T056 review).
  const speaking = new Set(acts.filter(a => a.type === 8).map(a => a.slot));
  for (const slot of new Set(acts.filter(a => a.type === 5).map(a => a.slot))) assert.ok(speaking.has(slot), `slot ${slot} is shown but never speaks`);
  // [1/N] … [N/N] in order; a line split in two: its second half follows at once, with the silent sound.
  const mark = new RegExp(`\\[(\\d+)\\/${N}\\]`);
  const numbers = lines.map(l => (l.text.match(mark) || [])[1]).filter(Boolean).map(Number);
  assert.deepEqual(numbers, Array.from({ length: N }, (_, i) => i + 1));
  lines.forEach((l, i) => {
    if (mark.test(l.text)) return;
    assert.ok(i > 0 && mark.test(lines[i - 1].text), `a second half not after its first: ${l.text}`);
    assert.match(l.wav, /sci_silence\.wav$/i);
  });
  // T086: a line holds up to 250 characters, so the check lines (about 150) are no longer split
  assert.ok(lines.length >= N, `${lines.length} lines`);
  assert.equal(scxTool("check-mission", scx).status, 0);
});

const byScenario = sc => samples.filter(s => s.scenario === sc);

test("the prompt carries the story, the meeting's purpose, the characters' traits and the line count", { skip: !enabled }, () => {
  for (const s of samples) {
    assert.match(s.prompt, /STORY OF THIS MISSION/, s.scenario);
    assert.match(s.prompt, /PURPOSE OF THIS MEETING/);
    assert.match(s.prompt, /Write AT LEAST 8 and at most 11 say\/notice events \(never more than 12\)/);
    assert.match(s.prompt, /LENGTH: .*(about|each speak|speaks) \d+|LENGTH: .*ONE long line/);   // T086: shapes of about 60%
    assert.doesNotMatch(s.prompt, /First event: enter of/);   // the fixed order is gone
  }
  // Traits (T055) reach the prompt as personality, speech and conversation role.
  for (const sc of ["three_kingdoms", "taros_iv", "valkarion_sector", "earth_invasion"])
    assert.ok(byScenario(sc).some(s => /In a conversation: /.test(s.prompt) && s.cast.some(c => c.traits.length > 0)), sc);
  const intercepted = samples.find(s => s.meeting === "intercepted" && s.medium === "video");
  assert.match(intercepted.prompt, /CONCRETE intelligence: what .* will do, when or on what signal, and against what/);
  assert.match(intercepted.prompt, /never where on the map/);
  assert.match(samples.find(s => s.meeting === "enemy_taunt").prompt, /two or three rounds back and forth/);
  assert.match(samples.find(s => s.meeting === "three_way").prompt, /two or three rounds each/);
  // An ally may join the enemy meetings; the AI may leave them out.
  const taunt = samples.find(s => s.meeting === "enemy_taunt" && s.optional.length > 0);
  assert.ok(taunt, "no enemy meeting with an optional ally");
  assert.match(taunt.prompt, /May be left out\./);
  // Never more people in a meeting than may be present at once (4): the plan keeps it, so a script cannot break it.
  for (const s of samples) assert.ok(s.cast.length <= 4, `${s.scenario} ${s.meeting}: ${s.cast.length} people`);
  // In person, the intercepted orders are timed by beacon fires and drums, never by a signal (a call word).
  assert.doesNotMatch(samples.find(s => s.meeting === "intercepted" && s.medium === "in_person").prompt, /on what signal/);
});

test("a meeting in person (the Three Kingdoms) has no call words, and the checker refuses them", { skip: !enabled }, () => {
  const tk = byScenario("three_kingdoms");
  assert.ok(tk.length > 0 && tk.every(s => s.medium === "in_person"));
  assert.ok(samples.filter(s => s.scenario !== "three_kingdoms").every(s => s.medium === "video"));
  for (const s of tk) {
    assert.match(s.prompt, /MEETING IN PERSON/);
    for (const e of s.script.events.filter(e => e.ko)) assert.doesNotMatch(e.ko, CALL_WORDS, e.ko);
    assert.doesNotMatch(plain(s.steps[s.steps.length - 1].subtitle), CALL_WORDS);
  }
  const intercepted = tk.find(s => s.meeting === "intercepted");
  assert.match(intercepted.prompt, /spy overheard|captured messenger/);
  // A call word in a line: refused in person, fine by video.
  const check = (s, mutate) => {
    const script = JSON.parse(JSON.stringify(s.script));
    mutate(script);
    const f = path.join(DIR, `script-${process.hrtime.bigint()}.json`);
    fs.writeFileSync(f, JSON.stringify(script));
    const r = scxTool("check-conference-script", LOCAL_WS, s.scenario, s.faction, s.type, s.focus || "-", s.meeting, s.relation, f);
    assert.equal(r.status, 0, r.out);
    return JSON.parse(r.out).problems;
  };
  // An intercepted enemy is only listened to: a line of the player's side while it is there is refused.
  const ic = samples.find(s => s.meeting === "intercepted" && s.medium === "video");
  assert.deepEqual(check(ic, () => {}), []);
  assert.ok(check(ic, sc => {
    const adj = ic.cast.find(c => c.side === "adjutant").id, enemy = ic.cast.find(c => c.side === "enemy").id;
    const i = sc.events.findIndex(e => e.type === "say" && e.who === enemy);
    sc.events.splice(i + 1, 0, { type: "say", who: adj, ko: "어림없는 소리다.", en: "Never." });
  }).some(p => /감청 중에/.test(p)));
  const callLine = sc => sc.events.find(e => e.type === "say").ko = "적의 통신을 엿들었습니다.";
  assert.ok(check(tk.find(s => s.meeting === "enemy_taunt"), callLine).some(p => /통신 말/.test(p)));
  assert.deepEqual(check(samples.find(s => s.scenario === "taros_iv" && s.meeting === "enemy_taunt"), callLine), []);
  // A compass side inside a place name of the scenario is the place's name; a bare one elsewhere is a position.
  const taros = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "taros_iv", "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  // a name with a bare side in it ("서부 포자섬"), which the checker would refuse outside the name
  const place = taros.nodes.map(n => n.name).find(n => /(북서|북동|남서|남동|[동서남북])(부|방|녘)/.test(n) && !/쪽|방향/.test(n));
  assert.ok(place, "no taros_iv place named with a compass side");
  const s = samples.find(x => x.scenario === "taros_iv" && x.meeting === "enemy_taunt");
  assert.deepEqual(check(s, sc => { sc.events.find(e => e.type === "say").ko = `${place}에서 반드시 버텨야 합니다.`; }), []);
  assert.ok(check(s, sc => { sc.events.find(e => e.type === "say").ko = "적은 남부 능선에 진을 쳤습니다."; }).some(p => /위치 표현/.test(p)));
});

test("two enemies the scenario does not let ally stay hostile, whatever the coalition says", { skip: !enabled }, () => {
  assert.equal(data("three_kingdoms", "relation", "shu", "wu", "true"), "allied");     // listed
  assert.equal(data("three_kingdoms", "relation", "wu", "shu", "true"), "allied");     // either order
  assert.equal(data("three_kingdoms", "relation", "shu", "wei", "true"), "hostile");   // not listed
  assert.equal(data("three_kingdoms", "relation", "shu", "wu", "false"), "hostile");
  // A scenario without the list keeps the coalition as it is.
  const v = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "valkarion_sector", "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  assert.equal(v.enemyAlliances, undefined);
  const [a, b] = v.factions.filter(f => !f.minor).map(f => f.id);
  assert.equal(data("valkarion_sector", "relation", a, b, "true"), "allied");
});

test("only people active in the campaign year take part (손견 and 주유 never meet)", { skip: !enabled }, () => {
  const y184 = JSON.parse(data("three_kingdoms", "cast", "shu", "184"));
  const y208 = JSON.parse(data("three_kingdoms", "cast", "shu", "208"));
  const all = JSON.parse(data("three_kingdoms", "cast", "shu", "-"));
  assert.ok(y184.wu.includes("손견") && !y184.wu.includes("주유"), JSON.stringify(y184.wu));
  assert.ok(y208.wu.includes("주유") && !y208.wu.includes("손견"), JSON.stringify(y208.wu));
  assert.ok(!y184.allies.includes("제갈량") && y208.allies.includes("제갈량"));
  assert.ok(all.wu.includes("손견") && all.wu.includes("주유"));
  // The adjutant is someone active that year (whoever the data names); a side with no one active sends an envoy.
  const tk = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", "three_kingdoms", "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  const people = [...Object.values(tk.briefingCast.adjutants), ...Object.values(tk.briefingCast.factionMembers).flat()];
  const activeIn = (name, year) => people.filter(p => p.name === name).some(p => !p.activeYears || p.activeYears.length === 0
    || (year >= p.activeYears[0] && year <= p.activeYears[p.activeYears.length - 1]));
  for (const [year, cast] of [[184, y184], [208, y208]]) assert.ok(activeIn(cast.adjutant, year), `${year}: adjutant ${cast.adjutant} not active`);
  assert.ok(y184.dong_zhuo.every(n => /사자$/.test(n)), JSON.stringify(y184.dong_zhuo));
  // Nobody of the player's side active that year: an unnamed aide, never the adjutant out of the year (T056 review).
  const late = JSON.parse(data("three_kingdoms", "cast", "wei", "183"));   // before anyone of 위 is active
  assert.match(late.adjutant, /참모$/, late.adjutant);
});

test("SCENARIO.md reaches the prompt by importance, without its author line", { skip: !enabled }, () => {
  const lore = data("three_kingdoms", "lore", "9000");
  assert.ok(lore.length <= 9100, `${lore.length} chars`);
  assert.doesNotMatch(lore, /저작자|@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  assert.match(lore, /연도별 대표 역사 사건/);
  assert.match(lore, /인물 로스터/);
  // Map and data notes go first when there is not room for all.
  assert.doesNotMatch(lore, /## 1\. 지도 계층/);
  for (const sc of ["taros_iv", "earth_invasion"]) {
    const t = data(sc, "lore", "9000");
    assert.doesNotMatch(t, /저작자/, sc);
    assert.match(t, /타임라인|챕터|전개/, sc);
    assert.match(t, /인물 로스터/, sc);
  }
});
