// T143: the tournament-type draft (scenarios/starleague_2001/scenario.tournament.json, docs/TOURNAMENT_SCENARIO.md)
// stays out of the game until the server and client know the type, and its data agrees with itself.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const DIR = path.join(ROOT, "scenarios", "starleague_2001");
const sc = JSON.parse(fs.readFileSync(path.join(DIR, "scenario.tournament.json"), "utf8"));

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

test("the draft is not a scenario.json yet, so the game, the client list and the checker skip it", () => {
  assert.equal(fs.existsSync(path.join(DIR, "scenario.json")), false);
  assert.equal(sc.type, "tournament");
  assert.equal(sc.id, "starleague_2001");
  assert.ok(fs.readFileSync(path.join(ROOT, "docs", "TOURNAMENT_SCENARIO.md"), "utf8").includes("scenario.tournament.json"));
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
  const mapById0 = new Map(sc.tournament.maps.map(m => [m.id, m.name]));
  const seenLines = new Set();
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
      // T160: a 5-6 line talk. The caster opens with the match and map and hands over to the game; nobody speaks twice in a row.
      assert.ok(m.script.length >= 5 && m.script.length <= 6, `${where}: 5~6 lines`);
      assert.deepEqual([...new Set(m.script.map(l => l.who))].sort(), ["analyst", "analyst2", "caster"], where);
      assert.equal(m.script[0].who, "caster", `${where}: caster opens`);
      assert.equal(m.script.at(-1).who, "caster", `${where}: caster closes`);
      assert.ok(m.script.every((l, i) => i === 0 || l.who !== m.script[i - 1].who), `${where}: no one speaks twice in a row`);
      assert.ok(m.script.every(l => l.text.length <= 70), `${where}: short lines`);
      assert.ok(m.script[0].text.includes(m.opponent.name) && m.script[0].text.includes(mapById0.get(m.map)), `${where}: first line names the match and map`);
      for (const l of m.script) { assert.ok(!seenLines.has(l.text), `${where}: line used twice: ${l.text}`); seenLines.add(l.text); }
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

test("notices are gone but the select-screen line; the three casters and the strength table are T147's", () => {
  assert.equal(sc.selectNote, "본 시나리오는 실제 스타리그 역사에 기반해서 재구성되었습니다.");
  for (const race of RACES) {
    const route = sc.routes[race];
    assert.deepEqual(route.notice, { start: null, ending: null }, race);
    assert.equal(route.ending.finePrint, null, race);
  }
  assert.deepEqual([sc.broadcast.caster.name, sc.broadcast.analyst.name, sc.broadcast.analyst2.name], ["정일훈", "엄재경", "김태형"]);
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
  assert.equal(e.style, null);
  assert.equal(e.gameId, null);
});

test("styles and map balance come with a source, and the casters say only what the data backs on that day", () => {
  for (const e of sc.entrants) if (e.style) assert.ok(e.style.text && e.style.source, e.name);
  for (const m of sc.tournament.maps) {
    for (const t of m.traits) assert.ok(t.text && t.source, m.id);
    assert.ok(m.record.source, m.id);
  }
  const mapById = new Map(sc.tournament.maps.map(m => [m.id, m]));
  const styled = new Map(sc.entrants.map(e => [e.name, !!e.style]));
  for (const race of RACES) {
    const route = sc.routes[race];
    for (const m of route.matches) {
      const races = [race, m.opponent.race].map(r => r[0]).sort().join("v");
      const ok = mapById.get(m.map).edges.some(x => x.matchup === races && m.history.date >= x.from);
      const said = m.script.some(l => l.text.includes("이번 대회에서"));
      assert.ok(!said || ok, `${race} ${m.id}: balance said without data for that day`);
      for (const n of [route.player, m.opponent.name]) {
        const styleLine = m.script.some(l => l.who === "analyst2" && l.text.startsWith(n) && /스타일|강점|장기|유명|정석/.test(l.text.slice(n.length)));
        assert.ok(!styleLine || styled.get(n), `${race} ${m.id}: style of ${n} has no source`);
      }
    }
  }
});
