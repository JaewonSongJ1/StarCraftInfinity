// T026: missions on official maps. Many tournament maps are VER 205 with their strings in a legacy "STR "
// section; StarCraft reads STRx only in VER 206 maps, so a mission that put its objectives, briefing and
// trigger text into STRx alone showed none of them. Some maps also put observer start locations on empty
// ground. Our own original maps stand in for the tournament maps (never on test machines):
//   - "ScxTool make-legacy-map" turns one into the VER 205 / STR-only form
//   - "ScxTool check-pool-missions" builds five mission types (rescue too, T035) on every map of a folder and reads each file
//     the way StarCraft does (victory trigger, briefing objectives, every text and sound name)
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { checkPoolInParts } = require("./pool-parts.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "fixtures", "maps");
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "official-missions") : "";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1" });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

// Sections of scenario.chk (the last one of a name wins, as in StarCraft).
function chkOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  assert.equal(scxTool("dump-chk", scx, out).status, 0);
  const b = fs.readFileSync(out);
  fs.rmSync(out);
  const sections = {};
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), size = b.readInt32LE(p + 4);
    sections[name] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  return sections;
}

const ver = s => s["VER "].readUInt16LE(0);
// STR is CP949 in Korean maps (make-legacy-map writes it so); STRx is UTF-8.
const cp949 = new TextDecoder("euc-kr"), utf8 = new TextDecoder("utf-8");
function legacyStrings(str) {
  const count = str.readUInt16LE(0), out = [""];
  for (let i = 1; i <= count; i++) {
    const off = str.readUInt16LE(i * 2);
    const end = str.indexOf(0, off);
    out.push(cp949.decode(str.subarray(off, end < 0 ? str.length : end)));
  }
  return out;
}
function strxStrings(strx) {
  const count = strx.readUInt32LE(0), out = [""];
  for (let i = 1; i <= count; i++) {
    const off = strx.readUInt32LE(i * 4);
    const end = strx.indexOf(0, off);
    out.push(utf8.decode(strx.subarray(off, end < 0 ? strx.length : end)));
  }
  return out;
}

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test("missions on a VER 205 map with STR only carry their objectives, briefing and texts", { skip: !enabled }, () => {
  const pool = path.join(DIR, "legacy-pool");
  fs.mkdirSync(pool, { recursive: true });
  const legacy = path.join(pool, "(4)Legacy_Jungle.scx");
  assert.equal(scxTool("make-legacy-map", path.join(REPO_MAPS, "(4)Original_Jungle.scx"), legacy).status, 0);
  const before = chkOf(legacy);
  assert.equal(ver(before), 205);
  assert.ok(!before.STRx && before["STR "], "the legacy map still has STRx");
  const legacyText = legacyStrings(before["STR "]);
  assert.ok(legacyText.filter(Boolean).length > 0, "the legacy map has no strings");

  const keep = path.join(DIR, "legacy-missions");
  const r = scxTool("check-pool-missions", pool, keep);
  assert.equal(r.status, 0, r.out);
  const missions = fs.readdirSync(keep).filter(f => f.endsWith(".scx"));
  assert.equal(missions.length, 5);
  for (const m of missions) {
    const s = chkOf(path.join(keep, m));
    assert.equal(ver(s), 206, `${m}: StarCraft would read STR, not our STRx`);
    // The map's own strings keep their numbers, so unit, location and force names still point at them.
    const strx = strxStrings(s.STRx);
    legacyText.forEach((t, i) => { if (t) assert.equal(strx[i], t, `${m}: string ${i} moved`); });
    assert.equal(scxTool("check-mission", path.join(keep, m)).status, 0, m);
  }
});

// T035: the pool check also sees the map's own strings keep their numbers (before, only the test above did).
test("check-mission with the base map reports the map's strings at other numbers", { skip: !enabled }, () => {
  const keep = path.join(DIR, "legacy-missions");
  const m = path.join(keep, fs.readdirSync(keep).find(f => f.endsWith(".scx")));
  assert.equal(scxTool("check-mission", m, path.join(DIR, "legacy-pool", "(4)Legacy_Jungle.scx")).status, 0);
  // Against another map, whose name and description are other strings, the numbers do not match.
  const other = scxTool("check-mission", m, path.join(REPO_MAPS, "(4)Original_Desert.scx"));
  assert.notEqual(other.status, 0, other.out);
  assert.match(Buffer.from(other.out, "latin1").toString("utf8"), /원본 맵 문자열 \d+개의 번호가 바뀜/);
});

// T035: the pool check builds its missions with the video-conference briefing the server makes (T039), so the
// conference's actions are checked on every pool map too, not an older briefing form.
test("the pool check's missions carry a video-conference briefing", { skip: !enabled }, () => {
  const keep = path.join(DIR, "legacy-missions");
  for (const m of fs.readdirSync(keep).filter(f => f.endsWith(".scx"))) {
    const s = chkOf(path.join(keep, m));
    const strx = strxStrings(s.STRx), texts = [];
    for (let t = 0; t + 2400 <= s.MBRF.length; t += 2400)
      for (let i = 0; i < 64; i++) {
        const at = t + 320 + i * 32;
        if ([3, 8].includes(s.MBRF.readUInt8(at + 26))) texts.push(strx[s.MBRF.readUInt32LE(at + 4)].replace(/[\x01-\x1f]/g, ""));
      }
    assert.ok(texts.length >= 5, `${m}: ${texts.join(" | ")}`);
    assert.equal(texts[texts.length - 1], "화상 회의가 종료되었습니다.", `${m}: ${texts.join(" | ")}`);
  }
});

// T035 (T032 follow-up): the builder once wrote wrong action numbers (Set Score for the countdown, Unmute for the
// minimap ping, Set Next Scenario for the alliance). The numbers are pinned here, and a rescue mission really pings
// the ally's base, not the player's own.
test("trigger action numbers are the ones StarCraft reads, and a rescue mission pings the ally's base", { skip: !enabled }, () => {
  const ids = JSON.parse(scxTool("trigger-action-ids", "x").out.trim().split(/\r?\n/).pop());
  assert.deepEqual(ids, { victory: 1, defeat: 2, wait: 4, text: 9, centerView: 10, objectives: 12, countdown: 14, resources: 26, minimapPing: 28, createUnits: 44, alliance: 57, removeUnit: 24 });
  const keep = path.join(DIR, "legacy-missions");
  const WRONG = new Set([27, 31, 41]);   // the old numbers: Set Score, Unmute, Set Next Scenario
  for (const m of fs.readdirSync(keep).filter(f => f.endsWith(".scx"))) {
    const trig = chkOf(path.join(keep, m)).TRIG;
    const pings = [];
    for (let t = 0; t + 2400 <= trig.length; t += 2400) {
      const acts = [];
      for (let i = 0; i < 64; i++) {
        const a = t + 320 + i * 32, type = trig.readUInt8(a + 26);
        if (!type) continue;
        assert.ok(!WRONG.has(type), `${m}: action ${type}`);
        acts.push({ type, loc: trig.readUInt32LE(a) });
      }
      const view = acts.find(a => a.type === 10);
      for (const p of acts.filter(a => a.type === 28)) pings.push({ loc: p.loc, own: view ? view.loc : -1 });
    }
    if (/ally_rescue_defense/.test(m)) {
      assert.equal(pings.length, 1, `${m}: ${JSON.stringify(pings)}`);
      assert.ok(pings[0].loc > 0 && pings[0].loc !== pings[0].own, `${m}: the ping is at the player's own start`);
    } else assert.equal(pings.length, 0, `${m}: a ping gives the enemy away (T027)`);
  }
});

test("the mission check finds a mission whose strings StarCraft would not read", { skip: !enabled }, () => {
  // A legacy-form copy of a good mission keeps its strings (moved to STR), so it passes; the same mission
  // marked VER 205 while its strings stay in STRx is what T021 built on most official maps.
  const good = path.join(DIR, "legacy-missions", fs.readdirSync(path.join(DIR, "legacy-missions"))[0]);
  assert.equal(scxTool("check-mission", good).status, 0);
  const bytes = fs.readFileSync(good);
  // Our missions keep scenario.chk uncompressed after the 32-byte header: VER is a 2-byte section.
  let p = 32;
  while (bytes.toString("latin1", p, p + 4) !== "VER ") p += 8 + bytes.readInt32LE(p + 4);
  bytes.writeUInt16LE(205, p + 8);
  const bad = path.join(DIR, "bad-ver205.scx");
  fs.writeFileSync(bad, bytes);
  const r = scxTool("check-mission", bad);
  assert.equal(r.status, 1, r.out);
});

test("an observer start location without minerals takes no force", { skip: !enabled }, () => {
  const pool = path.join(DIR, "observer-pool");
  fs.mkdirSync(pool, { recursive: true });
  const buf = fs.readFileSync(path.join(REPO_MAPS, "(4)Original_Jungle.scx"));
  let p = 32, unit = -1, dim = -1;
  while (p + 8 <= buf.length) {
    const name = buf.toString("latin1", p, p + 4), size = buf.readInt32LE(p + 4);
    if (name === "UNIT") unit = p; else if (name === "DIM ") dim = p;
    p += 8 + size;
  }
  const w = buf.readUInt16LE(dim + 8) * 32, h = buf.readUInt16LE(dim + 10) * 32;
  const size = buf.readInt32LE(unit + 4), units = [];
  for (let o = unit + 8; o + 36 <= unit + 8 + size; o += 36) units.push({ o, x: buf.readUInt16LE(o + 4), y: buf.readUInt16LE(o + 6), id: buf.readUInt16LE(o + 8) });
  const blockers = units.filter(u => (u.id >= 176 && u.id <= 178) || u.id === 188 || u.id === 214);
  // The spot farthest from every resource and start location: empty ground.
  let spot = null, far = 0;
  for (let x = 96; x < w - 96; x += 64) for (let y = 96; y < h - 96; y += 64) {
    const d = Math.min(...blockers.map(u => Math.hypot(u.x - x, u.y - y)));
    if (d > far) { far = d; spot = { x, y }; }
  }
  assert.ok(far > 16 * 32, `no empty ground on the map (${far}px)`);
  const moved = units.find(u => u.id === 214);
  buf.writeUInt16LE(spot.x, moved.o + 4);
  buf.writeUInt16LE(spot.y, moved.o + 6);
  fs.writeFileSync(path.join(pool, "(4)Observer_Jungle.scx"), buf);

  assert.equal(scxTool("catalog-base-maps", pool).status, 0);
  const cat = JSON.parse(fs.readFileSync(path.join(pool, "catalog.json"), "utf8"));
  assert.equal(cat.maps[0].startLocations, 3, "the observer spot was counted as a player start");

  const keep = path.join(DIR, "observer-missions");
  const r = scxTool("check-pool-missions", pool, keep);
  assert.equal(r.status, 0, r.out);
  for (const m of fs.readdirSync(keep).filter(f => f.endsWith(".scx"))) {
    const s = chkOf(path.join(keep, m));
    for (let o = 0; o + 36 <= s.UNIT.length; o += 36) {
      const x = s.UNIT.readUInt16LE(o + 4), y = s.UNIT.readUInt16LE(o + 6), owner = s.UNIT[o + 16], id = s.UNIT.readUInt16LE(o + 8);
      // A force is a start or a base there (buildings); a field squad of another base may pass near (T056: the HQ now
      // stands on its own start, which moves the squads, and one of them came within 8 tiles on this map).
      const forceAt = id === 214 || (id >= 106 && id <= 201 && ![176, 177, 178, 188].includes(id));
      if (owner < 8 && forceAt) assert.ok(Math.hypot(x - spot.x, y - spot.y) > 8 * 32, `${m}: player ${owner + 1} placed on the empty observer spot`);
    }
  }
});

// Only on a machine that has imported the real pool (never on CI): every official map gets missions
// with a victory trigger, the briefing and all their texts (T026 completion check).
const REAL_POOL = path.resolve(__dirname, "..", "..", "work", "base_maps", "official");
const hasRealPool = fs.existsSync(path.join(REAL_POOL, "catalog.json"));
test("every map of the imported official pool makes complete missions", { skip: (!enabled || !hasRealPool) && "no imported official pool on this machine" }, async () => {
  // in parts side by side (T136): the same maps, missions and seeds as one run
  const [r] = await checkPoolInParts(SCXTOOL, [{ pool: REAL_POOL }]);
  assert.ok(r.ok, r.problems.join("; ") + "\n" + r.out.split("\n").filter(l => /\.scx \/ /.test(l)).slice(0, 20).join("\n"));
});
