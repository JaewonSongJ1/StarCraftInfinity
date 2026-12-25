// T143: the tournament scenario (scenarios/starleague_2001/scenario.json, docs/TOURNAMENT_SCENARIO.md): its data agrees
// with itself. T170: it is a scenario.json now, and the war-campaign readers (the client list, the checker) skip it.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const DIR = path.join(ROOT, "scenarios", "starleague_2001");
const sc = JSON.parse(fs.readFileSync(path.join(DIR, "scenario.json"), "utf8"));

const RACES = ["Terran", "Zerg", "Protoss"];
const STARTS = ["SW", "NW", "NE", "SE"];
const STYLES = ["standard", "rush", "macro"];
const STAGE_ORDER = ["ro16", "ro8", "semi", "final", "final", "final"];

const mapIds = new Set(sc.tournament.maps.map(m => m.id));
const raceOf = new Map(sc.entrants.map(e => [e.name, e.race]));
const stageById = new Map(sc.bracket.stages.map(st => [st.id, st]));
const excluded = new Set(sc.entrants.filter(e => e.excluded).map(e => e.name));

// "ro16.A.g5", "ro8.B.rematch", "semi.A.s2", "final.final.s1"
function resolve(ref) {
  const [stageId, unit, part] = ref.split(".");
  const st = stageById.get(stageId);
  if (!st) return null;
  if (st.groups) {
    const grp = st.groups.find(x => x.id === unit);
    if (!grp) return null;
    if (!part) return grp;
    if (part === "rematch") return grp.rematch;
    return grp.games.find(x => x.id === part) || (grp.rematch && grp.rematch.games.find(x => x.id === part)) || null;
  }
  const se = st.series.find(x => x.id === unit);
  if (!se) return null;
  if (!part) return se;
  const set = se.sets.find(x => `s${x.set}` === part);
  return set ? Object.assign({ a: se.a, b: se.b }, set) : null;
}

test("the tournament is a scenario.json of type tournament; the client list and the checker leave it to the server (T170)", () => {
  assert.equal(fs.existsSync(path.join(DIR, "scenario.tournament.json")), false, "the old draft file is back");
  assert.equal(sc.type, "tournament");
  assert.equal(sc.id, "starleague_2001");
  assert.ok(Number.isInteger(sc.order), "no order");
  assert.notEqual(sc.status, "in_development");
  // the screen before the server answers lists war campaigns only, with the ones in development last
  const { loadScenarios } = require(path.join(ROOT, "scripts", "build-client-scenarios.cjs"));
  const list = loadScenarios();
  assert.ok(!list.some(x => x.id === sc.id), "the tournament is in client/data/scenarios.js");
  assert.equal(list.at(-1).id, "three_kingdoms");
  const firstDev = list.findIndex(x => x.status === "in_development");
  assert.ok(firstDev < 0 || list.slice(firstDev).every(x => x.status === "in_development"), "a public scenario after one in development");
  const { isWarScenarioFile } = require(path.join(ROOT, ".claude", "skills", "scenario-authoring", "check-scenario.cjs"));
  assert.equal(isWarScenarioFile(path.join(DIR, "scenario.json")), false);
  assert.equal(isWarScenarioFile(path.join(ROOT, "scenarios", "taros_iv", "scenario.json")), true);
  // the hiding switch is gone: the server reads no such setting, and the guides say it is public online
  assert.ok(!fs.readFileSync(path.join(ROOT, "tools", "ScxTool", "Tournament", "TournamentRepository.cs"), "utf8").includes("SCX_TOURNAMENT_PREVIEW"), "the server still reads the switch");
  assert.ok(!/온라인에서는 늘 숨/.test(fs.readFileSync(path.join(ROOT, "docs", "DEPLOY_GUIDE.md"), "utf8")), "DEPLOY_GUIDE still hides it online");
  assert.ok(!/온라인 모드에서는 이 값과 상관없이 늘 숨긴다/.test(fs.readFileSync(path.join(ROOT, "docs", "TOURNAMENT_SCENARIO.md"), "utf8")), "the spec still hides it online");
});

test("entrants, maps and the real bracket agree", () => {
  assert.equal(sc.entrants.length, 16);
  for (const e of sc.entrants) assert.ok(RACES.includes(e.race), e.name);
  for (const st of sc.bracket.stages) {
    for (const grp of st.groups || []) {
      const wins = Object.fromEntries(grp.members.map(n => [n, 0]));
      for (const x of grp.games) {
        assert.ok(x.map === null || mapIds.has(x.map), `${st.id}.${grp.id}.${x.id} map`);
        assert.ok(grp.members.includes(x.a) && grp.members.includes(x.b), `${st.id}.${grp.id}.${x.id} players`);
        assert.ok([x.a, x.b].includes(x.winner), `${st.id}.${grp.id}.${x.id} winner`);
        wins[x.winner]++;
      }
      assert.equal(grp.games.length, 6);
      for (const p of grp.members) assert.equal(grp.games.filter(x => x.a === p || x.b === p).length, 3, `${grp.id} ${p} plays 3`);
      const top = Math.max(...Object.values(wins));
      // Without a rematch the two who advance are the two best records; with one, the first is the best or among the tied.
      if (!grp.rematch) for (const p of grp.advanced) assert.ok(wins[p] >= 2, `${st.id}.${grp.id} ${p}`);
      else assert.ok(grp.advanced.every(p => grp.members.includes(p)));
      assert.ok(wins[grp.advanced[0]] === top || grp.rematch, `${st.id}.${grp.id} first place`);
      for (const x of (grp.rematch && grp.rematch.games) || []) {
        assert.ok(mapIds.has(x.map));
        assert.ok(x.winner === null || [x.a, x.b].includes(x.winner));
      }
    }
    for (const se of st.series || []) {
      const a = se.sets.filter(x => x.winner === se.a).length;
      const b = se.sets.filter(x => x.winner === se.b).length;
      assert.deepEqual(se.score, [a, b], `${st.id}.${se.id} score`);
      assert.equal(se.winner, a > b ? se.a : se.b);
      for (const x of se.sets) assert.ok(mapIds.has(x.map));
    }
  }
});

test("each race's route is six matches, 16강 to the final's third set, all on known maps", () => {
  assert.deepEqual(Object.keys(sc.routes).sort(), RACES.slice().sort());
  for (const race of RACES) {
    const route = sc.routes[race];
    assert.equal(sc.players[race].name, route.player);
    assert.equal(raceOf.get(route.player), race);
    assert.deepEqual(route.matches.map(m => m.stage), STAGE_ORDER, race);
    assert.deepEqual(route.matches.slice(3).map(m => m.set), [1, 2, 3], race);
    const finalOpp = new Set(route.matches.slice(3).map(m => m.opponent.name));
    assert.equal(finalOpp.size, 1, `${race}: one final opponent`);
    for (const m of route.matches) {
      const where = `${race} ${m.id}`;
      assert.ok(mapIds.has(m.map), where);
      assert.equal(raceOf.get(m.opponent.name), m.opponent.race, where);
      assert.notEqual(m.opponent.race, race, `${where}: no mirror match (사용자 결정)`);
      assert.ok(STARTS.includes(m.start.player) && STARTS.includes(m.start.opponent) && m.start.player !== m.start.opponent, where);
      assert.ok(Number.isInteger(m.strength.tier) && STYLES.includes(m.strength.style), where);
      // T162: no commentators' script or talking points: the briefing is made from the stage and the bracketRef
      assert.ok(!("script" in m) && !("talkingPoints" in m), `${where}: the commentators' fields`);
      assert.ok(m.set != null || /^[a-z0-9]+\.[A-Z]\.(g\d+|s\d+)$/.test(m.bracketRef), `${where}: no game number or group for the match name`);
      assert.equal(m.strength.tier, m.stage === "final" ? 5 + m.set : { ro16: 2, ro8: 3, semi: 5 }[m.stage], `${where}: tier`);
      assert.ok(!excluded.has(m.opponent.name), `${where}: excluded entrant`);
      assert.ok(["real", "hypothetical"].includes(m.history.kind), where);
      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(m.history.date), where);
    }
    assert.equal(route.ending.text, `${route.player} 선수가 코카콜라 온게임넷 스타리그에서 우승하였습니다.`);
  }
});

test("each match points at its place in the real bracket, and real results are the bracket's", () => {
  for (const race of RACES) {
    const route = sc.routes[race];
    const swap = new Map((route.bracketEdits.replace || []).map(x => [x.to, x.from]));
    for (const m of route.matches) {
      const where = `${race} ${m.id} ${m.bracketRef}`;
      const real = resolve(m.bracketRef);
      assert.ok(real, where);
      // A map the source cannot pin down (null) is the game's choice, allowed only for a hypothetical match.
      if (real.map === null) assert.equal(m.history.kind, "hypothetical", `${where}: map`);
      else assert.equal(real.map, m.map, `${where}: map`);
      // A hypothetical match takes someone's real seat (박정석 takes 조정현's, then in the final 홍진호's).
      const seat = m.history.kind === "hypothetical" ? m.history.realSeat : route.player;
      if (m.history.kind === "hypothetical") assert.ok(swap.size || route.history === "alternate", where);
      assert.deepEqual([real.a, real.b].sort(), [seat, m.opponent.name].sort(), `${where}: players`);
      if (m.history.kind === "real") assert.equal(m.history.result, real.winner === route.player ? "win" : "loss", `${where}: result`);
      else assert.equal(m.history.result, null, where);
    }
    for (const ref of route.bracketEdits.drop) assert.ok(resolve(ref) !== null || ref.endsWith(".rematch"), `${race} drop ${ref}`);
  }
});

test("notices are gone but the select-screen line; no commentators (T162), the short name and the strength table", () => {
  assert.equal(sc.selectNote, "본 시나리오는 실제 스타리그 역사에 기반해서 재구성되었습니다.");
  for (const race of RACES) {
    const route = sc.routes[race];
    assert.deepEqual(route.notice, { start: null, ending: null }, race);
    assert.equal(route.ending.finePrint, null, race);
  }
  assert.equal("broadcast" in sc, false);
  assert.equal(sc.tournament.shortName, "코카콜라 스타리그");
  assert.deepEqual(sc.tournament.strength.byStage, { ro16: 2, ro8: 3, semi: 5, final: [6, 7, 8] });
  assert.equal("provisional" in sc.tournament.strength, false);
  assert.equal(sc.players.Terran.gameId, "SlayerS_`BoxeR`");
  assert.equal(sc.players.Zerg.gameId, "[NC]...YellOw");
  assert.equal(sc.players.Protoss.gameId, "[OOPS]REACH");
  // T150, T152: every opponent in a route has the id the user gave.
  const ids = { "김신덕": "SinDoki", "임성춘": "IntoTheRain", "이근택": "Tis)Isaac", "김정민": "TheMarine", "조정현": "V", "박정석": "[OOPS]REACH", "장진남": "Kiss)Jinam" };
  for (const [name, id] of Object.entries(ids)) assert.equal(sc.entrants.find(e => e.name === name).gameId, id, name);
});

test("an excluded entrant keeps the bracket's shape but no name", () => {
  assert.deepEqual([...excluded], ["기록 제외"]);
  const e = sc.entrants.find(x => x.excluded);
  assert.equal(e.gameId, null);
});

test("the fields only the commentators used are gone: styles, map traits, balance and records (T162)", () => {
  for (const e of sc.entrants) assert.ok(!("style" in e), e.name);
  for (const m of sc.tournament.maps) for (const k of ["traits", "edges", "record"]) assert.ok(!(k in m), `${m.id}.${k}`);
  assert.ok(!("styleSourceNote" in sc.tournament));
  assert.doesNotMatch(sc.tournament.mapNote, /traits|edges|중계진/);
});
