// T050: "아군 지원 부대가 합류했습니다!" came up at every victory. Its trigger only asked that the support squad's
// player (a rescuable slot) has no units left, which is also true when the game ends (the other players are
// emptied) or when the squad is killed. Now the player's own units must also be at the squad's spot, and the
// message is never part of a victory trigger.
//   - EP01 and EP02 (with the squad, the user's EP02 timed raid included): the trigger has both conditions, its
//     location covers the squad, and no victory trigger shows the message
//   - EP03 (no squad): no squad units and no such message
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
const DIR = path.join(LOCAL_WS, "..", "support-squad");
const USER = { "X-User-Id": "squadtest" };
const JOINED = "아군 지원 부대가 합류";
const SQUAD_LOC = 8;

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

function sections(scx) {
  const out = path.join(DIR, `chk-${process.hrtime.bigint()}.chk`);
  const r = spawnSync("dotnet", [SCXTOOL, "dump-chk", scx, out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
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

// Triggers with their conditions, actions and texts.
function read(scx) {
  const s = sections(scx);
  const strx = s.STRx, utf8 = new TextDecoder("utf-8");
  const str = id => { if (!id) return ""; const off = strx.readUInt32LE(id * 4), end = strx.indexOf(0, off); return utf8.decode(strx.subarray(off, end < 0 ? strx.length : end)).replace(/[\x01-\x1f]/g, ""); };
  const T = s.TRIG, triggers = [];
  for (let o = 0; o + 2400 <= T.length; o += 2400) {
    const conds = [], acts = [];
    for (let i = 0; i < 16; i++) {
      const c = o + i * 20;
      if (T[c + 15]) conds.push({ loc: T.readUInt32LE(c), group: T.readUInt32LE(c + 4), number: T.readUInt32LE(c + 8), unit: T.readUInt16LE(c + 12), cmp: T[c + 14], type: T[c + 15] });
    }
    for (let i = 0; i < 64; i++) {
      const a = o + 320 + i * 32;
      if (T[a + 26]) acts.push({ type: T[a + 26], text: str(T.readUInt32LE(a + 4)) });
    }
    triggers.push({ conds, acts });
  }
  const units = [];
  for (let i = 0; i + 36 <= s.UNIT.length; i += 36) units.push({ x: s.UNIT.readUInt16LE(i + 4), y: s.UNIT.readUInt16LE(i + 6), id: s.UNIT.readUInt16LE(i + 8), owner: s.UNIT[i + 16] });
  const m = (SQUAD_LOC - 1) * 20;
  const loc = { l: s.MRGN.readUInt32LE(m), t: s.MRGN.readUInt32LE(m + 4), r: s.MRGN.readUInt32LE(m + 8), b: s.MRGN.readUInt32LE(m + 12) };
  const human = [...s.OWNR].indexOf(6), squadSlot = [...s.OWNR].indexOf(3);
  return { triggers, units, loc, human, squadSlot };
}

async function download(json, name) {
  const dl = await call(B, "GET", json.downloadUrl, { headers: USER, raw: true });
  assert.equal(dl.status, 200);
  const scx = path.join(DIR, name);
  fs.writeFileSync(scx, dl.bytes);
  return scx;
}

async function winAndNext(scenarioId, extra = {}) {
  const qs = new URLSearchParams({ scenarioId, debugWin: "true", missionLimit: "10" });
  const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(w.status, 200, w.text);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId, nodeId: st.json.worldState.selectedNodeId, missionLimit: 10, enableVoice: false, ...extra } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

function assertJoinedOnlyWhenFound(scx) {
  const m = read(scx);
  assert.ok(m.squadSlot >= 0, `${scx}: no rescuable slot`);
  const squad = m.units.filter(u => u.owner === m.squadSlot && u.id !== 214);
  assert.ok(squad.length > 0, `${scx}: no squad units`);
  const joined = m.triggers.filter(t => t.acts.some(a => a.text.includes(JOINED)));
  assert.equal(joined.length, 1, `${scx}: ${joined.length} joined triggers`);
  const c = joined[0].conds;
  // The squad's player has no units left (Command, at most 0) ...
  assert.ok(c.some(x => x.type === 2 && x.group === m.squadSlot && x.unit === 229 && x.cmp === 1 && x.number === 0), JSON.stringify(c));
  // ... and the player's own units are at the squad's spot (Bring, at least 1).
  assert.ok(c.some(x => x.type === 3 && x.group === m.human && x.unit === 229 && x.loc === SQUAD_LOC && x.cmp === 0 && x.number === 1), JSON.stringify(c));
  for (const u of squad) assert.ok(u.x >= m.loc.l && u.x <= m.loc.r && u.y >= m.loc.t && u.y <= m.loc.b, `squad unit at (${u.x},${u.y}) outside ${JSON.stringify(m.loc)}`);
  // Never in a victory trigger.
  for (const t of m.triggers.filter(t => t.acts.some(a => a.type === 1))) assert.ok(!t.acts.some(a => a.text.includes(JOINED)), "the victory trigger shows the joined message");
}

test("the support squad's message needs the player at the squad, in EP01 and the EP02 timed raid, and EP03 has no squad (T050)", async () => {
  const scenarioId = "taros_iv";
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
  const first = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(first.status, 200, first.text);
  assertJoinedOnlyWhenFound(await download(first.json, "ep01.scx"));

  // The user's case: an EP02 timed raid.
  const raid = await winAndNext(scenarioId, { debugMissionType: "timed_raid" });
  const raidScx = await download(raid, "ep02_raid.scx");
  assertJoinedOnlyWhenFound(raidScx);
  const check = spawnSync("dotnet", [SCXTOOL, "check-mission", raidScx], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);

  const third = await winAndNext(scenarioId);
  const m = read(await download(third, "ep03.scx"));
  assert.ok(!m.triggers.some(t => t.acts.some(a => a.text.includes(JOINED))), "EP03 still has the joined message");
  assert.equal(m.squadSlot, -1, "EP03 still has a rescuable slot");
});
