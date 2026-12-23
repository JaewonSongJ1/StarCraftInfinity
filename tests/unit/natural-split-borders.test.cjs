// T095: a region holding two cities is split by a natural wavy line, not a straight bisector.
// The line is deterministic, the two cells fill the region with no gap or overlap, each cell is
// one piece and holds its own city. Three or more cities in one region still split cleanly.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loadClient, freshScenario } = require("../helpers/load-client.cjs");

const client = loadClient();
const { getScenarioGeoFeatures } = client.TerritoryEngine;
const SCENARIO_IDS = client.SCENARIOS.map(s => s.id);

// ---------- geometry helpers ----------
function polygonsOf(geometry) {
  return geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
}
function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a) / 2;
}
function geometryArea(g) { return polygonsOf(g).reduce((s, p) => s + ringArea(p[0]), 0); }
function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pointInGeometry(pt, g) { return polygonsOf(g).some(p => pointInRing(pt, p[0])); }
function distToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function distToGeometryEdges(pt, g) {
  let best = Infinity;
  for (const p of polygonsOf(g)) {
    const r = p[0];
    for (let i = 0; i < r.length - 1; i++) best = Math.min(best, distToSegment(pt, r[i], r[i + 1]));
  }
  return best;
}
function bboxOf(g) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polygonsOf(g)) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
// Grid samples of the parent region: every sample away from any edge must sit in exactly one cell.
function sampleCoverage(parent, cells, n = 70) {
  const bb = bboxOf(parent);
  const sx = (bb.x1 - bb.x0) / n, sy = (bb.y1 - bb.y0) / n;
  const eps = Math.min(sx, sy) * 0.05;
  let gaps = 0, overlaps = 0, inside = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const pt = [bb.x0 + (i + 0.5) * sx, bb.y0 + (j + 0.5) * sy];
    if (!pointInGeometry(pt, parent)) continue;
    if (cells.some(c => distToGeometryEdges(pt, c.geometry) < eps)) continue;
    inside++;
    const hits = cells.filter(c => pointInGeometry(pt, c.geometry)).length;
    if (hits === 0) gaps++;
    if (hits > 1) overlaps++;
  }
  return { inside, gaps, overlaps };
}
// Connected pieces of a cell on a sample grid (4-neighbour flood fill).
function pieceCount(geometry, n = 90) {
  const bb = bboxOf(geometry);
  const sx = (bb.x1 - bb.x0) / n, sy = (bb.y1 - bb.y0) / n;
  const grid = [];
  for (let i = 0; i < n; i++) { grid.push([]); for (let j = 0; j < n; j++) grid[i].push(pointInGeometry([bb.x0 + (i + 0.5) * sx, bb.y0 + (j + 0.5) * sy], geometry)); }
  const seen = grid.map(r => r.map(() => false));
  const sizes = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (!grid[i][j] || seen[i][j]) continue;
    let size = 0; const stack = [[i, j]]; seen[i][j] = true;
    while (stack.length) {
      const [a, b] = stack.pop(); size++;
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = a + da, d = b + db;
        if (c >= 0 && d >= 0 && c < n && d < n && grid[c][d] && !seen[c][d]) { seen[c][d] = true; stack.push([c, d]); }
      }
    }
    sizes.push(size);
  }
  return sizes;
}
// Vertices of the cut: cell vertices that are not on the parent's outline.
function cutVertices(cell, parent) {
  const out = [];
  for (const p of polygonsOf(cell.geometry)) for (const v of p[0]) if (distToGeometryEdges(v, parent) > 1e-3) out.push(v);
  return out;
}

function splitGroups(sc) {
  const feats = getScenarioGeoFeatures(sc);
  if (!feats) return [];
  const base = new Map(client.MAP_GEOJSON[sc.mapBackdrop.geoKey].map(f => [f.id, f]));
  const groups = {};
  for (const f of feats) if (f.splitFrom) (groups[f.splitFrom] = groups[f.splitFrom] || []).push(f);
  return Object.entries(groups).map(([id, cells]) => ({ parent: base.get(id), cells }));
}

// The parents whose own outline is one piece (the multi-part islands may split into more pieces).
function parentPieces(parent) { return pieceCount(parent.geometry).filter(s => s > 3).length; }

for (const id of SCENARIO_IDS) {
  const groups = splitGroups(freshScenario(client, id));
  if (!groups.length) continue;

  test(`[${id}] split lines are the same every time and do not use Math.random`, () => {
    const SandboxMath = vm.runInContext("Math", client);
    const realRandom = SandboxMath.random;
    SandboxMath.random = () => { throw new Error("Math.random used by the region split"); };
    try {
      const a = JSON.stringify(getScenarioGeoFeatures(freshScenario(client, id)));
      const b = JSON.stringify(getScenarioGeoFeatures(freshScenario(client, id)));
      assert.equal(a, b);
    } finally {
      SandboxMath.random = realRandom;
    }
  });

  test(`[${id}] two-city regions: no gap, no overlap, each cell one piece with its own city`, () => {
    const sc = freshScenario(client, id);
    const nodeById = new Map(sc.nodes.map(n => [n.id, n]));
    for (const { parent, cells } of groups) {
      const pa = geometryArea(parent.geometry);
      const ca = cells.reduce((s, c) => s + geometryArea(c.geometry), 0);
      assert.ok(Math.abs(ca - pa) / pa < 1e-3, `${parent.id}: cells ${ca.toFixed(4)} vs region ${pa.toFixed(4)}`);
      const cov = sampleCoverage(parent.geometry, cells);
      assert.ok(cov.inside > 50, `${parent.id}: too few samples`);
      assert.equal(cov.gaps, 0, `${parent.id}: ${cov.gaps} sample points in no cell`);
      assert.equal(cov.overlaps, 0, `${parent.id}: ${cov.overlaps} sample points in two cells`);
      const wantPieces = parentPieces(parent);
      for (const cell of cells) {
        const n = nodeById.get(cell.splitNodeId);
        if (pointInGeometry([n.lon, n.lat], parent.geometry)) {
          assert.ok(pointInGeometry([n.lon, n.lat], cell.geometry), `${n.id} lies outside its own cell`);
        }
        const pieces = pieceCount(cell.geometry).filter(s => s > 3).length;
        assert.ok(pieces <= wantPieces, `${cell.id}: ${pieces} pieces (region has ${wantPieces})`);
      }
    }
  });

  test(`[${id}] two-city regions are cut by a wavy line, not a straight one`, () => {
    for (const { parent, cells } of groups) {
      if (cells.length !== 2) continue;
      const pts = cutVertices(cells[0], parent.geometry);
      assert.ok(pts.length >= 6, `${parent.id}: only ${pts.length} vertices on the cut`);
      // Distance of the cut's vertices from the straight line through its two farthest points.
      let a = pts[0], b = pts[0], far = -1;
      for (const p of pts) for (const q of pts) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > far) { far = d; a = p; b = q; } }
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dev = Math.max(...pts.map(p => Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len));
      assert.ok(dev / len > 0.02, `${parent.id}: cut bends only ${(100 * dev / len).toFixed(2)}% of its length`);
      // Both cells use exactly the same cut vertices (shared border, nothing in between).
      const key = v => v[0].toFixed(4) + "," + v[1].toFixed(4);
      const other = new Set(cutVertices(cells[1], parent.geometry).map(key));
      const shared = pts.filter(v => other.has(key(v))).length;
      assert.equal(shared, pts.length, `${parent.id}: ${pts.length - shared} cut vertices not shared`);
    }
  });
}

test("a region holding three cities still splits into three cells that fill it", () => {
  const sc = freshScenario(client, SCENARIO_IDS.find(id => splitGroups(freshScenario(client, id)).length));
  const { parent, cells } = splitGroups(sc)[0];
  const bb = bboxOf(parent.geometry);
  // Put a third city inside the region next to the other two.
  const inRegion = [];
  for (let i = 1; i < 20 && inRegion.length < 1; i++) for (let j = 1; j < 20 && inRegion.length < 1; j++) {
    const pt = [bb.x0 + (bb.x1 - bb.x0) * i / 20, bb.y0 + (bb.y1 - bb.y0) * j / 20];
    const far = cells.every(c => { const n = sc.nodes.find(x => x.id === c.splitNodeId); return Math.hypot(n.lon - pt[0], n.lat - pt[1]) > (bb.x1 - bb.x0) * 0.2; });
    if (far && pointInGeometry(pt, parent.geometry)) inRegion.push(pt);
  }
  assert.equal(inRegion.length, 1, "no free spot for a third city");
  sc.nodes.push({ ...sc.nodes[0], id: "t095_third", regionId: parent.id, lon: inRegion[0][0], lat: inRegion[0][1] });
  delete sc._geoSplitCache;
  const three = getScenarioGeoFeatures(sc).filter(f => f.splitFrom === parent.id);
  assert.equal(three.length, 3);
  const pa = geometryArea(parent.geometry), ca = three.reduce((s, c) => s + geometryArea(c.geometry), 0);
  assert.ok(Math.abs(ca - pa) / pa < 1e-3, `three cells ${ca} vs region ${pa}`);
  const cov = sampleCoverage(parent.geometry, three);
  assert.equal(cov.gaps + cov.overlaps, 0, JSON.stringify(cov));
  for (const cell of three) {
    const n = sc.nodes.find(x => x.id === cell.splitNodeId);
    if (pointInGeometry([n.lon, n.lat], parent.geometry)) assert.ok(pointInGeometry([n.lon, n.lat], cell.geometry), `${n.id} outside its cell`);
  }
});

test("a square with two cities: exact fill, wavy shared line, cities on their own side", () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  client.MAP_GEOJSON.t095_square = [{ id: "sq", name: "sq", geometry: { type: "Polygon", coordinates: [sq] } }];
  try {
    const mk = (a, b) => ({ id: "t095", mapBackdrop: { geoKey: "t095_square" }, nodes: [{ id: "A", regionId: "sq", lon: a[0], lat: a[1] }, { id: "B", regionId: "sq", lon: b[0], lat: b[1] }] });
    for (const [a, b] of [[[2, 5], [8, 5]], [[2, 2], [8, 8]], [[4.6, 5], [5.4, 5]], [[1, 9], [9.5, 0.5]]]) {
      const sc = mk(a, b);
      const cells = getScenarioGeoFeatures(sc).filter(f => f.splitFrom === "sq");
      assert.equal(cells.length, 2);
      const area = cells.reduce((s, c) => s + geometryArea(c.geometry), 0);
      assert.ok(Math.abs(area - 100) < 0.01, `area ${area}`);
      const cov = sampleCoverage({ type: "Polygon", coordinates: [sq] }, cells, 60);
      assert.equal(cov.gaps + cov.overlaps, 0, JSON.stringify(cov));
      const cellA = cells.find(c => c.splitNodeId === "A"), cellB = cells.find(c => c.splitNodeId === "B");
      assert.ok(pointInGeometry(a, cellA.geometry) && !pointInGeometry(a, cellB.geometry), `A ${a} on the wrong side`);
      assert.ok(pointInGeometry(b, cellB.geometry) && !pointInGeometry(b, cellA.geometry), `B ${b} on the wrong side`);
      // Same layout, listed the other way round: the very same line.
      const swapped = mk(a, b);
      swapped.nodes.reverse();
      const again = getScenarioGeoFeatures(swapped).filter(f => f.splitFrom === "sq");
      assert.equal(JSON.stringify(again.map(c => c.geometry).sort((p, q) => JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)),
        JSON.stringify(cells.map(c => c.geometry).sort((p, q) => JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)));
    }
  } finally {
    delete client.MAP_GEOJSON.t095_square;
  }
});
