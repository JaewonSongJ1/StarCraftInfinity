// T120 (P019): traitor factions in the race scenarios and the opponent mix in the rule table.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const read = rel => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
const RACE_SCENARIOS = ["taros_iv", "valkarion_sector", "earth_invasion"];
const RACES = ["Terran", "Zerg", "Protoss"];
const BANNED_PORTRAITS = new Set([16, 20, 75, 77, 79, 87, 151]);
const TRAITS = new Set(read("scenarios/character_traits.json").traits.map(t => t.id));
const COMPOSITIONS = ["vs_other", "mirror", "ffa", "coalition"];

for (const id of RACE_SCENARIOS) {
  test(`${id}: every race has 1-2 traitor factions that point at real factions`, () => {
    const sc = read(`scenarios/${id}/scenario.json`);
    const byId = Object.fromEntries(sc.factions.map(f => [f.id, f]));
    const list = sc.traitorFactions;
    assert.ok(Array.isArray(list) && list.length, "traitorFactions");
    for (const race of RACES) {
      const n = list.filter(t => t.race === race).length;
      assert.ok(n >= 1 && n <= 2, `${race}: ${n}`);
    }
    const ids = new Set(sc.factions.map(f => f.id));
    const colors = new Set(sc.factions.map(f => f.color.toLowerCase()));
    for (const t of list) {
      assert.ok(!ids.has(t.id), `${t.id} repeats an id`);
      ids.add(t.id);
      assert.ok(byId[t.splitFrom], `${t.id} splitFrom ${t.splitFrom}`);
      assert.equal(byId[t.splitFrom].race, t.race, `${t.id} race`);
      assert.ok(["brainwashed", "cult", "rebel"].includes(t.kind), `${t.id} kind ${t.kind}`);
      assert.ok(["early", "mid", "late"].includes(t.earliestPhase), `${t.id} earliestPhase`);
      for (const k of ["name", "nameEn", "summary", "summaryEn", "motive", "emblem", "allianceNote"]) assert.ok(t[k], `${t.id} ${k}`);
      assert.match(t.color, /^#[0-9a-f]{6}$/i);
      assert.ok(!colors.has(t.color.toLowerCase()), `${t.id} color is a map faction's color`);
      for (const a of t.alliesWith) {
        assert.ok(byId[a], `${t.id} alliesWith ${a}`);
        assert.notEqual(byId[a].race, t.race, `${t.id} allies with its own race`);
      }
      const l = t.leader;
      assert.ok(l && l.id && l.name && l.title && l.speechStyle, `${t.id} leader`);
      assert.ok(Number.isInteger(l.portraitUnitId) && !BANNED_PORTRAITS.has(l.portraitUnitId), `${t.id} portrait`);
      assert.ok(["formal", "informal"].includes(l.speechRegister), `${t.id} speechRegister`);
      for (const tr of l.traits) assert.ok(TRAITS.has(tr), `${t.id} trait ${tr}`);
    }
  });
}

test("the rule table's opponentMix: known compositions, weights that add up to 1, late needs two camps", () => {
  const mix = read("scenarios/mission_difficulty_profiles.json").opponentMix;
  assert.deepEqual(Object.keys(mix.compositions).sort(), COMPOSITIONS.slice().sort());
  for (const [phase, p] of Object.entries(mix.phases)) {
    const sum = Object.entries(p.weights).reduce((s, [k, w]) => {
      assert.ok(COMPOSITIONS.includes(k), `${phase}: ${k}`);
      return s + w;
    }, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${phase} weights add up to ${sum}`);
  }
  assert.deepEqual(Object.keys(mix.phases.early.weights), ["vs_other"]);
  assert.equal(mix.phases.late.minCamps, 2);
  for (const k of Object.keys(mix.phases.late.weights)) assert.equal(mix.compositions[k].camps, 2, `late uses ${k}`);
  for (const [type, list] of Object.entries(mix.missionTypeLimits)) {
    if (type === "note") continue;
    for (const k of list) assert.ok(COMPOSITIONS.includes(k), `${type}: ${k}`);
  }
});
