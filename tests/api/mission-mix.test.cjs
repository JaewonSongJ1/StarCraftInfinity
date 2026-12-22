// T032: which missions a campaign offers and the rules of each type.
//   - annihilation is at least half of every turn's offers (the most offered type over a campaign)
//   - the non-annihilation type the player just won is not offered again the next turn
//   - the allied support squad (player 4) is in the first two missions only, unless an effect grants it
//   - survival holds 20 minutes and is not won the moment it starts (the countdown is really set)
//   - resource quota asks for 10,000 minerals, 5,000 gas, or both, and the spec records which
// Uses the shared local server (debug mode): "debugWin" wins a mission, "debugMissionType" builds the
// chosen city as a given mission type.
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
const DIR = path.join(LOCAL_WS, "..", "mission-mix");
const USER_ID = "missionmix";
const USER = { "X-User-Id": USER_ID };

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1" });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

// The last section of each name in scenario.chk, as StarCraft reads it.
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

const unitOwners = s => {
  const u = s["UNIT"], owners = [];
  for (let p = 0; p + 36 <= u.length; p += 36) owners.push(u.readUInt8(p + 16));
  return owners;
};

function triggers(s) {
  const t = s["TRIG"], out = [];
  for (let p = 0; p + 2400 <= t.length; p += 2400) {
    const conds = [], acts = [];
    for (let i = 0; i < 16; i++) {
      const c = p + i * 20, type = t.readUInt8(c + 15);
      if (type) conds.push({ type, group: t.readUInt32LE(c + 4), amount: t.readUInt32LE(c + 8), cmp: t.readUInt8(c + 14), res: t.readUInt8(c + 16) });
    }
    for (let i = 0; i < 64; i++) {
      const a = p + 320 + i * 32, type = t.readUInt8(a + 26);
      if (type) acts.push({ type, time: t.readUInt32LE(a + 12), number: t.readUInt8(a + 27) });
    }
    out.push({ conds, acts });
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

async function state(scenarioId) {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${scenarioId}`, { headers: USER });
  assert.equal(st.status, 200, st.text);
  return st.json.worldState;
}

async function start(scenarioId, race) {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

async function win(scenarioId) {
  const qs = new URLSearchParams({ scenarioId, debugWin: "true", missionLimit: "10" });
  const r = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId, outcome: "victory", mode: "analyze", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return state(scenarioId);
}

async function next(scenarioId, nodeId, extra = {}) {
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId, nodeId, missionLimit: 10, enableVoice: false, ...extra } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// The spec the server saved for this mission (campaign/users/<user>/.../generated_specs/<id>_<race>.json).
function savedSpec(scenarioId, fileHint) {
  const found = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name === fileHint && f.includes(USER_ID) && f.includes(scenarioId) && f.includes("generated_specs")) found.push(f);
    }
  };
  walk(path.join(LOCAL_WS, "campaign"));
  assert.equal(found.length, 1, `spec ${fileHint}: ${found.join(", ")}`);
  return JSON.parse(fs.readFileSync(found[0], "utf8"));
}

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test.after(async () => {
  for (const scenarioId of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
});

test("over campaigns annihilation is at least half of each turn's offers and a won side mission is not offered again", async () => {
  const counts = {};
  let turns = 0, repeatsChecked = 0, squadChecked = 0;
  for (const [scenarioId, race] of [["taros_iv", "Terran"], ["earth_invasion", "Zerg"], ["taros_iv", "Protoss"]]) {
    const first = await start(scenarioId, race);
    // EP01: the support squad is there.
    assert.ok(unitOwners(chkOf(await download(first, `${scenarioId}-${race}-1.scx`))).includes(3), "EP01 has no support squad");
    let lastType = (await state(scenarioId)).currentMission?.missionType || "annihilation";
    for (let ep = 2; ep <= 7; ep++) {
      const ws = await win(scenarioId);
      if (ws.endingReached) break;
      const offers = ws.currentTurnPlan.missionOffers;
      assert.ok(offers.length > 0);
      const types = offers.map(o => o.missionType);
      const annihilation = types.filter(t => t === "annihilation").length;
      assert.ok(annihilation * 2 >= offers.length, `${scenarioId} EP${ep}: ${types.join(", ")}`);
      if (lastType !== "annihilation") {
        assert.ok(!types.includes(lastType), `${scenarioId} EP${ep}: ${lastType} was just won but is offered again (${types.join(", ")})`);
        repeatsChecked++;
      }
      for (const t of types) counts[t] = (counts[t] || 0) + 1;
      turns++;
      // Play a side mission when one is offered, so the next turn has a type to keep out.
      const pick = offers.find(o => o.missionType !== "annihilation") || offers[0];
      const built = await next(scenarioId, pick.nodeId);
      lastType = pick.missionType;
      const owners = unitOwners(chkOf(await download(built, `${scenarioId}-${race}-${ep}.scx`)));
      const granted = (ws.activeEffects || []).some(e => e.extraRescueSquad);
      assert.equal(owners.includes(3), ep <= 2 || granted, `${scenarioId} EP${ep}: support squad ${owners.includes(3) ? "present" : "missing"} (effect: ${granted})`);
      squadChecked++;
    }
  }
  assert.ok(turns >= 10, `only ${turns} turns`);
  assert.ok(repeatsChecked >= 3, `a side mission was won only ${repeatsChecked} times: ${JSON.stringify(counts)}`);
  assert.ok(squadChecked >= 10);
  const most = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(most, "annihilation", JSON.stringify(counts));
});

test("survival holds 20 minutes and is not won when it starts", async () => {
  await start("taros_iv", "Terran");
  const ws = await win("taros_iv");
  const built = await next("taros_iv", ws.selectedNodeId, { debugMissionType: "survival" });
  const scx = await download(built, "survival.scx");
  const check = scxTool("check-mission", scx);
  assert.equal(check.status, 0, check.out);
  const trig = triggers(chkOf(scx));
  const set = trig.flatMap(t => t.acts).filter(a => a.type === 14);
  assert.ok(set.some(a => a.time === 1200 && a.number === 7), `no "set countdown to 1200": ${JSON.stringify(set)}`);
  // Every trigger that reads the countdown also waits a few seconds, so it never fires before the timer runs.
  for (const t of trig.filter(t => t.conds.some(c => c.type === 1))) {
    assert.ok(t.conds.some(c => c.type === 12 && c.cmp === 0 && c.amount >= 1), JSON.stringify(t.conds));
  }
  const victory = trig.filter(t => t.acts.some(a => a.type === 1));
  assert.ok(victory.some(t => t.conds.some(c => c.type === 1)), "survival victory does not wait for the countdown");
});

test("check-mission reports a mission that is won the moment it starts", async () => {
  const scx = path.join(DIR, "survival.scx");
  const bad = path.join(DIR, "instant-win.scx");
  fs.copyFileSync(scx, bad);
  // Turn every "Set Countdown Timer" into a no-op comment: the countdown stays at 0 and "timer at most 0" is true.
  const buf = fs.readFileSync(bad);
  const t = chkOf(scx)["TRIG"];
  const at = buf.indexOf(t);
  assert.ok(at > 0, "TRIG not found as stored bytes (map is expected uncompressed)");
  let changed = 0;
  for (let p = 0; p + 2400 <= t.length; p += 2400) {
    for (let i = 0; i < 64; i++) {
      const a = at + p + 320 + i * 32;
      if (buf.readUInt8(a + 26) === 14) { buf.writeUInt8(47, a + 26); changed++; } // 47 = Comment
    }
  }
  assert.ok(changed > 0);
  fs.writeFileSync(bad, buf);
  const r = scxTool("check-mission", bad);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /시작 10초 만에 승리 조건이 이미 참/);
});

test("resource quota asks for 10,000 minerals, 5,000 gas or both, and the spec records which", async () => {
  const expect = { minerals: [10000, 0], gas: [0, 5000], both: [10000, 5000] };
  for (const [focus, [ore, gas]] of Object.entries(expect)) {
    await start("earth_invasion", "Terran");
    const ws = await win("earth_invasion");
    const built = await next("earth_invasion", ws.selectedNodeId, { debugMissionType: "resource_quota", debugResourceFocus: focus });
    const scx = await download(built, `quota-${focus}.scx`);
    const check = scxTool("check-mission", scx);
    assert.equal(check.status, 0, check.out);
    const victory = triggers(chkOf(scx)).filter(t => t.acts.some(a => a.type === 1));
    const acc = victory.flatMap(t => t.conds).filter(c => c.type === 4);
    const oreCond = acc.find(c => c.res === 0), gasCond = acc.find(c => c.res === 1);
    assert.equal(oreCond ? oreCond.amount : 0, ore, `${focus}: ${JSON.stringify(acc)}`);
    assert.equal(gasCond ? gasCond.amount : 0, gas, `${focus}: ${JSON.stringify(acc)}`);
    const after = await state("earth_invasion");
    const spec = savedSpec("earth_invasion", `EP02_M02_${after.playerRace}.json`);
    assert.equal(spec.typeConfig.resourceFocus, focus);
    assert.equal(spec.typeConfig.targetOre ?? 0, ore);
    assert.equal(spec.typeConfig.targetGas ?? 0, gas);
    const text = JSON.stringify(after.currentMission);
    if (ore) assert.match(text, /미네랄 10,000/);
    if (gas) assert.match(text, /가스 5,000/);
  }
});
