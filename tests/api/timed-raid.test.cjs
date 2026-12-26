// T036: the timed raid, built the real way (a campaign on the shared local server, "debugMissionType").
//   - it is won when no building is left in the enemy's main base (a location around the buildings placed
//     there, T052: not its outposts elsewhere), not when every building the AI ever puts up anywhere is gone
//   - time running out loses, and the limit is at least 15 minutes
//   - the player starts with the enemy base in sight: map revealers of the player's own stand in it, and a
//     trigger removes them a little later (the base stays explored on the map)
//   - objectives and the opening message name the same target: every building of the enemy's main base
//   - check-mission reports a raid whose base location misses buildings or that has no revealer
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
const HQS = new Set([106, 131, 132, 133, 154]);   // command center, hatchery, lair, hive, nexus
const DIR = path.join(LOCAL_WS, "..", "timed-raid");
const USER_ID = "timedraid";
const USER = { "X-User-Id": USER_ID };
const REVEALER = 101, BUILDINGS = 231;

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1" });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

function chkOf(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  const r = scxTool("dump-chk", scx, out);
  assert.equal(r.status, 0, r.out);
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

const isBuilding = id => id >= 106 && id <= 201 && ![176, 177, 178, 188].includes(id);
function units(s) {
  const u = s["UNIT"], out = [];
  for (let p = 0; p + 36 <= u.length; p += 36) out.push({ x: u.readUInt16LE(p + 4), y: u.readUInt16LE(p + 6), id: u.readUInt16LE(p + 8), owner: u.readUInt8(p + 16) });
  return out;
}
function location(s, n) {
  const o = (n - 1) * 20, m = s["MRGN"];
  return { l: m.readUInt32LE(o), t: m.readUInt32LE(o + 4), r: m.readUInt32LE(o + 8), b: m.readUInt32LE(o + 12) };
}
// A string of the STRx table (VER 206 maps keep their strings there).
function str(s, id) {
  const x = s["STRx"], off = x.readUInt32LE(4 + (id - 1) * 4);
  return x.subarray(off, x.indexOf(0, off)).toString("utf8");
}
const inside = (z, u) => u.x >= z.l && u.x <= z.r && u.y >= z.t && u.y <= z.b;
function triggers(s) {
  const t = s["TRIG"], out = [];
  for (let p = 0; p + 2400 <= t.length; p += 2400) {
    const conds = [], acts = [];
    for (let i = 0; i < 16; i++) {
      const c = p + i * 20, type = t.readUInt8(c + 15);
      if (type) conds.push({ type, loc: t.readUInt32LE(c), group: t.readUInt32LE(c + 4), amount: t.readUInt32LE(c + 8), unit: t.readUInt16LE(c + 12), cmp: t.readUInt8(c + 14) });
    }
    for (let i = 0; i < 64; i++) {
      const a = p + 320 + i * 32, type = t.readUInt8(a + 26);
      if (type) acts.push({ type, text: t.readUInt32LE(a + 4), time: t.readUInt32LE(a + 12), first: t.readUInt32LE(a + 16), unit: t.readUInt16LE(a + 24), number: t.readUInt8(a + 27) });
    }
    out.push({ conds, acts, at: p });
  }
  return out;
}

async function state(scenarioId) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
  assert.equal(st.status, 200, st.text);
  return st.json;
}

async function raid(scenarioId, race, name) {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const qs = new URLSearchParams({ scenarioId, debugWin: "true", missionLimit: "10" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(w.status, 200, w.text);
  const nodeId = (await state(scenarioId)).worldState.selectedNodeId;
  const built = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId, nodeId, missionLimit: 10, enableVoice: false, debugMissionType: "timed_raid" } });
  assert.equal(built.status, 200, built.text);
  const dl = await call(B, "GET", built.json.downloadUrl, { headers: USER, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return { scx, mission: (await state(scenarioId)).worldState.currentMission };
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test.after(async () => {
  for (const scenarioId of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
});

test("a timed raid is won by clearing the enemy base, lost when 15+ minutes run out, and starts with the base in sight", async () => {
  for (const [scenarioId, race] of [["taros_iv", "Terran"], ["earth_invasion", "Zerg"], ["taros_iv", "Protoss"]]) {
    const { scx, mission } = await raid(scenarioId, race, `raid-${scenarioId}-${race}.scx`);
    const label = `${scenarioId} ${race}`;
    const check = scxTool("check-mission", scx);
    assert.equal(check.status, 0, `${label}: ${check.out}`);

    const s = chkOf(scx), trig = triggers(s), all = units(s);
    // The countdown: set at the start, at least 15 minutes.
    const set = trig.filter(t => t.conds.every(c => c.type === 22)).flatMap(t => t.acts).filter(a => a.type === 14 && a.number === 7);
    assert.equal(set.length, 1, `${label}: ${JSON.stringify(set)}`);
    assert.ok(set[0].time >= 900 && set[0].time <= 1800, `${label}: limit ${set[0].time}s`);

    // Victory: no building of the enemy left in its base location (and nothing else but T192's won switch clear).
    const victory = trig.filter(t => t.acts.some(a => a.type === 1));
    assert.equal(victory.length, 1, label);
    assert.equal(victory[0].conds.filter(c => c.type === 11).length, 1, label);
    const conds = victory[0].conds.filter(c => c.type !== 11);
    assert.ok(conds.length >= 1 && conds.every(c => c.type === 3 && c.cmp === 1 && c.amount === 0 && c.unit === BUILDINGS), `${label}: ${JSON.stringify(conds)}`);
    for (const c of conds) {
      const zone = location(s, c.loc);
      // T052: the main base only, its buildings within 28 tiles (x + y) of its HQ (the one in the location nearest
      // that player's start); outposts elsewhere are not the raid's target.
      const start = all.find(u => u.owner === c.group && u.id === 214);
      const hq = all.filter(u => u.owner === c.group && HQS.has(u.id) && inside(zone, u))
        .sort((a, b) => (Math.abs(a.x - start.x) + Math.abs(a.y - start.y)) - (Math.abs(b.x - start.x) + Math.abs(b.y - start.y)))[0];
      assert.ok(hq, `${label}: no HQ of P${c.group + 1} in the base location`);
      const theirs = all.filter(u => u.owner === c.group && isBuilding(u.id) && Math.abs(u.x - hq.x) + Math.abs(u.y - hq.y) <= 28 * 32);
      assert.ok(theirs.length >= 2, `${label}: P${c.group + 1} has ${theirs.length} buildings`);
      assert.ok(theirs.every(u => inside(zone, u)), `${label}: a building of P${c.group + 1}'s main base is outside the base location`);
      // The base is in sight: revealers of the player's own in it.
      assert.ok(all.some(u => u.owner === 0 && u.id === REVEALER && inside(zone, u)), `${label}: no revealer in the enemy base`);
    }

    // Defeat when the countdown runs out (after the grace seconds, like every countdown trigger).
    const timeUp = trig.filter(t => t.acts.some(a => a.type === 2) && t.conds.some(c => c.type === 1 && c.cmp === 1 && c.amount === 0));
    assert.equal(timeUp.length, 1, label);
    assert.ok(timeUp[0].conds.some(c => c.type === 12 && c.amount >= 1), label);

    // The revealers go a little later (the base stays explored).
    const remove = trig.filter(t => t.acts.some(a => a.type === 24 && a.unit === REVEALER && a.first === 0));
    assert.equal(remove.length, 1, label);
    assert.ok(remove[0].conds.some(c => c.type === 12 && c.amount >= 5), label);

    // Objectives and the opening message name the same target.
    const opening = trig.filter(t => t.conds.every(c => c.type === 22)).flatMap(t => t.acts);
    const objectives = str(s, opening.find(a => a.type === 12).text);
    const message = opening.filter(a => a.type === 9).map(a => str(s, a.text)).join("\n");
    assert.match(message, /적 본진의 건물을 모두 파괴/, `${label}: ${message}`);
    assert.match(mission.primaryObjective || "", /기습/, label);
    assert.match(objectives, /\d+분 안에 .+ 본진 건물 모두 파괴/, `${label}: ${objectives}`);
    assert.ok(!/시 방향/.test(objectives), objectives);
    if (race === "Terran") fs.copyFileSync(scx, path.join(DIR, "raid-sample.scx"));
  }
});

test("check-mission reports a raid whose base location misses buildings, or with no revealer", async () => {
  const scx = path.join(DIR, "raid-sample.scx");
  assert.ok(fs.existsSync(scx), "the first test did not build a raid");
  const s = chkOf(scx), buf = fs.readFileSync(scx);

  // Shrink the base location to one corner tile.
  const victory = triggers(s).find(t => t.acts.some(a => a.type === 1));
  const loc = victory.conds[0].loc;
  const m = s["MRGN"], at = buf.indexOf(m);
  assert.ok(at > 0, "MRGN not found as stored bytes");
  const small = Buffer.from(buf);
  const o = at + (loc - 1) * 20;
  small.writeUInt32LE(0, o); small.writeUInt32LE(0, o + 4); small.writeUInt32LE(32, o + 8); small.writeUInt32LE(32, o + 12);
  fs.writeFileSync(path.join(DIR, "raid-small-zone.scx"), small);
  let r = scxTool("check-mission", path.join(DIR, "raid-small-zone.scx"));
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /본진 로케이션 밖/);

  // Turn every revealer into a marine of the player's.
  const u = s["UNIT"], ua = buf.indexOf(u);
  const noSight = Buffer.from(buf);
  let changed = 0;
  for (let p = 0; p + 36 <= u.length; p += 36) if (noSight.readUInt16LE(ua + p + 8) === REVEALER) { noSight.writeUInt16LE(0, ua + p + 8); changed++; }
  assert.ok(changed > 0);
  fs.writeFileSync(path.join(DIR, "raid-no-sight.scx"), noSight);
  r = scxTool("check-mission", path.join(DIR, "raid-no-sight.scx"));
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /맵 리빌러가 없음/);
});
