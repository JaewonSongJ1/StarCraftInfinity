// T121: who the player fights in each offered mission (P019; rules from T120, the rule table's opponentMix).
//   - early missions are another race 1:1 only
//   - an eliminated race never comes back as a side, nor do the turncoats that split from it
//   - late missions have two camps; with one enemy race left, its main force and a splinter of that race (ffa)
//   - the middle mixes in turncoats of the player's race (mirror, ffa, coalition) at about the rule table's rate
//   - a coalition pairs a turncoat with a living faction from its alliesWith, as allies (same team)
//   - a late commando (no two camps allowed) becomes an annihilation; a city lost to a rebellion is retaken from
//     that turncoat
//   - debugComposition builds a mirror / coalition mission whose built-in briefing names the turncoats and says
//     how the sides stand
//   - until T122 (KinScxReady false, as the server runs now) no turncoat side and no rebellion side is picked
// The offers come from the shared local server's real campaign; the composition is applied by
// "ScxTool briefing-data <ws> <scenario> composition <world.json> <turns> [nodeId composition]".
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call, forceableNode } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");
const DIR = path.join(LOCAL_WS, "..", "mission-composition");
const USER_ID = "composition121";
const USER = { "X-User-Id": USER_ID };
const SC = "taros_iv";

const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", SC, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
const traitor = id => scenario.traitorFactions.find(t => t.id === id);
const factionRace = id => (scenario.factions.find(f => f.id === id) || {}).race;

// kin: as after T122, when the .scx builds turncoat sides (MissionComposition.KinScxReady, on since T122);
// kin=false passes "nokin": the switch off, as before T122.
function compose(world, turns, force, kin = true) {
  const f = path.join(DIR, `world-${process.hrtime.bigint()}.json`);
  fs.writeFileSync(f, JSON.stringify(world));
  const r = spawnSync("dotnet", [SCXTOOL, "briefing-data", LOCAL_WS, SC, "composition", f, String(turns), ...(force || []), ...(kin ? ["kin"] : ["nokin"])], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}

async function startWorld(race) {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race, missionLimit: 10, enableVoice: false } });
  assert.equal(r.status, 200, r.text);
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER });
  assert.equal(st.status, 200, st.text);
  // T133: a new campaign draws its layout; these checks use the written one (scenario.json owners), as before T133.
  const w = st.json.worldState;
  for (const n of w.nodes) n.owner = scenario.nodes.find(d => d.id === n.id).owner;
  return w;
}

// The offers of the plan, each on a city of a living enemy, as the plan would be at mission n of 10.
function at(world, completed, { eliminate = [] } = {}) {
  const w = JSON.parse(JSON.stringify(world));
  w.completedMissions = completed;
  for (const n of w.nodes) if (eliminate.includes(n.owner)) n.owner = w.playerFactionId;
  const enemyNodes = w.nodes.filter(n => n.owner !== w.playerFactionId);
  w.currentTurnPlan.missionOffers.forEach((o, i) => {
    o.nodeId = enemyNodes[i % enemyNodes.length].id;
    o.missionRole = "";
    o.alliedCpuRace = "";
    // T133: a drawn start may offer a three-way mission (ffa by its type); the rates below are for the other types
    if (o.missionType === "ally_rescue_defense" || o.missionType === "three_way_choice") o.missionType = "annihilation";
  });
  return w;
}

const flat = turns => turns.flat();

test.before(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
});

test.after(async () => {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
});

test("early missions are another race 1:1 and never the player's race", async () => {
  const world = await startWorld("Terran");
  for (const completed of [0, 1]) {
    for (const o of flat(compose(at(world, completed), 30))) {
      assert.equal(o.phase, "Early");
      assert.equal(o.composition, "vs_other", JSON.stringify(o));
      assert.equal(o.slots.length, 1);
      assert.notEqual(o.slots[0].race, "Terran");
      assert.equal(o.slots[0].isTraitor, false);
    }
  }
});

test("an eliminated race never comes back, nor its turncoats; one race left late is its main force and a splinter", async () => {
  const world = await startWorld("Terran");
  for (const completed of [4, 5, 8, 9]) {
    const offers = flat(compose(at(world, completed, { eliminate: ["kalax_brood"] }), 40));
    for (const o of offers) {
      for (const s of o.slots) {
        assert.notEqual(s.race, "Zerg", `Zerg side after the Zerg were eliminated: ${JSON.stringify(o)}`);
        assert.notEqual(s.factionId, "kalax_brood");
      }
      if (o.phase === "Late") {
        assert.equal(o.slots.length, 2, `late with one camp: ${JSON.stringify(o)}`);
        assert.ok(["ffa", "coalition"].includes(o.composition));
      }
    }
    if (completed >= 8) {
      // Protoss only: Protoss main force + a Protoss splinter fighting each other, or Terran turncoats allied with
      // the Protoss (their alliesWith); never two map factions.
      for (const o of offers) {
        assert.equal(o.slots[0].factionId, "orin_conclave", JSON.stringify(o));
        const t = traitor(o.slots[1].traitorId);
        assert.ok(t, `second camp is not a turncoat: ${JSON.stringify(o)}`);
        if (o.composition === "ffa") {
          assert.equal(t.race, "Protoss", JSON.stringify(o));
          assert.notEqual(o.slots[1].team, o.slots[0].team);
          assert.match(o.sentence, /서로도 싸우는/);
        } else {
          assert.equal(t.race, "Terran");
          assert.ok(t.alliesWith.includes("orin_conclave"));
          assert.equal(o.slots[1].team, o.slots[0].team);
        }
      }
    }
  }
});

test("the middle mixes in turncoats of the player's race at about the rule table's rate", async () => {
  const world = await startWorld("Terran");
  const offers = flat(compose(at(world, 4), 150)).filter(o => o.composition);
  assert.ok(offers.length > 200, `only ${offers.length} offers`);
  for (const o of offers) assert.equal(o.phase, "Middle");
  const count = c => offers.filter(o => o.composition === c).length / offers.length;
  // Rule table: vs_other 65, mirror 10, ffa 15, coalition 10 (missions that cannot have two camps shift the share).
  assert.ok(count("vs_other") > 0.45 && count("vs_other") < 0.85, `vs_other ${count("vs_other")}`);
  for (const c of ["mirror", "ffa", "coalition"]) assert.ok(count(c) > 0.02 && count(c) < 0.3, `${c} ${count(c)}`);
  const kin = offers.filter(o => o.slots.some(s => s.isTraitor && s.race === "Terran")).length / offers.length;
  assert.ok(kin > 0.12 && kin < 0.4, `kin share ${kin}`);
  for (const o of offers) {
    if (o.composition === "mirror") {
      assert.equal(o.slots.length, 1);
      assert.equal(traitor(o.slots[0].traitorId).race, "Terran");
      assert.equal(traitor(o.slots[0].traitorId).splitFrom, world.playerFactionId);
    }
    if (o.composition === "coalition") {
      const [a, b] = o.slots;
      assert.equal(a.team, b.team);
      assert.ok(traitor(b.traitorId).alliesWith.includes(a.factionId), JSON.stringify(o));
      assert.match(o.sentence, /손잡고/);
      assert.match(o.lineup, /JOINED HANDS/);
    }
    if (o.composition === "ffa") assert.notEqual(o.slots[0].team, o.slots[1].team);
    // A map side is never of the player's race.
    for (const s of o.slots) if (!s.isTraitor) assert.notEqual(factionRace(s.factionId), "Terran");
  }
});

test("a late commando becomes an annihilation, and a city lost to a rebellion is retaken from that turncoat", async () => {
  const world = await startWorld("Zerg");
  const w = at(world, 8);
  w.currentTurnPlan.missionOffers.forEach(o => { o.missionType = "commando"; });
  for (const o of flat(compose(w, 5))) {
    assert.equal(o.missionType, "annihilation");
    assert.equal(o.slots.length, 2);
  }
  // A rebellion: the city belongs to its neighbour, held by Zerg turncoats.
  const r = at(world, 4);
  const offer = r.currentTurnPlan.missionOffers[0];
  const node = r.nodes.find(n => n.id === offer.nodeId);
  const rebel = scenario.traitorFactions.find(t => t.race === "Zerg");
  node.rebelTraitorId = rebel.id;
  offer.missionType = "annihilation";
  const o = compose(r, 1)[0][0];
  assert.equal(o.composition, "coalition");
  assert.equal(o.slots[1].traitorId, rebel.id);
  assert.equal(o.slots[0].factionId, node.owner);
  offer.missionType = "commando";
  const c = compose(r, 1)[0][0];
  assert.equal(c.composition, "mirror");
  assert.equal(c.slots[0].traitorId, rebel.id);
});

test("forced compositions name every side and say how they stand", async () => {
  const world = await startWorld("Protoss");
  const w = at(world, 5);
  const nodeId = w.currentTurnPlan.missionOffers[0].nodeId;
  w.currentTurnPlan.missionOffers[0].missionType = "annihilation";
  const pick = (comp) => compose(w, 1, [nodeId, comp])[0].find(o => o.nodeId === nodeId);
  const m = pick("mirror");
  assert.equal(m.composition, "mirror");
  const mt = traitor(m.slots[0].traitorId);
  assert.equal(mt.race, "Protoss");
  assert.ok(m.sentence.includes(mt.name), m.sentence);
  assert.ok(m.lineup.includes(mt.name) && /MIRROR MATCH/.test(m.lineup) && m.lineup.includes(mt.leader.name), m.lineup);
  const f = pick("ffa");
  assert.equal(f.composition, "ffa");
  assert.match(f.lineup, /THREE SIDES/);
  for (const s of f.slots) assert.ok(f.lineup.includes(s.name));
});

test("a debugComposition mission's built-in briefing names the turncoats", async () => {
  await startWorld("Terran");
  for (const comp of ["mirror", "coalition"]) {
    const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: "10" });
    const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: 10 } });
    assert.equal(w.status, 200, w.text);
    const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER });
    const ws = st.json.worldState;
    const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId: SC, nodeId: forceableNode(ws), missionLimit: 10, enableVoice: false, debugMissionType: "annihilation", debugComposition: comp } });
    assert.equal(r.status, 200, r.text);
    const after = (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState;
    const offer = after.currentTurnPlan.missionOffers.find(o => o.nodeId === after.selectedNodeId);
    assert.equal(offer.composition, comp, JSON.stringify(offer));
    assert.equal(after.lastMissionComposition, comp);
    const t = traitor(offer.enemySlots.find(s => s.isTraitor).traitorId);
    const dir = path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", SC, "generated_specs");
    const spec = JSON.parse(fs.readFileSync(path.join(dir, `EP02_M0${after.completedMissions + 1}_Terran.json`), "utf8"));
    const text = spec.briefing.script.events.map(e => e.ko || "").join(" ");
    assert.ok(text.includes(t.name), `${t.name} not in: ${text}`);
    if (comp === "coalition") assert.match(text, /손잡고/);
  }
});

test("the conference check wants the turncoats named and the relation kept", () => {
  const check = (...a) => {
    const r = spawnSync("dotnet", [SCXTOOL, "lineup-check", ...a], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  assert.match(check("mirror", "개문 교단", "", "적이 몰려옵니다.|막아라."), /개문 교단.*말하지 않음/);
  assert.equal(check("mirror", "개문 교단", "", "개문 교단이 등을 돌렸습니다."), "");
  assert.match(check("coalition", "", "칼락스 군체|해방전선", "칼락스 군체와 해방전선은 서로 싸우는 사이다."), /서로 싸운다/);
  assert.equal(check("coalition", "", "칼락스 군체|해방전선", "둘이 손잡고 온다."), "");
  assert.match(check("ffa", "", "칼락스 군체|개문 교단", "칼락스 군체와 개문 교단이 동맹을 맺었다."), /동맹이라고/);
  // the player's own allies may be called allies in a three-sided mission
  assert.equal(check("ffa", "", "칼락스 군체|개문 교단", "우리 동맹군이 온다. 칼락스 군체를 쳐라."), "");
});

test("until the map builds the sides of a composition, every offer keeps its old form", async () => {
  const world = await startWorld("Terran");
  for (const [completed, opts] of [[4, {}], [5, {}], [8, {}], [8, { eliminate: ["kalax_brood"] }]]) {
    const w = at(world, completed, opts);
    w.nodes.find(n => n.id === w.currentTurnPlan.missionOffers[0].nodeId).rebelTraitorId = scenario.traitorFactions.find(t => t.race === "Terran").id;
    // as the turn director makes them (since T122 the server's own plan has compositions already)
    for (const o of w.currentTurnPlan.missionOffers) Object.assign(o, { composition: "", enemySlots: [] });
    const before = Object.fromEntries(w.currentTurnPlan.missionOffers.map(o => [o.nodeId, o]));
    for (const o of flat(compose(w, 30, null, false))) {
      const b = before[o.nodeId];
      assert.equal(o.composition, "", JSON.stringify(o));
      assert.deepEqual(o.slots, []);
      assert.deepEqual([o.missionType, o.enemyRace1, o.enemyRace2, o.enemyAlliedCoalition, o.overview],
        [b.missionType, b.enemyRace1, b.enemyRace2, b.enemyAlliedCoalition, b.overview]);
    }
  }
});

test("a historical enemy alliance is left as the turn director made it", async () => {
  const world = await startWorld("Terran");
  const w = at(world, 8);
  const o0 = w.currentTurnPlan.missionOffers[0];
  Object.assign(o0, { composition: "", enemySlots: [], missionType: "annihilation", historicalAlliance: true, allianceLabel: "헬리온 vs 칼락스·오린 연합", enemyAlliedCoalition: true, enemyRace1: "Zerg", enemyRace2: "Protoss", overview: "칼락스·오린 연합군이 맞선다." });
  const o = compose(w, 1)[0].find(x => x.nodeId === o0.nodeId);
  assert.equal(o.composition, "");
  assert.deepEqual([o.enemyAlliedCoalition, o.enemyRace1, o.enemyRace2, o.overview], [true, "Zerg", "Protoss", "칼락스·오린 연합군이 맞선다."]);
  assert.equal(o.allianceLabel, "헬리온 vs 칼락스·오린 연합");
  // T124: an alliance label the AI wrote is not history: the composition decides, and the label follows it.
  const w2 = at(world, 8);
  w2.currentTurnPlan.missionOffers.forEach(x => Object.assign(x, { missionType: "annihilation", historicalAlliance: false, allianceLabel: "즉석 연합", enemyAlliedCoalition: true }));
  const decided = flat(compose(w2, 20));
  for (const x of decided) {
    assert.ok(["ffa", "coalition"].includes(x.composition), JSON.stringify(x));
    if (x.composition === "coalition") assert.equal(x.allianceLabel, `${x.slots[0].name} · ${x.slots[1].name} 연합`);
    else assert.equal(x.allianceLabel, "");
  }
  assert.ok(decided.some(x => x.composition === "ffa") && decided.some(x => x.composition === "coalition"));
});

test("over a campaign the briefing talks about as many enemy sides as the map has computer enemies", async () => {
  for (const race of ["Terran", "Protoss"]) {
    await startWorld(race);
    for (let n = 2; n <= 10; n++) {
      const qs = new URLSearchParams({ scenarioId: SC, debugWin: "true", missionLimit: "10" });
      const w = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome: "victory", mode: "analyze", missionLimit: 10 } });
      assert.equal(w.status, 200, w.text);
      const ws = (await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER })).json.worldState;
      if (ws.endingReached) break;
      const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId: SC, nodeId: ws.selectedNodeId, missionLimit: 10, enableVoice: false } });
      assert.equal(r.status, 200, r.text);
      const spec = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", SC, "generated_specs", `${r.json.missionId}_${race}.json`), "utf8"));
      const enemies = spec.players.filter(p => p.type === "Computer" && p.force !== 0);
      assert.ok(Array.isArray(r.json.briefingEnemySides), r.text);
      assert.equal(r.json.briefingEnemySides.length, enemies.length,
        `${race} ${r.json.missionId} ${r.json.missionType}: briefing ${r.json.briefingEnemySides} / map ${enemies.map(p => p.race + ":f" + p.force)}`);
    }
  }
});
