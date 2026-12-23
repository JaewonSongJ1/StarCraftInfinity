// Builds the Valkarion Sector first continent ("여명 협곡 대륙") map from scratch (T046).
//
// Nothing is traced from an image: the coastline is a hand-placed outline bent by seeded noise, a great
// canyon rift splits the land west to east (crossed only at the western delta and the central corridor),
// and the 32 cities are hand-placed. Regions are grown around the cities (noisy nearest-city), then
// traced into polygons on a 0.25° grid. Routes come from shared borders plus a few sea lanes to islands.
//
// Same seed -> same map. Run from the repo root:
//   node tools/map_vectorizer/valkarion_continent.cjs          (writes the files)
//   node tools/map_vectorizer/valkarion_continent.cjs --check  (only prints the summary)
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const CHECK_ONLY = process.argv.includes("--check");
const SEED = 46046;

// ---------- frame (same bounds as the scenario's mapBackdrop) ----------
const B = { minLon: 2, maxLon: 96, minLat: 2, maxLat: 58 };
const RES = 0.25;
const W = Math.round((B.maxLon - B.minLon) / RES);
const H = Math.round((B.maxLat - B.minLat) / RES);
const cx = i => B.minLon + (i + 0.5) * RES; // cell centre
const cy = j => B.minLat + (j + 0.5) * RES;

// ---------- seeded value noise ----------
function hash(ix, iy, s) {
  let h = (ix * 374761393 + iy * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}
function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v; // 0..1
}
function fbm(x, y, s, oct = 4) {
  let sum = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f, s + o * 101); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm - 0.5; // about -0.5..0.5
}

// ---------- coastline: hand-placed outline, bent by noise ----------
const OUTLINE = [
  [10, 8], [20, 5], [33, 7], [35.5, 6], [40, 14], [45, 4.5], [55, 7], [63, 4.5], [72, 3.5], [78, 7], [75, 12.5], [81, 16], [87, 21],
  [88.5, 29], [86, 34.5], [76.5, 38], [86, 41], [89, 44], [84, 48], [77, 50], [75, 55.5], [66, 54.5], [63.5, 48.3], [59.5, 48.8], [56.5, 55.5], [47, 55], [38, 52.5],
  [29, 55], [19, 53.5], [10.5, 52.5], [8.5, 46.5], [11.5, 41], [6.5, 36], [5.5, 28], [7.5, 20], [6.5, 14]
];
function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function polyDist(x, y, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    d = Math.min(d, segDist(x, y, ax, ay, bx, by));
  }
  return d;
}
// signed distance to the outline (positive inside), then noise moves the coast in and out
function landScore(x, y) {
  const d = polyDist(x, y, OUTLINE) * (pointInPoly([x, y], OUTLINE) ? 1 : -1);
  return d + 2.6 * fbm(x / 7, y / 7, SEED) + 0.9 * fbm(x / 2.2, y / 2.2, SEED + 7);
}

// ---------- the great canyon rift ----------
const RIFT = [[14.5, 33.5], [18, 32], [22, 33], [26, 31.6], [30, 32.4], [34, 34], [38, 33.2], [44, 33.2], [48, 35], [52, 33.8], [56, 35.8], [60, 35.4], [64.5, 37.6]];
const BRIDGE = { lon0: 41.6, lon1: 46.4 }; // 대협곡 회랑: the land bridge across the middle of the rift
function riftDist(x, y) {
  let d = Infinity, along = 0, best = 0, acc = 0;
  for (let i = 0; i < RIFT.length - 1; i++) {
    const [ax, ay] = RIFT[i], [bx, by] = RIFT[i + 1];
    const seg = Math.hypot(bx - ax, by - ay);
    const dd = segDist(x, y, ax, ay, bx, by);
    if (dd < d) { d = dd; const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (seg * seg))); best = acc + t * seg; }
    acc += seg;
  }
  along = best / acc; // 0 at the west end, 1 at the east end
  return { d, along };
}
function inRift(x, y) {
  const mid = (BRIDGE.lon0 + BRIDGE.lon1) / 2, half = (BRIDGE.lon1 - BRIDGE.lon0) / 2;
  const gap = Math.max(0, Math.min(1, (Math.abs(x - mid) - half * 0.55) / 3.2)); // the rift narrows into the land bridge
  const { d, along } = riftDist(x, y);
  const taper = Math.min(1, along * 3, (1 - along) * 3); // narrow at both ends
  const width = gap * (0.35 + 1.55 * taper) + 0.9 * fbm(x / 1.4, y / 1.4, SEED + 21) + 0.4 * fbm(x / 0.6, y / 0.6, SEED + 23);
  return width > 0.05 && d < width;
}

// ---------- cities: hand-placed (lon, lat); id/region/owner come from scenario.json ----------
const CITY = {
  // 남서부 — 발카리온 성간 함대
  kalax_core: [23.5, 20.5], kalax_core_b: [29, 21.5], spore_marsh: [16.5, 27], obsidian_ridge: [30.5, 28.2],
  crimson_hollow: [30, 11.5], acid_delta: [11.5, 33.4], venom_coast: [9.6, 22.5], brood_basin: [39, 18.5],
  west_isle: [4.4, 11], south_vanguard: [70.5, 8.5],
  // 북부 — 아스트라 성단 원정대
  north_basin: [20, 44.5], north_basin_b: [25.5, 39], iron_plateau: [37, 48], iron_plateau_b: [42.5, 43.5],
  orbital_ring: [50, 52], mining_sector_a: [33.5, 38.5], cinder_pass: [44, 33.4], helix_spire: [58, 45.5],
  rust_mesa: [13.5, 49.5], nw_atoll: [4.5, 53.5], north_bastion: [70, 51],
  // 동부·남부 — 심연 포식 군체
  equator_jungle: [55, 28.5], khaydarin_vein: [46.5, 24], ash_wasteland: [72.5, 42.5], twilight_gate: [66.5, 31],
  twilight_gate_b: [72, 33.5], crystal_basin: [62.5, 20.5], eastern_crag: [83, 29.5], sunken_archive: [50, 9.5],
  oracle_isle: [92.5, 24], prism_bay: [82.5, 42], silent_plateau: [56.5, 15]
};
const ISLANDS = { west_isle: 2.1, nw_atoll: 1.9, oracle_isle: 2.2 }; // radius in degrees
// size bias: a bigger number grows the region (capitals and wide plains)
const GROW = { kalax_core: 0.8, orbital_ring: 0.4, twilight_gate: 0.6, brood_basin: 0.6, ash_wasteland: 0.9, equator_jungle: 0.5,
  iron_plateau: 0.5, cinder_pass: -0.6, kalax_core_b: -0.4, north_basin_b: -0.3, twilight_gate_b: -0.4, iron_plateau_b: -0.3 };
// sea lanes to islands
const SEA_LANES = [["west_isle", "venom_coast"], ["west_isle", "crimson_hollow"], ["nw_atoll", "rust_mesa"], ["nw_atoll", "north_basin"],
  ["oracle_isle", "eastern_crag"], ["oracle_isle", "prism_bay"]];

// ---------- rasterise ----------
const scenarioPath = path.join(ROOT, "scenarios", "valkarion_sector", "scenario.json");
const scenarioSrc = fs.readFileSync(scenarioPath, "utf8");
const sc = JSON.parse(scenarioSrc);
const ids = sc.nodes.map(n => n.id);
for (const id of ids) if (!CITY[id]) throw new Error(`no position for ${id}`);
const idx = Object.fromEntries(ids.map((id, k) => [id, k]));
const mainland = ids.filter(id => !ISLANDS[id]);

const owner = new Int16Array(W * H).fill(-1); // city index per cell, -1 = sea or rift
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = cx(i), y = cy(j);
  // islands
  let isl = -1;
  for (const [id, r] of Object.entries(ISLANDS)) {
    const [ix, iy] = CITY[id];
    if (Math.hypot(x - ix, (y - iy) * 1.15) < r + 0.9 * fbm(x / 1.1, y / 1.1, SEED + idx[id])) isl = idx[id];
  }
  if (isl >= 0) { owner[j * W + i] = isl; continue; }
  if (landScore(x, y) <= 0 || inRift(x, y)) continue;
  // noisy nearest city (domain warp gives organic borders)
  const wx = x + 2.2 * fbm(x / 4, y / 4, SEED + 31), wy = y + 2.2 * fbm(x / 4, y / 4, SEED + 47);
  let best = -1, bd = Infinity;
  for (const id of mainland) {
    const [px, py] = CITY[id];
    const d = Math.hypot(wx - px, wy - py) - (GROW[id] || 0);
    if (d < bd) { bd = d; best = idx[id]; }
  }
  owner[j * W + i] = best;
}
// every city keeps a small disc around itself (city lies inside its own region)
for (const id of mainland) {
  const [px, py] = CITY[id];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (owner[j * W + i] < 0) continue;
    if (Math.hypot(cx(i) - px, cy(j) - py) < 0.8) owner[j * W + i] = idx[id];
  }
}

// ---------- clean up: each city keeps only the piece that holds it; stray pieces join a neighbour ----------
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function components(k) {
  const seen = new Uint8Array(W * H), comps = [];
  for (let c = 0; c < W * H; c++) {
    if (owner[c] !== k || seen[c]) continue;
    const comp = [c]; seen[c] = 1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q] % W, j = (comp[q] / W) | 0;
      for (const [di, dj] of N4) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const nc = nj * W + ni;
        if (!seen[nc] && owner[nc] === k) { seen[nc] = 1; comp.push(nc); }
      }
    }
    comps.push(comp);
  }
  return comps;
}
for (let pass = 0; pass < 6; pass++) {
  let moved = 0;
  for (const id of ids) {
    const k = idx[id], [px, py] = CITY[id];
    const home = ((Math.floor((py - B.minLat) / RES)) * W) + Math.floor((px - B.minLon) / RES);
    for (const comp of components(k)) {
      if (comp.includes(home)) continue;
      const votes = {};
      for (const c of comp) {
        const i = c % W, j = (c / W) | 0;
        for (const [di, dj] of N4) {
          const ni = i + di, nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const o = owner[nj * W + ni];
          if (o >= 0 && o !== k) votes[o] = (votes[o] || 0) + 1;
        }
      }
      const to = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
      for (const c of comp) owner[c] = to ? +to[0] : -1; // a stray piece with no land neighbour becomes sea
      moved++;
    }
  }
  if (!moved) break;
}

// ---------- routes: cities whose regions share a border ----------
const border = {};
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const a = owner[j * W + i]; if (a < 0) continue;
  for (const [di, dj] of [[1, 0], [0, 1]]) {
    const ni = i + di, nj = j + dj; if (ni >= W || nj >= H) continue;
    const b = owner[nj * W + ni]; if (b < 0 || b === a) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    border[key] = (border[key] || 0) + 1;
  }
}
const routes = [];
for (const [key, len] of Object.entries(border)) {
  if (len < 4) continue; // ignore corner touches (< 1° of shared border)
  const [a, b] = key.split("|").map(Number);
  routes.push([ids[a], ids[b]]);
}
for (const [a, b] of SEA_LANES) routes.push([a, b]);
routes.sort((p, q) => idx[p[0]] - idx[q[0]] || idx[p[1]] - idx[q[1]]);
for (const r of routes) if (idx[r[0]] > idx[r[1]]) r.reverse();
routes.sort((p, q) => idx[p[0]] - idx[q[0]] || idx[p[1]] - idx[q[1]]);

// ---------- trace region outlines into polygons ----------
function traceRegion(cellTest) {
  // directed unit edges, counter-clockwise around each cell (y up); key by start vertex
  const out = new Map();
  const add = (x0, y0, x1, y1) => { const k = `${x0},${y0}`; (out.get(k) || out.set(k, []).get(k)).push([x1, y1]); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!cellTest(j * W + i)) continue;
    const inR = (ni, nj) => ni >= 0 && nj >= 0 && ni < W && nj < H && cellTest(nj * W + ni);
    if (!inR(i, j - 1)) add(i, j, i + 1, j);         // bottom, left -> right
    if (!inR(i + 1, j)) add(i + 1, j, i + 1, j + 1); // right, up
    if (!inR(i, j + 1)) add(i + 1, j + 1, i, j + 1); // top, right -> left
    if (!inR(i - 1, j)) add(i, j + 1, i, j);         // left, down
  }
  const rings = [];
  while (out.size) {
    const startKey = out.keys().next().value;
    let [x, y] = startKey.split(",").map(Number);
    const ring = [[x, y]];
    let prev = null;
    for (;;) {
      const k = `${x},${y}`, cand = out.get(k);
      if (!cand) break;
      let pick = 0;
      if (cand.length > 1 && prev) { // at a pinch point keep turning left so rings stay simple
        const [dx, dy] = [x - prev[0], y - prev[1]];
        pick = cand.findIndex(([nx, ny]) => (nx - x) === -dy && (ny - y) === dx);
        if (pick < 0) pick = 0;
      }
      const [nx, ny] = cand.splice(pick, 1)[0];
      if (!cand.length) out.delete(k);
      prev = [x, y]; x = nx; y = ny;
      ring.push([x, y]);
      if (`${x},${y}` === startKey && !out.has(startKey)) break;
      if (`${x},${y}` === startKey) break;
    }
    // drop collinear points, convert to lon/lat
    const simp = [];
    for (let q = 0; q < ring.length - 1; q++) {
      const a = ring[(q - 1 + ring.length - 1) % (ring.length - 1)], b = ring[q], c = ring[q + 1];
      if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) simp.push(b);
    }
    const pts = simp.map(([gx, gy]) => [+(B.minLon + gx * RES).toFixed(2), +(B.minLat + gy * RES).toFixed(2)]);
    pts.push(pts[0]);
    rings.push(pts);
  }
  const signed = r => { let a = 0; for (let q = 0; q < r.length - 1; q++) a += r[q][0] * r[q + 1][1] - r[q + 1][0] * r[q][1]; return a / 2; };
  const outers = rings.filter(r => signed(r) > 0), holes = rings.filter(r => signed(r) < 0);
  const polys = outers.map(o => [o]);
  for (const h of holes) {
    const p = polys.find(pl => pointInPoly(h[0], pl[0])) || polys[0];
    p.push(h);
  }
  return polys;
}

const regionIds = [...new Set(sc.nodes.map(n => n.regionId))];
const features = regionIds.map(rid => {
  const members = new Set(sc.nodes.filter(n => n.regionId === rid).map(n => idx[n.id]));
  const polys = traceRegion(c => members.has(owner[c]));
  const primary = sc.nodes.find(n => n.id === rid) || sc.nodes.find(n => n.regionId === rid);
  return { id: rid, name: primary.name, geometry: { type: "MultiPolygon", coordinates: polys } };
});

// ---------- summary + checks ----------
const cellsOf = {};
for (let c = 0; c < W * H; c++) if (owner[c] >= 0) cellsOf[owner[c]] = (cellsOf[owner[c]] || 0) + 1;
const missing = ids.filter(id => !cellsOf[idx[id]]);
if (missing.length) throw new Error(`cities with no land: ${missing.join(", ")}`);
for (const id of ids) {
  const [px, py] = CITY[id];
  const c = Math.floor((py - B.minLat) / RES) * W + Math.floor((px - B.minLon) / RES);
  if (owner[c] !== idx[id]) throw new Error(`${id} is not inside its own region`);
}
const seen = new Set([ids[0]]), q = [ids[0]];
while (q.length) { const a = q.shift(); for (const [p, r] of routes) { const o = p === a ? r : r === a ? p : null; if (o && !seen.has(o)) { seen.add(o); q.push(o); } } }
if (seen.size !== ids.length) throw new Error(`route graph not connected: ${ids.filter(i => !seen.has(i)).join(", ")}`);
const deg = Object.fromEntries(ids.map(id => [id, routes.filter(r => r.includes(id)).length]));
console.log(`regions ${features.length}, routes ${routes.length}, polygons ${features.reduce((s, f) => s + f.geometry.coordinates.length, 0)}`);
console.log("cells:", ids.map(id => `${id}=${cellsOf[idx[id]]}`).join(" "));
console.log("degree:", Object.entries(deg).map(([k, v]) => `${k}=${v}`).join(" "));
const cross = routes.filter(([a, b]) => { const s = x => sc.nodes.find(n => n.id === x).owner; return s(a) !== s(b); });
console.log("border routes between factions:", cross.length);
if (CHECK_ONLY) process.exit(0);

// ---------- write ----------
// 1) scenario.json: city positions and routes
for (const n of sc.nodes) { n.lon = CITY[n.id][0]; n.lat = CITY[n.id][1]; }
sc.routes = routes;
let t = JSON.stringify(sc, null, 2);
if (scenarioSrc.includes("\r\n")) t = t.replace(/\n/g, "\r\n");
fs.writeFileSync(scenarioPath, t);

// 2) client/data/scenarios.js: same positions and routes inside the Valkarion block
const cliPath = path.join(ROOT, "client", "data", "scenarios.js");
let s = fs.readFileSync(cliPath, "utf8");
const nl = s.includes("\r\n") ? "\r\n" : "\n";
const a = s.indexOf('"id": "valkarion_sector"');
const b = s.indexOf('"raceStorylines"', a);
let seg = s.slice(a, b);
for (const n of sc.nodes) {
  const i = seg.indexOf(`"id": "${n.id}",`); if (i < 0) throw new Error(`client node ${n.id}`);
  const end = seg.indexOf("}", i);
  let block = seg.slice(i, end);
  block = block.replace(/"lon": -?[\d.]+/, `"lon": ${n.lon}`).replace(/"lat": -?[\d.]+/, `"lat": ${n.lat}`);
  seg = seg.slice(0, i) + block + seg.slice(end);
}
const r0 = seg.indexOf('"routes": [');
let depth = 0, r1 = seg.indexOf("[", r0);
for (let k = r1; k < seg.length; k++) { if (seg[k] === "[") depth++; else if (seg[k] === "]" && !--depth) { r1 = k; break; } }
const routesTxt = JSON.stringify(routes, null, 2).split("\n").map((l, k) => (k ? "    " + l : l)).join(nl);
seg = seg.slice(0, seg.indexOf("[", r0)) + routesTxt + seg.slice(r1 + 1);
s = s.slice(0, a) + seg + s.slice(b);
fs.writeFileSync(cliPath, s);

// 3) client/data/maps.js: replace the Valkarion line (kept by scripts/vectorize-maps.ps1)
const mapsPath = path.join(ROOT, "client", "data", "maps.js");
const mlines = fs.readFileSync(mapsPath, "utf8").split(/\r?\n/).filter(l => !l.startsWith("// Valkarion") && !l.startsWith("window.MAP_GEOJSON.valkarion"));
while (mlines.length && mlines[mlines.length - 1] === "") mlines.pop();
mlines.push("// Valkarion Sector first continent (여명 협곡 대륙): its own shapes, made by tools/map_vectorizer/valkarion_continent.cjs (T046)");
mlines.push(`window.MAP_GEOJSON.valkarion = ${JSON.stringify(features)};`);
fs.writeFileSync(mapsPath, mlines.join(nl) + nl);

// 4) scenarios/valkarion_sector/map.geojson (reference copy, like the other scenarios)
const gj = { type: "FeatureCollection", features: features.map(f => ({ type: "Feature", id: f.id,
  properties: { name: f.name, owner: sc.territoryMap[f.id] || null }, geometry: f.geometry })) };
fs.writeFileSync(path.join(ROOT, "scenarios", "valkarion_sector", "map.geojson"), JSON.stringify(gj));
console.log("written");
