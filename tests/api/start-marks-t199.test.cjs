// T199: the map list shows every start of the original map (handoff/T199-start-marks.md; the user saw T198_3_Neutral).
//   - each playable start of the base map no player of the mission stands on gets a start location owned by the neutral
//     player (player 12); none on a player's start; a map whose starts are all taken stays as it was
//   - the same spec builds the same file as before but for those marks, added at the end of the units (SCI_T199=0
//     builds it without them): no placement, roll, trigger or briefing changes
//   - war missions of every checked type on maps of 3 to 8 starts (island maps, three players included) and every
//     starleague match
//   - check-mission: a mark on a player's start, an original start with no mark, a mark off the original starts are
//     problems; a mission built before T199 (no marks) is not
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "start-marks-t199") : "";
const POOL = path.join(ROOT, "base_maps", "original");
const SL = "starleague_2001";
const SL_MAPS = path.join(ROOT, "scenarios", SL, "maps");
const START = 214, NEUTRAL = 11, NEAR = 96;

function tool(env, ...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", env: { ...process.env, ...env } });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}
function chkOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  const r = tool({}, "dump-chk", scx, out);
  assert.equal(r.status, 0, r.out);
  const b = fs.readFileSync(out);
  fs.rmSync(out);
  const s = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    s[name] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  return s;
}
function unitsOf(unit) {
  const out = [];
  for (let p = 0; p + 36 <= unit.length; p += 36)
    out.push({ p, x: unit.readUInt16LE(p + 4), y: unit.readUInt16LE(p + 6), id: unit.readUInt16LE(p + 8), owner: unit[p + 16], amount: unit.readUInt32LE(p + 20) });
  return out;
}
// MissionSpecBuilder.PlayableStarts: the starts with 4 mineral fields within 12 tiles (all starts when fewer than 2 have)
function playableStarts(baseMap) {
  const us = unitsOf(chkOf(baseMap).UNIT);
  const starts = us.filter(u => u.id === START && u.owner < 8);
  const minerals = us.filter(u => [176, 177, 178].includes(u.id) && u.amount > 64);
  const playable = starts.filter(s => minerals.filter(m => Math.hypot(m.x - s.x, m.y - s.y) <= 384).length >= 4);
  return playable.length >= 2 ? playable : starts;
}
const on = (u, s) => Math.abs(u.x - s.x) <= NEAR && Math.abs(u.y - s.y) <= NEAR;

// The marks of a built mission against its base map's starts; returns the marks.
function checkMarks(s, baseStarts, label) {
  const us = unitsOf(s.UNIT);
  const players = us.filter(u => u.id === START && u.owner < 8);
  const marks = us.filter(u => u.id === START && u.owner === NEUTRAL);
  assert.ok(us.filter(u => u.id === START).every(u => u.owner < 8 || u.owner === NEUTRAL), `${label}: a start of another owner`);
  for (const st of baseStarts) {
    const n = marks.filter(m => m.x === st.x && m.y === st.y).length, taken = players.some(p => on(p, st));
    assert.equal(n, taken ? 0 : 1, `${label}: start (${st.x},${st.y}) ${taken ? "taken by a player" : "free"} has ${n} marks`);
  }
  for (const m of marks) {
    assert.ok(baseStarts.some(st => st.x === m.x && st.y === m.y), `${label}: mark (${m.x},${m.y}) is not on an original start`);
  }
  return marks;
}

// The file built without marks is the file built with them but for the marks, appended after every other unit.
function sameButMarks(before, after, label) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) if (k !== "UNIT") assert.ok(before[k] && after[k] && before[k].equals(after[k]), `${label}: section ${k} differs`);
  assert.ok(after.UNIT.length >= before.UNIT.length && after.UNIT.subarray(0, before.UNIT.length).equals(before.UNIT), `${label}: units before the marks differ`);
  const extra = unitsOf(after.UNIT.subarray(before.UNIT.length));
  assert.ok(extra.every(u => u.id === START && u.owner === NEUTRAL), `${label}: something other than marks added`);
  return extra.length;
}

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("war missions of every checked type: a neutral mark on each free original start, the rest as before (T199)", { skip: !enabled }, () => {
  const cases = [
    { only: "Plasma", file: "(3)Plasma1.0_4dc2e235e4.scx", comp: "" },                 // 3 starts, an island; three players take them all
    { only: "Avalon", file: "(4)Avalon0.92_4002b1d9c8.scx", comp: "ffa" },             // three players on four starts
    { only: "Mount Xerxes", file: "(5)Mount Xerxes_2a6489a03c.scx", comp: "" },
    { only: "Medusa", file: "(6)Medusa-CompUSA_baa423fb24.scx", comp: "coalition" },
    { only: "Mallrats", file: "(8)Mallrats_fb069f7d24.scx", comp: "" },                // 8 starts, starts cut apart
  ];
  let marked = 0, unmarked = 0;
  for (const c of cases) {
    const baseStarts = playableStarts(path.join(POOL, c.file));
    const dirs = { before: path.join(DIR, `${c.only}-before`), after: path.join(DIR, `${c.only}-after`) };
    for (const [k, d] of Object.entries(dirs)) {
      fs.mkdirSync(d, { recursive: true });
      const env = { SCI_POOL_ONLY: c.only, SCI_POOL_COMP: c.comp, ...(k === "before" ? { SCI_T199: "0" } : {}) };
      const r = tool(env, "check-pool-missions", POOL, d);
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, / 중 문제 0개/, r.out);
    }
    const files = fs.readdirSync(dirs.after).filter(f => f.endsWith(".scx"));
    assert.equal(files.length, 5, `${c.only}: ${files}`);
    for (const f of files) {
      const label = `${c.only} ${f}`;
      const after = chkOf(path.join(dirs.after, f));
      const marks = checkMarks(after, baseStarts, label);
      assert.equal(sameButMarks(chkOf(path.join(dirs.before, f)), after, label), marks.length, label);
      if (marks.length) marked++; else unmarked++;
      if (c.only === "Plasma") assert.equal(marks.length, 0, label);
      if (c.only === "Mallrats") assert.ok(marks.length >= 4, label);
    }
  }
  assert.ok(marked >= 15 && unmarked >= 5, `marked ${marked}, unmarked ${unmarked}`);
});

test("every starleague match: a neutral mark on each free start; check-mission passes; the rest as before (T199)", { skip: !enabled }, () => {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, "scenarios", SL, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
  const startsOf = {};
  let n = 0;
  for (const [race, route] of Object.entries(data.routes)) {
    for (const m of route.matches) {
      const base = path.join(SL_MAPS, `${m.map}.scx`);
      startsOf[m.map] ??= playableStarts(base);
      const label = `${race} ${m.id} ${m.map}`;
      const r = tool({}, "build-tournament-match", ROOT, SL, race, m.id, DIR, `${m.id}.scx`);
      assert.equal(r.status, 0, r.out);
      const scx = path.join(DIR, `${m.id}.scx`);
      const after = chkOf(scx);
      const marks = checkMarks(after, startsOf[m.map], label);
      // a match has two players: every other start of the map is marked
      assert.equal(marks.length, startsOf[m.map].length - 2, label);
      const check = tool({}, "check-mission", scx, base);
      assert.equal(check.status, 0, `${label}: ${check.out}`);
      if (race === "Terran") {
        const b = tool({ SCI_T199: "0" }, "build-tournament-match", ROOT, SL, race, m.id, DIR, `${m.id}_before.scx`);
        assert.equal(b.status, 0, b.out);
        assert.equal(sameButMarks(chkOf(path.join(DIR, `${m.id}_before.scx`)), after, label), marks.length, label);
      }
      n++;
    }
  }
  assert.equal(n, 18);
});

test("check-mission: a mark on a player's start, a free start with no mark, a mark off the starts are problems; no marks is fine (T199)", { skip: !enabled }, () => {
  const base = path.join(SL_MAPS, "ragnarok.scx");
  let r = tool({}, "build-tournament-match", ROOT, SL, "Terran", "t2", DIR, "t2_check.scx");
  assert.equal(r.status, 0, r.out);
  r = tool({ SCI_T199: "0" }, "build-tournament-match", ROOT, SL, "Terran", "t2", DIR, "t2_old.scx");
  assert.equal(r.status, 0, r.out);
  // a mission built before T199 has no marks: nothing to report
  r = tool({}, "check-mission", path.join(DIR, "t2_old.scx"), base);
  assert.equal(r.status, 0, r.out);

  const scx = path.join(DIR, "t2_check.scx"), s = chkOf(scx), buf = fs.readFileSync(scx);
  const at = buf.indexOf(s.UNIT);
  assert.ok(at > 0, "UNIT not stored as it is");
  const us = unitsOf(s.UNIT), marks = us.filter(u => u.id === START && u.owner === NEUTRAL);
  const player = us.find(u => u.id === START && u.owner < 8);
  assert.equal(marks.length, 2);
  function patched(name, fn) {
    const b = Buffer.from(buf);
    fn(b);
    const f = path.join(DIR, name);
    fs.writeFileSync(f, b);
    const c = tool({}, "check-mission", f, base);
    assert.equal(c.status, 1, c.out);
    return c.out;
  }
  // moved onto the player's start: on a player's start, and its own start has no mark
  let out = patched("on_player.scx", b => { b.writeUInt16LE(player.x, at + marks[0].p + 4); b.writeUInt16LE(player.y, at + marks[0].p + 6); });
  assert.match(out, /중립 시작 위치 표시\(\d+,\d+\)가 플레이어 시작 위치와 겹침/);
  assert.match(out, new RegExp(`원본 맵의 시작 위치\\(${marks[0].x},${marks[0].y}\\)에 표시가 없음`));
  // moved off every start
  out = patched("off_starts.scx", b => { b.writeUInt16LE(2048, at + marks[1].p + 4); b.writeUInt16LE(2048, at + marks[1].p + 6); });
  assert.match(out, /중립 시작 위치 표시\(2048,2048\)가 원본 맵의 시작 위치에 있지 않음/);
  // two marks on one start
  out = patched("two_marks.scx", b => { b.writeUInt16LE(marks[0].x, at + marks[1].p + 4); b.writeUInt16LE(marks[0].y, at + marks[1].p + 6); });
  assert.match(out, /중립 표시가 2개/);
});
