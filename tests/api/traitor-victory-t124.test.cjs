// T124: a turncoat faction (traitorFactions, T120/T121) exists only in its mission. Winning or losing a mission
// against one leaves no trace of its id in the campaign: no diplomatic relation, no choice tag, no owner, no
// region; the result may name it. The three-way focus (the side the player crushed) is where a turncoat id used to
// reach the diplomacy table.
// Uses the shared local server (debug mode): "debugComposition" puts turncoats in the mission whatever the switch.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const USER_ID = "traitorwin124";
const USER = { "X-User-Id": USER_ID };
const SC = "taros_iv";

const scenario = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", SC, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
const traitorIds = scenario.traitorFactions.map(t => t.id);
const traitorById = id => scenario.traitorFactions.find(t => t.id === id);

async function state() {
  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SC}`, { headers: USER });
  assert.equal(st.status, 200, st.text);
  return st.json.worldState;
}

async function complete(outcome) {
  // debugWin stands in for the replay; with outcome "defeat" the mission is lost (retry)
  const qs = new URLSearchParams({ scenarioId: SC, missionLimit: "10", debugWin: "true" });
  const r = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SC, outcome, mode: "analyze", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// T137: an offer without an allied computer player. Such a mission (ally rescue, or an offer that keeps its allied
// partner) keeps its old form by the T121 rule, so a forced composition does not apply to it; which offers have one
// depends on the start layout, drawn anew each campaign since T133.
async function next(extra) {
  const ws = await state();
  const offers = ws.currentTurnPlan.missionOffers;
  const plain = offers.find(o => o.missionType !== "ally_rescue_defense" && !o.alliedCpuRace);
  assert.ok(plain, "no offer without an allied computer player: " + JSON.stringify(offers.map(o => [o.nodeId, o.missionType, o.alliedCpuRace])));
  const r = await call(B, "POST", "/api/generate-next-mission", { headers: USER, body: { scenarioId: SC, nodeId: plain.nodeId, missionLimit: 10, enableVoice: false, ...extra } });
  assert.equal(r.status, 200, r.text);
  return state();
}

// Every part of the saved campaign but the offers and the mission at hand (those name their turncoat sides on purpose)
// and a city's rebel marker (a turncoat that holds the city, T121).
function assertNoTraitorIds(ws, where) {
  const { currentTurnPlan, currentMission, ...rest } = ws;
  rest.nodes = rest.nodes.map(({ rebelTraitorId, ...n }) => n);
  const text = JSON.stringify(rest);
  for (const id of traitorIds) assert.ok(!text.includes(id), `${where}: ${id} in the campaign state`);
  for (const rel of ws.diplomacy) for (const id of [rel.factionA, rel.factionB]) assert.ok(scenario.factions.some(f => f.id === id), `${where}: relation with ${id}`);
  const choicesFile = path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", SC, "player_choices.json");
  if (fs.existsSync(choicesFile)) {
    const choices = fs.readFileSync(choicesFile, "utf8");
    for (const id of traitorIds) assert.ok(!choices.toLowerCase().includes(id.toLowerCase()), `${where}: ${id} in the choices`);
  }
}

test.after(async () => {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
});

test("winning and losing against turncoats leaves no turncoat id in the campaign", async (t) => {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SC } });
  const start = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SC, race: "Terran", missionLimit: 10, enableVoice: false } });
  assert.equal(start.status, 200, start.text);
  await complete("victory");

  // A three-way mission whose first side is a turncoat: the simulated win crushes slot 1, the turncoat.
  let ws = await next({ debugMissionType: "three_way_choice", debugComposition: "mirror" });
  const focus = ws.currentMission.slotFactionIds["1"];
  // Before T122 the map is built from map factions only, so no turncoat id reaches the mission (T124 merges with T122).
  if (!traitorIds.includes(focus)) { t.skip(`the map builds no turncoat side yet (slot 1 is ${focus}): needs T122`); return; }
  const won = await complete("victory");
  ws = await state();
  assertNoTraitorIds(ws, "three-way win");
  const choices = JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "campaign", "users", USER_ID, "scenarios", SC, "player_choices.json"), "utf8"));
  const last = choices.choices[choices.choices.length - 1];
  assert.match(last.diplomacyEffect, new RegExp(`${traitorById(focus).name} 집중 격파`), JSON.stringify(last));
  assert.ok(won.ok);

  // A coalition with a turncoat: lost once, then won.
  ws = await next({ debugMissionType: "annihilation", debugComposition: "coalition" });
  assert.ok(Object.values(ws.currentMission.slotFactionIds).some(id => traitorIds.includes(id)), JSON.stringify(ws.currentMission.slotFactionIds));
  const node = ws.currentMission.nodeId;
  await complete("defeat");
  assertNoTraitorIds(await state(), "coalition defeat");
  await complete("victory");
  ws = await state();
  assertNoTraitorIds(ws, "coalition win");
  assert.equal(ws.nodes.find(n => n.id === node).owner, ws.playerFactionId);
});
