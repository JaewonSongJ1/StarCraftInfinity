// Territory engine rules: region split, graph shape, and the capture rules over whole simulated campaigns.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadClient, freshScenario, seededRng } = require("../helpers/load-client.cjs");

const client = loadClient();
const { StrategicGraph, getScenarioGeoFeatures, regionKeyOf } = client.TerritoryEngine;
const SCENARIO_IDS = client.SCENARIOS.map(s => s.id);

// ---------- geometry helpers ----------
function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a) / 2;
}
function polygonsOf(geometry) {
  return geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
}
function geometryArea(geometry) {
  // Outer ring minus holes.
  return polygonsOf(geometry).reduce((sum, poly) =>
    sum + ringArea(poly[0]) - poly.slice(1).reduce((h, r) => h + ringArea(r), 0), 0);
}
function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pointInGeometry(pt, geometry) {
  return polygonsOf(geometry).some(poly => pointInRing(pt, poly[0]));
}

// ---------- region split: one city per region ----------
for (const id of SCENARIO_IDS) {
  test(`[${id}] every city owns exactly one map region`, () => {
    const sc = freshScenario(client, id);
    const feats = getScenarioGeoFeatures(sc);
    if (!feats) return; // scenario without a GeoJSON backdrop

    const featIds = feats.map(f => f.id);
    assert.equal(new Set(featIds).size, featIds.length, "duplicate region ids after split");

    const byKey = {};
    for (const n of sc.nodes) {
      const key = regionKeyOf(sc, n);
      (byKey[key] = byKey[key] || []).push(n.id);
    }
    const shared = Object.entries(byKey).filter(([, ids]) => ids.length > 1);
    assert.deepEqual(shared, [], "regions still holding more than one city");

    const featById = new Map(feats.map(f => [f.id, f]));
    for (const n of sc.nodes) {
      if (!n.regionId) continue;
      assert.ok(featById.has(regionKeyOf(sc, n)), `${n.id}: its region ${regionKeyOf(sc, n)} is not on the map`);
    }
  });

  test(`[${id}] split cells cover the original region and contain their city`, () => {
    const sc = freshScenario(client, id);
    const feats = getScenarioGeoFeatures(sc);
    if (!feats) return;
    const base = client.MAP_GEOJSON[sc.mapBackdrop.geoKey];
    const baseById = new Map(base.map(f => [f.id, f]));
    const nodeById = new Map(sc.nodes.map(n => [n.id, n]));

    const cellsByParent = {};
    for (const f of feats.filter(f => f.splitFrom)) (cellsByParent[f.splitFrom] = cellsByParent[f.splitFrom] || []).push(f);

    for (const [parentId, cells] of Object.entries(cellsByParent)) {
      const parentArea = geometryArea(baseById.get(parentId).geometry);
      const cellArea = cells.reduce((s, c) => s + geometryArea(c.geometry), 0);
      assert.ok(Math.abs(cellArea - parentArea) / parentArea < 0.01,
        `${parentId}: cells cover ${cellArea.toFixed(2)} of ${parentArea.toFixed(2)}`);
      for (const cell of cells) {
        const n = nodeById.get(cell.splitNodeId);
        const parentHasCity = pointInGeometry([n.lon, n.lat], baseById.get(parentId).geometry);
        if (parentHasCity) assert.ok(pointInGeometry([n.lon, n.lat], cell.geometry), `${n.id} lies outside its own cell`);
      }
    }
  });
}

// ---------- strategic graph ----------
for (const id of SCENARIO_IDS) {
  test(`[${id}] route graph is symmetric and fully connected`, () => {
    const sc = freshScenario(client, id);
    const g = new StrategicGraph(sc);
    for (const n of sc.nodes) {
      const nb = g.neighbors(n.id);
      assert.ok(nb.length > 0, `${n.id} has no neighbours`);
      for (const other of nb) {
        const otherId = typeof other === "string" ? other : other.id;
        const back = g.neighbors(otherId).map(o => (typeof o === "string" ? o : o.id));
        assert.ok(back.includes(n.id), `route ${n.id} -> ${otherId} is one-way`);
      }
    }
    // BFS from the first city reaches every city.
    const seen = new Set([sc.nodes[0].id]);
    const queue = [sc.nodes[0].id];
    while (queue.length) {
      for (const o of g.neighbors(queue.shift())) {
        const oid = typeof o === "string" ? o : o.id;
        if (!seen.has(oid)) { seen.add(oid); queue.push(oid); }
      }
    }
    assert.equal(seen.size, sc.nodes.length, "some cities are unreachable");
  });
}

// ---------- capture rules over simulated campaigns ----------
// Plays whole campaigns by always winning against a border city and checks the engine's promises.
// Besides the player's capture, a victory may trigger designed random events (an enemy retakes one
// player border city, two AI factions clash, a historical event); the checks allow exactly those.
function simulateCampaign(id, playerFactionId, limit, seed) {
  const sc = freshScenario(client, id);
  const rng = seededRng(seed);
  const g = new StrategicGraph(sc);
  const getFaction = (_sc, fid) => sc.factions.find(f => f.id === fid);
  const playerRace = getFaction(sc, playerFactionId).race;
  const ownerOf = () => Object.fromEntries(sc.nodes.map(n => [n.id, n.owner]));

  for (let completed = 1; completed <= limit; completed++) {
    const isEnding = completed === limit;
    const border = g.getBorderEnemies(playerFactionId);
    const before = ownerOf();
    const playerBefore = sc.nodes.filter(n => n.owner === playerFactionId).length;
    const target = border.length ? border[Math.floor(rng() * border.length)] : null;

    const res = g.resolveVictory({
      playerFactionId, playerRace,
      selectedNodeId: target ? target.id : null,
      serverEvent: null, isEnding,
      completedCount: completed, targetLimit: limit,
      getFaction, rng
    });
    g.rebuildPolygons(playerFactionId);

    const ctx = `${id}/${playerFactionId} limit=${limit} mission ${completed}`;
    if (isEnding) {
      assert.ok(sc.nodes.every(n => n.owner === playerFactionId), `${ctx}: final mission must unify the map`);
      break;
    }

    const flipped = sc.nodes.filter(n => n.owner !== before[n.id]);

    // The player's gains all come from one faction (the defender): no cascade into a second faction.
    const gainedFrom = new Set(flipped.filter(n => n.owner === playerFactionId).map(n => before[n.id]));
    assert.ok(gainedFrom.size <= 1, `${ctx}: player took cities from several factions at once (${[...gainedFrom]})`);
    for (const cid of res.capturedIds) assert.equal(sc.nodes.find(n => n.id === cid).owner, playerFactionId);

    // A victory costs the player at most one city (the rare retake event), and none in the last two missions.
    const playerLost = flipped.filter(n => before[n.id] === playerFactionId);
    const randomEventsAllowed = limit - completed >= 3;
    assert.ok(playerLost.length <= (randomEventsAllowed ? 1 : 0), `${ctx}: player lost ${playerLost.map(n => n.id)}`);
    if (!randomEventsAllowed) {
      assert.ok(sc.nodes.filter(n => n.owner === playerFactionId).length >= playerBefore, `${ctx}: player shrank near the finale`);
    }
    assert.ok(sc.nodes.some(n => n.owner !== playerFactionId), `${ctx}: map unified before the final mission`);

    // Regression (26.0.1.x): a captured city's region must repaint to the new owner immediately.
    if (sc.territoryMap && getScenarioGeoFeatures(sc)) {
      for (const n of sc.nodes) {
        if (!n.regionId) continue;
        assert.equal(sc.territoryMap[regionKeyOf(sc, n)], n.owner, `${ctx}: region of ${n.id} shows the wrong owner`);
      }
    }
  }
}

for (const id of SCENARIO_IDS) {
  test(`[${id}] simulated campaigns keep the capture rules`, () => {
    const sc = client.SCENARIOS.find(s => s.id === id);
    const playable = [...new Map(sc.factions.map(f => [f.race, f])).values()]; // one faction per race
    for (const fac of playable) {
      for (const limit of [5, 10, 20]) {
        for (let seed = 1; seed <= 3; seed++) simulateCampaign(id, fac.id, limit, seed * 7919 + limit);
      }
    }
  });
}
