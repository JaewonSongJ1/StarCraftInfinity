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
      const borders = (this.sc.nodes || []).filter(n => {
        if (n.owner === playerFactionId) return false;
        return this.neighbors(n.id).some(nb => nb.owner === playerFactionId);
      });
      if (borders.length > 0) return borders;
      return this.getEnemyVertices(playerFactionId);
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
        const rid = n.regionId || n.id;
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

      const geoFeats = sc.mapBackdrop?.geoKey && global.MAP_GEOJSON
        ? global.MAP_GEOJSON[sc.mapBackdrop.geoKey]
        : null;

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
            const d = Math.hypot(cx - n.lon, cy - n.lat);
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
      const capturedIds = [];

      // 2. Capture target city (unless it's the sole last city before final mission or deep-strike non-hold)
      const canCapturePrimary = (remainingMissions === null || totalEnemiesBefore > 1);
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

          // If this faction has >= 2 remaining cities and we are NOT on the final 2 turns,
          // leave 1 city of this faction so the player gets a dedicated 1-mission "세력 완전 소탕전"!
          if (!isPenultimate && remainingMissions > 2 && sameFactionPool.length >= 2 && toFlip >= sameFactionPool.length) {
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
            loser.owner = winner.owner;
            loser.lossReason = `최근 ${winFac.name}이(가) ${loseFac.name}으로부터 점령했습니다.`;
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
            if (changed) {
              triggeredEventMsg = `[${ev.year}년] ${ev.title}`;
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

      // If any rival faction is down to 1 city on our border, prioritize surfacing it so the player can finish it off!
      const enemyCountsNow = this.getAliveEnemyFactions(playerFactionId);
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

  global.TerritoryEngine = { StrategicGraph };
})(typeof window !== "undefined" ? window : globalThis);
