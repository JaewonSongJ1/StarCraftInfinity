// T133: a new start layout each campaign, under scenario.json "startLayout" (data T134).
//   - 20 starts of each scenario × race (earth_invasion, taros_iv, valkarion_sector × 3 races) give several layouts
//     and first battles, and every one keeps the rules: each faction's city count in its range (default: the
//     written count ±1), its land joined by routes where it must be, its tag, the player with a city and the first
//     battle an enemy city on the player's border, on land when the border has any (T137) (Earth: the Zerg invasion starts from one city, the Protoss
//     arrive later, the Terran hold three joined cities with a capital)
//   - the same seed gives the same layout; three_kingdoms (no startLayout) stays as written
//   - valkarion's next continents draw their layout under the same rules
//   - start-campaign (debug startSeed) saves the seed and the layout; the saved campaign reopens as it was; the
//     chronicle's first turn names the real layout; without a seed each campaign gets a new one
// Layouts come from "ScxTool start-layouts <ws> <scenario> <race> <count> [firstSeed] [continent]"; the checks
// below read the rules from the scenario files themselves.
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
const USER = { "X-User-Id": "variedstart133" };
const RACES = ["Terran", "Zerg", "Protoss"];

const readJson = f => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
const scenario = id => readJson(path.join(LOCAL_WS, "scenarios", id, "scenario.json"));
const continent = (id, i) => readJson(path.join(LOCAL_WS, "scenarios", id, "continents", String(i).padStart(2, "0") + ".json"));

function layouts(sc, race, count, first = 1, cont = 0) {
  const r = spawnSync("dotnet", [SCXTOOL, "start-layouts", LOCAL_WS, sc, race, String(count), String(first), String(cont)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l));
}

// The war graph as the server reads it: routes, and an isolated city joined to its two nearest.
function adjacency(map) {
  const adj = new Map(map.nodes.map(n => [n.id, new Set()]));
  for (const [a, b] of map.routes) if (adj.has(a) && adj.has(b) && a !== b) { adj.get(a).add(b); adj.get(b).add(a); }
  for (const n of map.nodes) {
    if (adj.get(n.id).size) continue;
    const near = map.nodes.filter(o => o.id !== n.id).sort((x, y) => Math.hypot(x.lon - n.lon, x.lat - n.lat) - Math.hypot(y.lon - n.lon, y.lat - n.lat)).slice(0, 2);
    for (const o of near) { adj.get(n.id).add(o.id); adj.get(o.id).add(n.id); }
  }
  return adj;
}

// Each faction's rule with the defaults of docs/SCENARIO_GUIDE.md ③ "시작 판도".
function rulesFor(sc, map, race, player) {
  const L = sc.startLayout;
  const orig = {};
  for (const n of map.nodes) orig[n.owner] = (orig[n.owner] || 0) + 1;
  const byRace = (L.byRace && L.byRace[race] && L.byRace[race].factions) || {};
  const base = L.factions || {};
  const ids = new Set([...Object.keys(orig), ...Object.keys(base), ...Object.keys(byRace), player]);
  const out = {};
  for (const id of ids) {
    const r = byRace[id] || base[id] || {};
    const o = orig[id] || 0;
    let [min, max] = Array.isArray(r.count) ? r.count : r.fill ? [0, map.nodes.length] : [Math.max(0, o - 1), o + 1];
    if (id === player) { min = Math.max(1, min); max = Math.max(min, max); }
    out[id] = { min, max, fill: !!r.fill, contiguous: r.contiguous !== false, requireTag: r.requireTag || null };
  }
  return out;
}

function problems(sc, map, race, l) {
  const adj = adjacency(map);
  const rules = rulesFor(sc, map, race, l.player);
  const out = [];
  const owners = l.owners;
  assert.deepEqual(Object.keys(owners).sort(), map.nodes.map(n => n.id).sort());
  for (const [fid, r] of Object.entries(rules)) {
    const mine = Object.keys(owners).filter(id => owners[id] === fid);
    if (mine.length < r.min || mine.length > r.max) out.push(`${fid} ${mine.length} not in ${r.min}~${r.max}`);
    if (r.contiguous && mine.length > 1) {
      const seen = new Set([mine[0]]), queue = [mine[0]];
      while (queue.length) for (const nb of adj.get(queue.shift())) if (owners[nb] === fid && !seen.has(nb)) { seen.add(nb); queue.push(nb); }
      if (seen.size !== mine.length) out.push(`${fid} land apart`);
    }
    if (r.requireTag && mine.length && !mine.some(id => (map.nodes.find(n => n.id === id).strategicTags || []).includes(r.requireTag))) out.push(`${fid} without ${r.requireTag}`);
  }
  for (const fid of new Set(Object.values(owners))) if (!rules[fid]) out.push(`unknown owner ${fid}`);
  const mineP = Object.keys(owners).filter(id => owners[id] === l.player);
  if (!mineP.length) out.push("player has no city");
  if (!l.firstBattle || owners[l.firstBattle] === l.player) out.push("first battle not an enemy city");
  else if (!mineP.some(id => adj.get(id).has(l.firstBattle))) out.push("first battle not on the player's border");
  // T137: an island first battle only when the border offers no city on land
  const isIsland = id => !!map.nodes.find(n => n.id === id).isIsland;
  const border = Object.keys(owners).filter(id => owners[id] !== l.player && mineP.some(p => adj.get(p).has(id)));
  if (l.firstBattle && isIsland(l.firstBattle) && border.some(id => !isIsland(id))) out.push(`island first battle ${l.firstBattle} with land on the border`);
  return out;
}

test.after(async () => {
  for (const sc of ["taros_iv", "earth_invasion"]) await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: sc } });
});

for (const id of ["earth_invasion", "taros_iv", "valkarion_sector"]) {
  for (const race of RACES) {
    test(`${id} ${race}: 20 starts give several layouts and first battles, each within the rules`, () => {
      const sc = scenario(id);
      assert.equal(sc.startLayout && sc.startLayout.vary, true, "the scenario no longer varies its start");
      const map = id === "valkarion_sector" ? continent(id, 0) : sc;
      const all = layouts(id, race, 20, 1000);
      for (const l of all) {
        assert.equal(l.kind, "varied", `seed ${l.seed}`);
        assert.deepEqual(problems(sc, map, race, l), [], `seed ${l.seed}: ${JSON.stringify(l.owners)}`);
      }
      const shapes = new Set(all.map(l => JSON.stringify(l.owners)));
      const firsts = new Set(all.map(l => l.firstBattle));
      assert.ok(shapes.size >= 8, `only ${shapes.size} layouts in 20`);
      assert.ok(firsts.size >= 4, `only ${firsts.size} first battles in 20`);
    });
  }
}

test("Earth keeps each race's story frame: one Zerg city, no Protoss at the start of a Terran or Zerg campaign, three joined human cities with a capital", () => {
  const sc = scenario("earth_invasion");
  const count = (l, f) => Object.values(l.owners).filter(o => o === f).length;
  for (const l of layouts("earth_invasion", "Zerg", 20, 50)) {
    assert.equal(count(l, "zerg_swarm"), 1);
    assert.equal(count(l, "protoss_exped"), 0);
  }
  const zergStarts = new Set(layouts("earth_invasion", "Zerg", 20, 50).map(l => Object.keys(l.owners).find(k => l.owners[k] === "zerg_swarm")));
  assert.ok(zergStarts.size >= 5, "the Zerg start city hardly moves: " + [...zergStarts]);
  for (const race of ["Terran", "Protoss"]) {
    for (const l of layouts("earth_invasion", race, 20, 50)) {
      assert.equal(count(l, "earth_un"), 3);
      const human = Object.keys(l.owners).filter(k => l.owners[k] === "earth_un");
      assert.ok(human.some(id => sc.nodes.find(n => n.id === id).strategicTags.includes("capital")), JSON.stringify(human));
      assert.equal(count(l, "protoss_exped"), race === "Protoss" ? 1 : 0);
    }
  }
});

test("the same seed gives the same layout and first battle; three_kingdoms (no startLayout) stays as written", () => {
  assert.deepEqual(layouts("taros_iv", "Zerg", 3, 77), layouts("taros_iv", "Zerg", 3, 77));
  const tk = scenario("three_kingdoms");
  assert.ok(!tk.startLayout || !tk.startLayout.vary);
  const written = Object.fromEntries(tk.nodes.map(n => [n.id, n.owner]));
  for (const l of layouts("three_kingdoms", "Terran", 3, 1)) {
    assert.equal(l.kind, "fixed");
    assert.deepEqual(l.owners, written);
  }
});

test("valkarion's next continents draw their layout from the campaign's seed under the same rules", () => {
  const sc = scenario("valkarion_sector");
  for (const cont of [1, 4]) {
    const map = continent("valkarion_sector", cont);
    const all = layouts("valkarion_sector", "Protoss", 10, 300, cont);
    for (const l of all) {
      assert.equal(l.kind, "varied");
      assert.deepEqual(problems(sc, map, "Protoss", l), [], `continent ${cont} seed ${l.seed}`);
    }
    assert.ok(new Set(all.map(l => JSON.stringify(l.owners))).size >= 5);
  }
});

test("start-campaign saves the seed and the drawn layout; the saved campaign reopens as it was; the chronicle names the real layout", async () => {
  const sc = "taros_iv";
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: sc } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: sc, race: "Terran", missionLimit: 10, enableVoice: false, startSeed: 4242 } });
  assert.equal(r.status, 200, r.text);
  const ws = r.json.worldState;
  const [expected] = layouts(sc, "Terran", 1, 4242);
  assert.equal(ws.startSeed, 4242);
  assert.equal(ws.startLayout, "varied");
  // the answer alone draws the new layout: every city's owner, the first battle, the regions with cities
  assert.deepEqual(Object.fromEntries(ws.nodes.map(n => [n.id, n.owner])), expected.owners);
  assert.equal(ws.selectedNodeId, expected.firstBattle);
  assert.deepEqual(ws.nodes.filter(n => n.flashpoint).map(n => n.id), [expected.firstBattle]);
  const scDef = scenario(sc);
  for (const n of scDef.nodes) {
    const same = ws.nodes.filter(x => scDef.nodes.find(d => d.id === x.id).regionId === n.regionId).map(x => x.owner);
    assert.ok(same.includes(ws.territoryMap[n.regionId]), `region ${n.regionId}`);
  }
  const first = r.json.chronicle.recentTurns[0];
  const line = (first.worldEvents || []).find(e => e.startsWith("개전 판도:"));
  assert.ok(line, JSON.stringify(first));
  const playerName = scDef.factions.find(f => f.id === ws.playerFactionId).name;
  const mine = ws.nodes.filter(n => n.owner === ws.playerFactionId).length;
  assert.ok(line.includes(`${playerName} ${mine}곳`), line);

  const st = await call(B, "GET", `/api/scenario-state?scenarioId=${sc}`, { headers: USER });
  assert.equal(st.status, 200, st.text);
  assert.equal(st.json.worldState.startSeed, 4242);
  assert.deepEqual(st.json.worldState.nodes.map(n => [n.id, n.owner]), ws.nodes.map(n => [n.id, n.owner]));
  assert.equal(st.json.worldState.selectedNodeId, ws.selectedNodeId);
});

test("without a seed each new campaign draws a new one (Earth, Zerg: the invasion starts from one city)", async () => {
  const sc = "earth_invasion";
  const seeds = [];
  for (let i = 0; i < 2; i++) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: sc } });
    const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: sc, race: "Zerg", missionLimit: 10, enableVoice: false } });
    assert.equal(r.status, 200, r.text);
    const ws = r.json.worldState;
    assert.ok(ws.startSeed > 0);
    assert.equal(ws.startLayout, "varied");
    assert.equal(ws.nodes.filter(n => n.owner === "zerg_swarm").length, 1);
    seeds.push(ws.startSeed);
  }
  assert.notEqual(seeds[0], seeds[1]);
});
