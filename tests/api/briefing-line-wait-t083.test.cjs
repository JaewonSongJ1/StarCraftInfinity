// T083: briefing lines flashed by in the game. A transmission holds the briefing for its Time field, which held only
// the beep (400 ms); the reading time sat in the "set duration" amount, which briefings do not use.
//   - every spoken line's Time is the time to read it (2.5 s + 70 ms a character after the speaker's name, 3 to 8 s; T086: up to 20 s)
//     or its sound's length, whichever is longer; the modifier is subtract 0, as in Blizzard's briefings
//   - a narration line is followed by a Wait as long as its reading time
//   - the 12-line conference (20 before T086) and a written-out script stay within the 64 actions of the one briefing trigger, with
//     the mission objectives first; check-mission passes
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "briefing-t083") : "";
const POOL = path.resolve(__dirname, "..", "..", "base_maps", "original");
const BASE = "(4)Original_Jungle.scx";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

function sections(b) {
  const out = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    out[name] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  return out;
}

// the same rule as BriefingTiming.ReadingMs
function readingMs(subtitle) {
  let s = subtitle;
  const mark = s.indexOf("\x04");
  if (mark >= 0 && s.indexOf("\x07") === 0) s = s.slice(mark + 1);
  const chars = [...s].filter(c => c >= " ").length;
  return Math.min(20000, Math.max(3000, 2500 + chars * 70));   // T086: at most 20 s (was 8)
}

// the briefing actions of a built mission, with their strings
function briefing(scx) {
  const chk = scx + ".chk";
  assert.equal(scxTool("dump-chk", scx, chk).status, 0);
  const s = sections(fs.readFileSync(chk));
  const str = id => { const off = s.STRx.readUInt32LE(id * 4), end = s.STRx.indexOf(0, off); return s.STRx.toString("utf8", off, end < 0 ? s.STRx.length : end); };
  assert.equal(s.MBRF.length, 2400, "one briefing trigger");
  const acts = [];
  for (let i = 0; i < 64; i++) {
    const a = 320 + i * 32, type = s.MBRF.readUInt8(a + 26);
    if (type) acts.push({ type, text: s.MBRF.readUInt32LE(a + 4) ? str(s.MBRF.readUInt32LE(a + 4)) : "", time: s.MBRF.readUInt32LE(a + 12), num: s.MBRF.readUInt32LE(a + 20), mod: s.MBRF.readUInt8(a + 27) });
  }
  return acts;
}

function assertReadable(acts) {
  assert.ok(acts.length <= 64, `${acts.length} actions`);
  assert.equal(acts[0].type, 4, "mission objectives first");
  let lines = 0;
  acts.forEach((a, i) => {
    if (a.type === 8) {
      lines++;
      assert.equal(a.mod, 9, "modifier");
      assert.equal(a.num, 0, "modifier amount");
      assert.ok(a.time >= readingMs(a.text), `${a.time} ms for ${JSON.stringify(a.text)} (needs ${readingMs(a.text)})`);
    }
    if (a.type === 3) {
      lines++;
      assert.equal(acts[i + 1]?.type, 1, "a wait after a narration line");
      assert.ok(acts[i + 1].time >= readingMs(a.text), `${acts[i + 1].time} ms for ${JSON.stringify(a.text)}`);
    }
  });
  return lines;
}

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("every line of the 12-line conference holds for its reading time, within 64 actions (T083)", { skip: !enabled }, () => {
  const r = scxTool("briefing-order-map", POOL, BASE, DIR, "12");
  assert.equal(r.status, 0, r.out);
  const acts = briefing(r.out.trim().split(/\r?\n/)[0].trim());
  const lines = assertReadable(acts);
  assert.ok(lines >= 14, `${lines} lines`);   // 12 spoken lines, the scene and the end
  // no line is shorter than 3 seconds, and the long lines take longer than the short ones
  const times = acts.filter(a => a.type === 8).map(a => a.time);
  assert.ok(Math.min(...times) >= 3000);
  assert.ok(Math.max(...times) > Math.min(...times));
});

test("a written-out script: reading times, objectives, check-mission (T083)", { skip: !enabled }, () => {
  const script = path.join(DIR, "sample.txt");
  fs.writeFileSync(script, [
    "scene|북부 관측소 통신실. 회선이 열립니다.",
    "member|a|한서윤 중위|adjutant|Terran|106",
    "member|e|감시 군주 칼락스|enemy|Zerg|45",
    "member|b|포병대장 오진우|ally|Terran|1",
    "enter|a",
    "notice|a|사령관님, 북부 협곡에서 군체의 지휘 신호를 잡았습니다.",
    "enter|e",
    "say|e|협곡의 인간들은 6분 뒤 첫 물결에 휩쓸릴 것이다! 그다음은 3분마다, 둥지가 다 비워질 때까지 밀어붙여라!",
    "say|e|짧게 끝내라.",
    "leave|e",
    "enter|b",
    "say|b|들었지? 시간표까지 친절하게 알려 주는군. 포대는 언제든 쏠 수 있어.",
    "say|a|좋습니다.",
    "goal|a|사령관님, 협곡 입구를 지키며 군체의 지휘 둥지를 찾아 파괴해 주십시오.",
    "leave|b",
    "leave|a",
    ""
  ].join("\n"), "utf8");
  const r = scxTool("briefing-script-map", POOL, BASE, DIR, script);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /미션 점검 문제 없음/, r.out);
  const acts = briefing(r.out.trim().split(/\r?\n/)[0].trim());
  assertReadable(acts);
  // T086: one speaker's lines in a row are one transmission
  const joined = acts.filter(a => a.type === 8 && /휩쓸릴|짧게 끝내라/.test(a.text));
  assert.equal(joined.length, 1, joined.map(a => a.text).join(" / "));
  assert.match(joined[0].text, /밀어붙여라! 짧게 끝내라\./);
  const short = acts.find(a => a.type === 8 && a.text.includes("좋습니다"));
  assert.equal(short.time, 3000, "a short line gets the 3-second floor");
  assert.ok(acts.some(a => a.type === 8 && a.time >= 6000), "the long line gets more time");
});
