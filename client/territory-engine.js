// StarCraft Infinity — Graph-Based Strategic Territory Engine
// Models cities as vertices V, routes as edges E in an undirected strategic graph G = (V, E).
// Enforces strict graph invariants:
//   1. Monochromatic BFS cascade: capturing a city of faction F NEVER spills over into another faction F2 != F.
//   2. Faction elimination cleanup: when a defending faction has 1 city left, it becomes a dedicated 1-mission cleanup.
//   3. Zero-stall / Zero-early-unification pacing across 5 / 10 / 15 / 20 / infinite (20-mission sectors).
//   4. Climax peak right up to penultimate mission (M_{L-1}), leaving 1 final remnant city for M_L.
//   5. Stronghold-first polygon coloring (majority per regionId + Voronoi for empty regions).

(function (global) {
  "use strict";

  // --- One city per map region -------------------------------------------------------------
  // A map region (GeoJSON feature) that contains several cities is split at runtime into one cell
  // per city (Voronoi cells clipped to the region outline). Each city then owns exactly one region,
  // so capturing it repaints its own area. Split cells get the id "<regionId>::<nodeId>".
  const SPLIT_SEP = "::";

  // Sutherland-Hodgman: keep the part of a closed ring where a*x + b*y <= c.
  function clipRingHalfPlane(ring, a, b, c) {
    const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1) : ring.slice();
    const out = [];
    const inside = p => a * p[0] + b * p[1] <= c + 1e-9;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const curIn = inside(cur), prevIn = inside(prev);
      if (curIn !== prevIn) {
        const dp = a * prev[0] + b * prev[1] - c;
        const dc = a * cur[0] + b * cur[1] - c;
        const t = dp / (dp - dc);
        out.push([+(prev[0] + (cur[0] - prev[0]) * t).toFixed(4), +(prev[1] + (cur[1] - prev[1]) * t).toFixed(4)]);
      }
      if (curIn) out.push(cur);
    }
    if (out.length < 3) return null;
    out.push(out[0]);
    return out;
  }

  // Cell of `node` inside `geometry`: every point closer to node than to the other cities of the region.
  function voronoiCellGeometry(geometry, node, others) {
    const polys = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    const cellPolys = [];
    polys.forEach(poly => {
      let ring = poly[0];
      for (const o of others) {
        if (!ring) break;
        // |p-n|^2 <= |p-o|^2  <=>  2(o-n).p <= |o|^2 - |n|^2
        const a = 2 * (o.lon - node.lon), b = 2 * (o.lat - node.lat);
        const c = (o.lon * o.lon + o.lat * o.lat) - (node.lon * node.lon + node.lat * node.lat);
        ring = clipRingHalfPlane(ring, a, b, c);
      }
      if (ring) cellPolys.push([ring]);
    });
    if (!cellPolys.length) return null;
    return cellPolys.length === 1
      ? { type: "Polygon", coordinates: cellPolys[0] }
      : { type: "MultiPolygon", coordinates: cellPolys };
  }

  // --- Natural split line for a region with two cities (T095) -------------------------------
  // The straight bisector is replaced by a wavy line v = h(u) in a frame centred between the two
  // cities (u along the bisector, v from city A toward city B). h is a piecewise-linear fractal
  // noise seeded by the region and the city ids, so the same layout always gives the same line.
  // Both cells are cut by the same curve (one keeps v <= h(u), the other v >= h(u)) and share the
  // exact same vertices, so there is no gap or overlap. |h| stays below 42% of half the city
  // distance, so each city stays on its own side.
  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function latticeValue(seed, i) {
    let h = Math.imul(seed ^ Math.imul(i | 0, 374761393), 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  }

  function valueNoise(seed, x) {
    const i = Math.floor(x), f = x - i;
    const s = f * f * (3 - 2 * f);
    const a = latticeValue(seed, i), b = latticeValue(seed, i + 1);
    return a + (b - a) * s;
  }

  function ringsOf(geometry) {
    const polys = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    return polys.map(p => p[0]);
  }

  // Build the split curve for cities a, b over the given region geometry.
  function buildSplitCurve(geometry, a, b, seedKey) {
    const dx = b.lon - a.lon, dy = b.lat - a.lat;
    const d = Math.hypot(dx, dy);
    if (!(d > 1e-9)) return null;
    const ey = [dx / d, dy / d];          // from a toward b
    const ex = [-ey[1], ey[0]];           // along the bisector
    const m = [(a.lon + b.lon) / 2, (a.lat + b.lat) / 2];
    let uMin = Infinity, uMax = -Infinity, edgeLens = [];
    ringsOf(geometry).forEach(ring => {
      for (let i = 0; i < ring.length; i++) {
        const u = (ring[i][0] - m[0]) * ex[0] + (ring[i][1] - m[1]) * ex[1];
        if (u < uMin) uMin = u;
        if (u > uMax) uMax = u;
        if (i > 0) edgeLens.push(Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]));
      }
    });
    const span = uMax - uMin;
    if (!(span > 1e-9)) return null;
    edgeLens.sort((p, q) => p - q);
    const medianEdge = edgeLens.length ? edgeLens[edgeLens.length >> 1] : span / 40;
    // Vertex spacing like the region's own outline; wiggle size relative to the cut length.
    const step = Math.min(span / 16, Math.max(span / 90, medianEdge));
    // Large bends plus a small per-vertex jitter like the jagged outlines; together they stay
    // under 42% of half the city distance, so neither city can end up on the wrong side.
    const limit = (d / 2) * 0.42;
    const jitter = Math.min(medianEdge * 0.45, limit * 0.2);
    const amp = Math.min(span * 0.13, limit - jitter);
    const seed = hashString(seedKey);
    const octaves = [[span / 2.2, 1], [span / 5, 0.55], [span / 11, 0.3]];
    const wSum = octaves.reduce((s, o) => s + o[1], 0);
    const u0 = uMin - step, count = Math.ceil((uMax + step - u0) / step);
    const us = [], hs = [];
    for (let k = 0; k <= count; k++) {
      const u = u0 + k * step;
      let v = 0;
      octaves.forEach(([wl, w], oi) => { v += w * valueNoise((seed + oi * 1013904223) >>> 0, u / wl); });
      us.push(u);
      hs.push(amp * v / wSum + jitter * latticeValue((seed ^ 0x5bd1e995) >>> 0, k));
    }
    return { m, ex, ey, us, hs };
  }

  function curveToXY(curve, u, v) {
    return [+(curve.m[0] + curve.ex[0] * u + curve.ey[0] * v).toFixed(4),
            +(curve.m[1] + curve.ex[1] * u + curve.ey[1] * v).toFixed(4)];
  }

  function curveH(curve, u) {
    const { us, hs } = curve;
    if (u <= us[0]) return hs[0];
    const last = us.length - 1;
    if (u >= us[last]) return hs[last];
    let k = Math.floor((u - us[0]) / (us[1] - us[0]));
    k = Math.max(0, Math.min(last - 1, k));
    const t = (u - us[k]) / (us[k + 1] - us[k]);
    return hs[k] + (hs[k + 1] - hs[k]) * t;
  }

  // Keep the part of a closed ring where sign * (v - h(u)) <= 0. Like Sutherland-Hodgman, but the
  // cut follows the curve: between leaving and re-entering, the curve's own vertices are inserted.
  function clipRingByCurve(ring, curve, sign, stats) {
    const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
      ? ring.slice(0, -1) : ring.slice();
    if (pts.length < 3) return null;
    const uvOf = p => {
      const rx = p[0] - curve.m[0], ry = p[1] - curve.m[1];
      return [rx * curve.ex[0] + ry * curve.ex[1], rx * curve.ey[0] + ry * curve.ey[1]];
    };
    const side = (u, v) => sign * (v - curveH(curve, u));
    const uv = pts.map(uvOf);
    const s = uv.map(([u, v]) => side(u, v));
    const start = s.findIndex(x => x <= 1e-9);
    if (start < 0) return null;
    if (s.every(x => x <= 1e-9)) return ring;

    const out = [];
    let exitU = null;
    const pushCurve = (fromU, toU) => {
      const { us } = curve;
      if (fromU < toU) { for (let k = 0; k < us.length; k++) if (us[k] > fromU && us[k] < toU) out.push(curveToXY(curve, us[k], curve.hs[k])); }
      else { for (let k = us.length - 1; k >= 0; k--) if (us[k] < fromU && us[k] > toU) out.push(curveToXY(curve, us[k], curve.hs[k])); }
    };
    const n = pts.length;
    for (let step = 0; step < n; step++) {
      const i = (start + step) % n, j = (i + 1) % n;
      const p = pts[i], q = pts[j];
      if (s[i] <= 1e-9) out.push(p);
      // Walk the edge through the curve's breakpoints; the side value is linear between them.
      const [up, vp] = uv[i], [uq, vq] = uv[j];
      const ts = [0];
      if (Math.abs(uq - up) > 1e-12) {
        const lo = Math.min(up, uq), hi = Math.max(up, uq);
        const ks = [];
        curve.us.forEach(u => { if (u > lo && u < hi) ks.push((u - up) / (uq - up)); });
        ks.sort((x, y) => x - y).forEach(t => ts.push(t));
      }
      ts.push(1);
      let prevT = 0, prevS = s[i];
      for (let k = 1; k < ts.length; k++) {
        const t = ts[k];
        const curS = k === ts.length - 1 ? s[j] : side(up + (uq - up) * t, vp + (vq - vp) * t);
        const prevIn = prevS <= 1e-9, curIn = curS <= 1e-9;
        if (prevIn !== curIn) {
          const f = prevS / (prevS - curS);
          const tc = prevT + (t - prevT) * f;
          const uc = up + (uq - up) * tc;
          const x = [+(p[0] + (q[0] - p[0]) * tc).toFixed(4), +(p[1] + (q[1] - p[1]) * tc).toFixed(4)];
          if (stats) stats.crossings++;
          if (prevIn) { out.push(x); exitU = uc; }
          else { if (exitU !== null) pushCurve(exitU, uc); out.push(x); exitU = null; }
        }
        prevT = t; prevS = curS;
      }
    }
    if (out.length < 3) return null;
    out.push(out[0]);
    return out;
  }

  // The two cells of a region holding exactly two cities, split by the natural curve.
  // A cut that crosses an outline more than twice leaves an extra piece (a bend through a narrow
  // neck, or even the straight line across a hooked region). Candidates are tried from the full wave
  // down to the straight line (scale 0), each with a few fixed seed variants. The first one crossing
  // every outline at most twice wins; otherwise the one with the fewest crossings (larger wave first).
  const WAVE_SCALES = [1, 0.6, 0.35, 0.15, 0];
  const WAVE_VARIANTS = 6;

  function naturalSplitCells(geometry, a, b, seedKey) {
    const polys = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    const crossingsOf = c => polys.map(poly => { const st = { crossings: 0 }; clipRingByCurve(poly[0], c, 1, st); return st.crossings; });
    const bases = [];
    for (let v = 0; v < WAVE_VARIANTS; v++) {
      const base = buildSplitCurve(geometry, a, b, v ? seedKey + "#" + v : seedKey);
      if (!base) return null;
      bases.push(base);
    }
    let curve = null, bestTotal = Infinity;
    search:
    for (const k of WAVE_SCALES) {
      for (const base of bases) {
        const c = { ...base, hs: base.hs.map(h => h * k) };
        const cr = crossingsOf(c);
        if (cr.every(n => n <= 2)) { curve = c; break search; }
        const total = cr.reduce((s, n) => s + n, 0);
        if (total < bestTotal) { bestTotal = total; curve = c; }
        if (k === 0) break; // every variant is the same straight line
      }
    }
    const cellOf = sign => {
      const cellPolys = [];
      polys.forEach(poly => { const r = clipRingByCurve(poly[0], curve, sign); if (r) cellPolys.push([r]); });
      if (!cellPolys.length) return null;
      return cellPolys.length === 1 ? { type: "Polygon", coordinates: cellPolys[0] } : { type: "MultiPolygon", coordinates: cellPolys };
    };
    return [cellOf(1), cellOf(-1)];
  }

  // Region features for this scenario with shared regions split per city (cached per node layout).
  function getScenarioGeoFeatures(sc) {
    const geoKey = sc && sc.mapBackdrop && sc.mapBackdrop.geoKey;
    const base = geoKey && global.MAP_GEOJSON ? global.MAP_GEOJSON[geoKey] : null;
    if (!Array.isArray(base)) return null;
    const nodes = (sc.nodes || []).filter(n => n.regionId && typeof n.lon === "number" && typeof n.lat === "number");
    const sig = geoKey + "|" + nodes.map(n => n.id + "@" + n.regionId + "@" + n.lon + "," + n.lat).join(";");
    if (sc._geoSplitCache && sc._geoSplitCache.sig === sig) return sc._geoSplitCache.feats;

    const byRegion = {};
    nodes.forEach(n => { (byRegion[n.regionId] = byRegion[n.regionId] || []).push(n); });
    const keyByNode = {};
    const feats = [];
    base.forEach(feat => {
      const cities = byRegion[feat.id];
      if (!cities || cities.length < 2) { feats.push(feat); return; }
      let cells = null;
      if (cities.length === 2) {
        // Two cities: a natural wavy line (T095). Order by id so the line does not depend on node order.
        const [a, b] = cities.slice().sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
        const pair = naturalSplitCells(feat.geometry, a, b, geoKey + "|" + feat.id + "|" + a.id + "|" + b.id);
        if (pair && pair[0] && pair[1]) cells = [{ n: a, geometry: pair[0] }, { n: b, geometry: pair[1] }];
      }
      // Three or more cities (none on the current maps) keep the straight Voronoi cells.
      if (!cells) cells = cities.map(n => ({ n, geometry: voronoiCellGeometry(feat.geometry, n, cities.filter(o => o !== n)) }));
      if (cells.some(c => !c.geometry)) { feats.push(feat); return; } // degenerate: keep the region whole
      cells.forEach(({ n, geometry }) => {
        const id = feat.id + SPLIT_SEP + n.id;
        keyByNode[n.id] = id;
        feats.push({ ...feat, id, splitFrom: feat.id, splitNodeId: n.id, geometry });
      });
    });
    sc._geoSplitCache = { sig, feats, keyByNode };
    return feats;
  }

  // Region key a city belongs to (its split cell id when its region is shared).
  function regionKeyOf(sc, node) {
    if (!node) return null;
    getScenarioGeoFeatures(sc);
    const split = sc._geoSplitCache && sc._geoSplitCache.keyByNode[node.id];
    return split || node.regionId || node.id;
  }

  class StrategicGraph {
    constructor(scenario) {
      this.sc = scenario;
      this.vertices = new Map();
      this.adj = new Map();
      this.build();
    }

    build() {
      const nodes = this.sc.nodes || [];
      nodes.forEach(n => {
        this.vertices.set(n.id, n);
        this.adj.set(n.id, new Set());
      });

      (this.sc.routes || []).forEach(([a, b]) => {
        if (this.adj.has(a) && this.adj.has(b) && a !== b) {
          this.adj.get(a).add(b);
          this.adj.get(b).add(a);
        }
      });

      // Ensure graph connectivity: any isolated vertex connects to its 2 nearest geographic neighbors
      nodes.forEach(n => {
        if (this.adj.get(n.id).size > 0) return;
        const nearest = nodes
          .filter(other => other.id !== n.id)
          .sort((a, b) => this.dist(n, a) - this.dist(n, b))
          .slice(0, 2);
        nearest.forEach(nb => {
          this.adj.get(n.id).add(nb.id);
          this.adj.get(nb.id).add(n.id);
        });
      });
    }

    dist(a, b) {
      return Math.hypot((a.lon || 0) - (b.lon || 0), (a.lat || 0) - (b.lat || 0));
    }

    neighbors(id) {
      const s = this.adj.get(id);
      if (!s) return [];
      const out = [];
      s.forEach(nid => {
        const v = this.vertices.get(nid);
        if (v) out.push(v);
      });
      return out;
    }

    getFactionVertices(factionId) {
      return (this.sc.nodes || []).filter(n => n.owner === factionId);
    }

    getEnemyVertices(playerFactionId) {
      return (this.sc.nodes || []).filter(n => n.owner !== playerFactionId);
    }

    getAliveEnemyFactions(playerFactionId) {
      const counts = new Map();
      (this.sc.nodes || []).forEach(n => {
        if (n.owner !== playerFactionId) {
          counts.set(n.owner, (counts.get(n.owner) || 0) + 1);
        }
      });
      return counts; // Map<factionId, cityCount>
    }

    // Graph cut boundary: enemy vertices directly adjacent via edge E to at least one player vertex
    getBorderEnemies(playerFactionId) {
      const protectedBossId = (this.sc.finalBossFactionId && this.sc.finalBossFactionId !== playerFactionId)
        ? this.sc.finalBossFactionId
        : null;
      const enemyCounts = this.getAliveEnemyFactions(playerFactionId);
      const bossCount = protectedBossId ? (enemyCounts.get(protectedBossId) || 0) : 0;
      const otherEnemiesAlive = protectedBossId
        ? Array.from(enemyCounts.entries()).some(([fid, cnt]) => fid !== protectedBossId && cnt > 0)
        : false;
      const holdLastBoss = !!(protectedBossId && bossCount === 1 && otherEnemiesAlive);

      const filterHeld = list => holdLastBoss ? list.filter(n => n.owner !== protectedBossId) : list;

      const borders = filterHeld((this.sc.nodes || []).filter(n => {
        if (n.owner === playerFactionId) return false;
        return this.neighbors(n.id).some(nb => nb.owner === playerFactionId);
      }));
      if (borders.length > 0) return borders;
      const fallback = filterHeld(this.getEnemyVertices(playerFactionId));
      return fallback.length > 0 ? fallback : this.getEnemyVertices(playerFactionId);
    }

    // Interior enemy vertices (not adjacent to player territory) — candidates for ~5% airborne/amphibious raids
    getInteriorEnemies(playerFactionId) {
      const borderIds = new Set(this.getBorderEnemies(playerFactionId).map(n => n.id));
      return (this.sc.nodes || []).filter(n => n.owner !== playerFactionId && !borderIds.has(n.id));
    }

    // Monochromatic BFS strictly inside the induced subgraph G[V_targetFaction]
    // Guarantees cascade expansion NEVER spills over into a different rival race!
    getSameFactionCascadeCandidates(startNode, targetFactionId) {
      const visited = new Set([startNode.id]);
      const queue = [startNode];
      const reachable = [];

      while (queue.length > 0) {
        const cur = queue.shift();
        const nbs = this.neighbors(cur.id)
          .filter(nb => nb.owner === targetFactionId && !visited.has(nb.id))
          .sort((a, b) => this.dist(startNode, a) - this.dist(startNode, b));
        for (const nb of nbs) {
          visited.add(nb.id);
          reachable.push(nb);
          queue.push(nb);
        }
      }

      // If targetFaction has a disconnected exclave of the SAME faction, append by distance (never other factions!)
      const remainingSame = (this.sc.nodes || [])
        .filter(n => n.owner === targetFactionId && !visited.has(n.id))
        .sort((a, b) => this.dist(startNode, a) - this.dist(startNode, b));

      return [...reachable, ...remainingSame];
    }

    // Rival-vs-rival border edges (neither endpoint belongs to player)
    getRivalBorderEdges(playerFactionId) {
      const pairs = [];
      const seen = new Set();
      (this.sc.nodes || []).forEach(u => {
        if (u.owner === playerFactionId) return;
        this.neighbors(u.id).forEach(v => {
          if (v.owner === playerFactionId || v.owner === u.owner) return;
          const key = u.id < v.id ? `${u.id}|${v.id}` : `${v.id}|${u.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            pairs.push([u, v]);
          }
        });
      });
      return pairs;
    }

    // Classify mission role & difficulty hint for a candidate city
    classifyMissionRole(node, playerFactionId, nextMissionNum, targetLimit) {
      if (!node) return { role: "normal", label: "" };
      const enemyCounts = this.getAliveEnemyFactions(playerFactionId);
      const defCount = enemyCounts.get(node.owner) || 0;
      const totalEnemies = this.getEnemyVertices(playerFactionId).length;

      if (node.isDeepStrike) {
        return { role: "deep_strike", label: node.deepStrikeKind || "공수부대 · 상륙작전" };
      }
      if (nextMissionNum <= 1) {
        return { role: "warmup", label: "초기 교두보 확보" };
      }
      if (totalEnemies <= 1 || (targetLimit && nextMissionNum >= targetLimit)) {
        return { role: "final_cleanup", label: "최후의 잔당 소탕" };
      }
      if (defCount === 1) {
        return { role: "faction_elimination", label: "세력 완전 소탕전" };
      }
      if (targetLimit && nextMissionNum === targetLimit - 1) {
        return { role: "climax", label: "최종 결전" };
      }
      return { role: "normal", label: "" };
    }

    // Rebuild map region polygons (territoryMap) strictly respecting stronghold ownership + Voronoi for empty regions
    rebuildPolygons(playerFactionId) {
      const sc = this.sc;
      if (!sc.territoryMap) return;

      const regionCities = {};
      (sc.nodes || []).forEach(n => {
        const rid = regionKeyOf(sc, n);
        if (!regionCities[rid]) regionCities[rid] = [];
        regionCities[rid].push(n);
      });

      const pickRegionOwner = (cities) => {
        const counts = {};
        cities.forEach(c => { counts[c.owner] = (counts[c.owner] || 0) + 1; });
        const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        if (entries.length > 1 && entries[0][1] === entries[1][1]) {
          // Tie: keep non-player until ALL cities in that region fall
          const nonPlayer = entries.find(([fid]) => fid !== playerFactionId);
          return nonPlayer ? nonPlayer[0] : entries[0][0];
        }
        return entries[0][0];
      };

      const geoFeats = getScenarioGeoFeatures(sc);

      const facNodeCounts = {};
      (sc.nodes || []).forEach(n => {
        facNodeCounts[n.owner] = (facNodeCounts[n.owner] || 0) + 1;
      });
      const compactSet = new Set(Array.isArray(sc.compactFootholdFactions) ? sc.compactFootholdFactions : []);

      if (geoFeats) {
        geoFeats.forEach(feat => {
          if (regionCities[feat.id]) {
            sc.territoryMap[feat.id] = pickRegionOwner(regionCities[feat.id]);
            return;
          }
          const ring = feat.geometry?.type === "MultiPolygon"
            ? feat.geometry.coordinates[0]?.[0]
            : feat.geometry?.coordinates?.[0];
          if (!ring || !ring.length) return;
          let sx = 0, sy = 0;
          ring.forEach(p => { sx += p[0]; sy += p[1]; });
          const cx = sx / ring.length, cy = sy / ring.length;
          let nearest = null, bestDist = Infinity;
          (sc.nodes || []).forEach(n => {
            if (typeof n.lon !== "number" || typeof n.lat !== "number") return;
            let d = Math.hypot(cx - n.lon, cy - n.lat);
            if (compactSet.has(n.owner) && (facNodeCounts[n.owner] || 0) <= 2) {
              d *= 1.85;
            }
            if (d < bestDist) { bestDist = d; nearest = n; }
          });
          if (nearest) sc.territoryMap[feat.id] = nearest.owner;
        });
      } else {
        Object.keys(regionCities).forEach(rid => {
          sc.territoryMap[rid] = pickRegionOwner(regionCities[rid]);
        });
      }
    }

    // Main graph transaction on mission victory
    resolveVictory({
      playerFactionId,
      playerRace,
      selectedNodeId,
      serverEvent,
      isEnding,
      completedCount,
      targetLimit,
      getFaction,
      rng = Math.random
    }) {
      const sc = this.sc;
      const rivalFactions = (sc.factions || []).filter(f => f.id !== playerFactionId);

      // 1. Final mission: complete 100% unification!
      if (isEnding) {
        (sc.nodes || []).forEach(n => {
          n.owner = playerFactionId;
          n.flashpoint = false;
          delete n.lossReason;
          delete n.isDeepStrike;
          delete n.deepStrikeKind;
        });
        if (sc.territoryMap) {
          Object.keys(sc.territoryMap).forEach(rid => { sc.territoryMap[rid] = playerFactionId; });
        }
        return {
          capturedIds: [],
          eliminatedFactionId: null,
          nextSelectedId: null,
          message: "전 지역을 통일했습니다!"
        };
      }

      // Locate attacked target city
      const fp = (sc.nodes || []).find(n => n.id === selectedNodeId && n.owner !== playerFactionId)
        || (sc.nodes || []).find(n => n.flashpoint && n.owner !== playerFactionId)
        || this.getBorderEnemies(playerFactionId)[0];
      if (!fp) {
        return { capturedIds: [], eliminatedFactionId: null, nextSelectedId: null, message: null };
      }

      const defendingFactionId = fp.owner;
      const wasDeepStrike = !!fp.isDeepStrike;

      // Clear previous deep-strike flags
      (sc.nodes || []).forEach(n => {
        delete n.isDeepStrike;
        delete n.deepStrikeKind;
      });

      const remainingMissions = (typeof targetLimit === "number" && targetLimit > 0 && typeof completedCount === "number")
        ? Math.max(0, targetLimit - completedCount)
        : null;

      const totalEnemiesBefore = this.getEnemyVertices(playerFactionId).length;
      const defEnemiesBefore = this.getFactionVertices(defendingFactionId).length;
      const protectedBossId = (sc.finalBossFactionId && sc.finalBossFactionId !== playerFactionId)
        ? sc.finalBossFactionId
        : null;
      const otherNonBossAliveBefore = protectedBossId
        ? (sc.nodes || []).some(n => n.owner !== playerFactionId && n.owner !== protectedBossId)
        : false;
      const capturedIds = [];

      // 2. Capture target city (unless it's the sole last city before final mission,
      //    or the last stronghold of finalBossFactionId while another enemy faction is still alive)
      const isHeldFinalBossCity = !!(protectedBossId && defendingFactionId === protectedBossId && defEnemiesBefore <= 1 && otherNonBossAliveBefore);
      const canCapturePrimary = (remainingMissions === null || totalEnemiesBefore > 1) && !isHeldFinalBossCity;
      let primaryCaptured = false;
      if (wasDeepStrike) {
        if (canCapturePrimary && rng() < 0.30) {
          fp.owner = playerFactionId;
          delete fp.lossReason;
          capturedIds.push(fp.id);
          primaryCaptured = true;
        }
      } else if (canCapturePrimary) {
        fp.owner = playerFactionId;
        delete fp.lossReason;
        capturedIds.push(fp.id);
        primaryCaptured = true;
      }
      fp.flashpoint = false;

      // Check if defending faction was just completely eliminated on a 1-city cleanup
      const defRemainingAfterPrimary = this.getFactionVertices(defendingFactionId).length;
      let eliminatedFactionId = (primaryCaptured && defEnemiesBefore > 0 && defRemainingAfterPrimary === 0)
        ? defendingFactionId
        : null;

      // 3. Monochromatic Same-Faction Graph Cascade (strictly within G[V_defendingFaction]!)
      //    - NEVER captures cities belonging to a different rival faction!
      //    - NEVER drops total remaining enemies below remainingMissions (prevents 1-2 city stalls on 20-mission runs!)
      //    - On penultimate mission (remainingMissions === 1): massive breakthrough leaving 1 final remnant city!
      if (primaryCaptured && remainingMissions !== null && remainingMissions >= 1) {
        const totalEnemiesNow = this.getEnemyVertices(playerFactionId).length;

        // Hard floor: leave AT LEAST `remainingMissions` total enemies if we had enough,
        // and ALWAYS leave at least 1 final remnant city for the final mission!
        const minEnemiesToPreserve = Math.max(1, Math.min(totalEnemiesNow, remainingMissions));
        const maxSafeExtra = Math.max(0, totalEnemiesNow - minEnemiesToPreserve);

        if (maxSafeExtra > 0) {
          const sameFactionPool = this.getSameFactionCascadeCandidates(fp, defendingFactionId);
          // Do not accidentally eliminate the defending faction prematurely in early/mid if it would
          // skip its dedicated 1-city cleanup — unless we are on the penultimate climax sweep!
          const isPenultimate = (remainingMissions === 1);
          const p = targetLimit <= 2 ? 1.0 : Math.min(1, Math.max(0, (completedCount - 1) / Math.max(1, targetLimit - 2)));
          const aliveFactionsNow = this.getAliveEnemyFactions(playerFactionId);

          let desiredExtra = 0;
          if (isPenultimate) {
            // Penultimate climax breakthrough: sweep defending faction via same-faction BFS,
            // leaving 1 final remnant city if only 1 enemy faction remains!
            desiredExtra = maxSafeExtra;
          } else if (completedCount <= 1 || p < 0.30) {
            // Warmup & early deadlock: strictly 1 city = 1 region (0 extra!)
            desiredExtra = 0;
          } else if (p < 0.62) {
            // Midgame: cracks begin (~30% of surplus per mission, strictly same faction)
            desiredExtra = Math.max(0, Math.round(maxSafeExtra * 0.32));
          } else {
            // Late climax buildup (before penultimate): heavy pushes (~55% of surplus, strictly same faction)
            desiredExtra = Math.max(1, Math.round(maxSafeExtra * 0.55));
          }

          // STRICT MONOCHROMATIC INVARIANT: ONLY vertices in G[V_defendingFaction] may flip!
          // Never spills over into another race/faction!
          let toFlip = Math.min(desiredExtra, maxSafeExtra, sameFactionPool.length);

          // Arrival grace protection: a faction that recently arrived mid-campaign (e.g. Protoss orbital arrival)
          // should survive at least 1 turn before elimination (unless we're in a very short <=5 mission sprint or finale).
          const hasArrivalGrace = !!(sc._arrivalGrace && sc._arrivalGrace[defendingFactionId]);
          if (hasArrivalGrace && !isPenultimate && (targetLimit === null || targetLimit > 5) && remainingMissions >= 2) {
            if (sameFactionPool.length >= 1) {
              toFlip = 0; // Keep remaining foothold(s) alive for at least 1 follow-up turn!
            }
            delete sc._arrivalGrace[defendingFactionId];
          }

          // If defending faction is the designated final boss (e.g. Zerg in Earth Invasion for Terran/Protoss),
          // ALWAYS preserve at least 1 final boss stronghold while other enemies exist OR before the final mission!
          const otherNonBossAliveNow = protectedBossId
            ? (sc.nodes || []).some(n => n.owner !== playerFactionId && n.owner !== protectedBossId)
            : false;
          if (protectedBossId && defendingFactionId === protectedBossId && (otherNonBossAliveNow || remainingMissions >= 1) && sameFactionPool.length >= 1 && toFlip >= sameFactionPool.length) {
            toFlip = sameFactionPool.length - 1;
          }

          // Never let cascade accidentally wipe out the LAST remaining city of ANY faction in early/mid-game —
          // keep at least 1 city so the player gets a dedicated follow-up elimination mission!
          if (!isPenultimate && remainingMissions >= 2 && sameFactionPool.length >= 1 && toFlip >= sameFactionPool.length) {
            toFlip = sameFactionPool.length - 1;
          }
          // If this is the ONLY remaining enemy faction on isPenultimate, keep 1 final remnant city for M_L!
          if (isPenultimate && aliveFactionsNow.size <= 1 && sameFactionPool.length >= 1 && toFlip >= sameFactionPool.length) {
            toFlip = sameFactionPool.length - 1;
          }

          for (let i = 0; i < toFlip; i++) {
            const c = sameFactionPool[i];
            c.owner = playerFactionId;
            c.flashpoint = false;
            delete c.lossReason;
            capturedIds.push(c.id);
          }

          if (!eliminatedFactionId && this.getFactionVertices(defendingFactionId).length === 0) {
            eliminatedFactionId = defendingFactionId;
          }
        }
      }

      // 4. Rare push-pull loss (~5% total: 3% recapture, 2% same-race rebellion)
      //    Disabled in final 2 missions so climax & finale never feel sabotaged!
      const allowRandomEvents = (remainingMissions === null || remainingMissions >= 3);
      if (allowRandomEvents && rivalFactions.length > 0) {
        const eventType = serverEvent || (() => {
          const r = rng();
          if (r < 0.03) return "counterattack";
          if (r < 0.05) return "rebellion";
          return "expansion";
        })();
        if (eventType === "counterattack" || eventType === "rebellion") {
          // Only lose a player city on the actual border (adjacent to an enemy) so it makes geographic sense!
          const playerBorderNodes = (sc.nodes || []).filter(n =>
            n.owner === playerFactionId &&
            !capturedIds.includes(n.id) &&
            this.neighbors(n.id).some(nb => nb.owner !== playerFactionId)
          );
          if (playerBorderNodes.length > 0 && this.getFactionVertices(playerFactionId).length > 2) {
            const lost = playerBorderNodes[Math.floor(rng() * playerBorderNodes.length)];
            const adjEnemyFacIds = Array.from(new Set(
              this.neighbors(lost.id).filter(nb => nb.owner !== playerFactionId).map(nb => nb.owner)
            ));
            const rivalId = adjEnemyFacIds[Math.floor(rng() * adjEnemyFacIds.length)] || rivalFactions[0].id;
            const rival = getFaction(sc, rivalId);
            const isSameRace = String(rival?.race || "").toLowerCase() === String(playerRace || "").toLowerCase();
            lost.owner = rivalId;
            lost.lossReason = isSameRace
              ? `${rival.name}의 반란이 일어나 상실했습니다. 다시 제압해야 합니다.`
              : `${rival.name}의 기습으로 탈환당했습니다. 다시 확보해야 합니다.`;
          }
        }
      }

      // 5. Independent AI-vs-AI border clash (~10% chance, only when >=2 rival factions alive & not final 2 turns)
      if (allowRandomEvents && rng() < 0.10) {
        const rivalEdges = this.getRivalBorderEdges(playerFactionId);
        if (rivalEdges.length > 0) {
          const [u, v] = rivalEdges[Math.floor(rng() * rivalEdges.length)];
          const [winner, loser] = rng() < 0.5 ? [u, v] : [v, u];
          // Don't accidentally eliminate a rival faction offscreen via AI-vs-AI if it only has 1 city left
          if (this.getFactionVertices(loser.owner).length > 1) {
            const winFac = getFaction(sc, winner.owner);
            const loseFac = getFaction(sc, loser.owner);
            const wfName = winFac?.name || "적 세력";
            const lfName = loseFac?.name || "상대 세력";
            const lastH = (() => {
              for (let i = wfName.length - 1; i >= 0; i--) {
                const c = wfName.charCodeAt(i);
                if (c >= 0xac00 && c <= 0xd7a3) return c;
              }
              return -1;
            })();
            const josaIg = lastH >= 0 && ((lastH - 0xac00) % 28 !== 0) ? "이" : "가";
            const lastH2 = (() => {
              for (let i = lfName.length - 1; i >= 0; i--) {
                const c = lfName.charCodeAt(i);
                if (c >= 0xac00 && c <= 0xd7a3) return c;
              }
              return -1;
            })();
            const j2 = lastH2 >= 0 ? (lastH2 - 0xac00) % 28 : 0;
            const josaFrom = (j2 !== 0 && j2 !== 8) ? "으로부터" : "로부터";
            loser.owner = winner.owner;
            loser.lossReason = `최근 ${wfName}${josaIg} ${lfName}${josaFrom} 점령했습니다.`;
          }
        }
      }

      // 5.5. Historical timeline events (e.g. Three Kingdoms: 관도대전, 적벽대전, 익주 평정)
      //      Runs in parallel with the player's campaign, compressing minor warlords into the 3 major kingdoms
      //      WITHOUT ever taking cities the player already captured!
      let triggeredEventMsg = "";
      if (Array.isArray(sc.historicalEvents) && typeof targetLimit === "number" && targetLimit > 0 && typeof completedCount === "number") {
        if (!sc._triggeredEvents) sc._triggeredEvents = new Set();
        const prog = completedCount / targetLimit;
        for (const ev of sc.historicalEvents) {
          if (sc._triggeredEvents.has(ev.id)) continue;
          if (prog >= ev.minProgress) {
            sc._triggeredEvents.add(ev.id);
            let changed = false;
            (ev.absorptions || []).forEach(({ from, to }) => {
              if (from === playerFactionId) return;
              (sc.nodes || []).forEach(n => {
                if (n.owner === from) {
                  n.owner = to;
                  changed = true;
                }
              });
            });
            (ev.arrivals || []).forEach(({ factionId, preferredNodes, count }) => {
              if (!factionId || factionId === playerFactionId) return;
              const alreadyAlive = (sc.nodes || []).some(n => n.owner === factionId);
              if (alreadyAlive) return;
              const maxSpawn = Math.max(1, Number(count) || 2);
              const spawnedIds = new Set();
              // Prefer specified iconic landing cities if not already owned by player
              (preferredNodes || []).forEach(nid => {
                if (spawnedIds.size >= maxSpawn) return;
                const cand = (sc.nodes || []).find(n => n.id === nid && n.owner !== playerFactionId);
                if (cand) {
                  cand.owner = factionId;
                  delete cand.lossReason;
                  spawnedIds.add(cand.id);
                }
              });
              // Top up to maxSpawn from remaining non-player cities so the arriving faction gets a real foothold (2 cities)
              if (spawnedIds.size < maxSpawn) {
                const fallback = (sc.nodes || []).filter(n => n.owner !== playerFactionId && !spawnedIds.has(n.id));
                for (let i = 0; i < fallback.length && spawnedIds.size < maxSpawn; i++) {
                  fallback[i].owner = factionId;
                  delete fallback[i].lossReason;
                  spawnedIds.add(fallback[i].id);
                }
              }
              if (spawnedIds.size > 0) {
                if (!sc._arrivalGrace) sc._arrivalGrace = {};
                sc._arrivalGrace[factionId] = completedCount || 1;
                changed = true;
              }
            });
            if (changed) {
              triggeredEventMsg = ev.year ? `[${ev.year}년] ${ev.title}` : `⚡ ${ev.title}`;
            }
          }
        }
      }

      // 6. Rebuild region polygons strictly from vertex ownership
      this.rebuildPolygons(playerFactionId);

      // 7. Pick next frontier candidates (shuffled up to 4 + optional ~5% deep-strike target)
      (sc.nodes || []).forEach(n => { n.flashpoint = false; });
      const borderPool = this.getBorderEnemies(playerFactionId).slice();
      for (let i = borderPool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [borderPool[i], borderPool[j]] = [borderPool[j], borderPool[i]];
      }

      // On penultimate mission (remainingMissions === 1), if a designated finalBossFactionId (e.g. Zerg)
      // is alive alongside non-boss enemies, ensure non-boss enemies are prioritized so M_L is ALWAYS the final boss!
      const enemyCountsNow = this.getAliveEnemyFactions(playerFactionId);
      const bossHasOtherRivals = !!(protectedBossId && (enemyCountsNow.get(protectedBossId) || 0) >= 1
        && Array.from(enemyCountsNow.entries()).some(([fid, cnt]) => fid !== protectedBossId && cnt > 0));
      if (remainingMissions === 1 && bossHasOtherRivals) {
        const nonBossPool = borderPool.filter(n => n.owner !== protectedBossId);
        if (nonBossPool.length > 0) {
          borderPool.length = 0;
          nonBossPool.forEach(n => borderPool.push(n));
        }
      }

      // If any rival faction is down to 1 city on our border, prioritize surfacing it so the player can finish it off!
      borderPool.sort((a, b) => {
        const aElim = (enemyCountsNow.get(a.owner) || 99) === 1 ? 0 : 1;
        const bElim = (enemyCountsNow.get(b.owner) || 99) === 1 ? 0 : 1;
        return aElim - bElim;
      });

      const nextFirst = borderPool[0] || null;
      if (nextFirst) nextFirst.flashpoint = true;

      if (allowRandomEvents) {
        const interiorPool = this.getInteriorEnemies(playerFactionId);
        if (interiorPool.length > 0 && rng() < 0.05) {
          const target = interiorPool[Math.floor(rng() * interiorPool.length)];
          target.isDeepStrike = true;
          target.deepStrikeKind = rng() < 0.5 ? "특수 침투 · 암살/파괴" : "공수부대 · 상륙작전";
        }
      }

      const baseMsg = "전장 상황이 업데이트되었습니다. 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";
      return {
        capturedIds,
        eliminatedFactionId,
        nextSelectedId: nextFirst ? nextFirst.id : null,
        message: triggeredEventMsg ? `역사 사건: ${triggeredEventMsg}\n${baseMsg}` : baseMsg
      };
    }
  }

  global.TerritoryEngine = { StrategicGraph, getScenarioGeoFeatures, regionKeyOf };
})(typeof window !== "undefined" ? window : globalThis);
