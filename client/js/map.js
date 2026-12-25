// Campaign map: territory thumbnails, the GeoJSON renderer, zoom and pan, renderMap,
// a city's battle context.
// Part of the client split from app.js (T066); all page scripts share one global scope.

function getScenarioGeoFeatures(sc) {
  return (window.TerritoryEngine && window.TerritoryEngine.getScenarioGeoFeatures(sc)) || [];
}

function regionKeyOf(sc, node) {
  return window.TerritoryEngine ? window.TerritoryEngine.regionKeyOf(sc, node) : (node.regionId || node.id);
}

// A split cell holds exactly one city, so its owner is that city's owner. This also fills cells
// that a saved or server territory map (keyed by the original region ids) does not know.
function ensureSplitRegionOwners(sc) {
  if (!sc || !sc.territoryMap) return;
  getScenarioGeoFeatures(sc).forEach(feat => {
    if (!feat.splitFrom) return;
    const node = (sc.nodes || []).find(n => n.id === feat.splitNodeId);
    if (node) sc.territoryMap[feat.id] = node.owner;
  });
}

// Bounds of the drawn land only, so the minimap fills its frame even when the scenario's
// map bounds leave wide empty margins (e.g. Three Kingdoms uses 0..99 x 0..99).
function getFeatureExtentBounds(feats, base) {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const visit = ring => ring.forEach(([lon, lat]) => {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  });
  feats.forEach(feat => {
    const g = feat.geometry;
    if (!g) return;
    if (g.type === "Polygon") g.coordinates.forEach(visit);
    else if (g.type === "MultiPolygon") g.coordinates.forEach(p => p.forEach(visit));
  });
  if (!(maxLon > minLon) || !(maxLat > minLat)) return base;
  return { ...base, minLon, maxLon, minLat, maxLat };
}

function buildScenarioMapThumbSvg(sc) {
  const isGeo = sc.mapBackdrop && sc.mapBackdrop.type === "geojson" && window.MAP_GEOJSON && window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
  if (!isGeo) return "";
  ensureSplitRegionOwners(sc);
  // Same aspect as the fixed frame's inner box (.prev-map-thumb-wrap: 220x140 minus border and padding).
  const w = 206, h = 126;
  const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
  const feats = getScenarioGeoFeatures(sc).filter(feat => !excludeSet || !excludeSet.has(feat.splitFrom || feat.id));
  const project = makeProjector(getFeatureExtentBounds(feats, sc.mapBackdrop.bounds), w, h, 6);
  // A varying start not known yet (T135): land and cities only, no faction colours.
  const neutral = !isStartLayoutKnown(sc);
  const tMap = neutral ? {} : (sc.territoryMap || {});

  const polys = feats.map(feat => {
    const ownerId = tMap[feat.id];
    const f = ownerId ? getFaction(sc, ownerId) : null;
    const fill = f ? f.color : "#1c2432";
    const fillOp = f ? "0.42" : "0.9";
    const stroke = f ? f.color : "#334155";
    const isInternal = feat.borderLevel === "internal";
    return `<path d="${geomToPath(feat.geometry, project)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-opacity="${isInternal ? "0.25" : "0.7"}" stroke-width="${isInternal ? "0.4" : "0.8"}" />`;
  }).join("");

  const provBorders = window.MAP_PROVINCE_BORDERS && window.MAP_PROVINCE_BORDERS[sc.mapBackdrop.geoKey];
  const provSvg = Array.isArray(provBorders)
    ? provBorders.map(pb => `<path d="${ringToPath(pb.ring, project)}" fill="none" stroke="rgba(230,226,220,0.55)" stroke-width="0.9" />`).join("")
    : "";

  const dots = (sc.nodes || []).map(n => {
    if (typeof n.lon !== "number" || typeof n.lat !== "number") return "";
    const [x, y] = project(n.lon, n.lat);
    const f = neutral ? null : getFaction(sc, n.owner);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.8" fill="${f ? f.color : "#94a3b8"}" stroke="#080a0f" stroke-width="0.5" />`;
  }).join("");

  return `<svg class="preview-map-thumb${neutral ? " layout-unknown" : ""}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${polys}${provSvg}${dots}</svg>`;
}

// --- GEOJSON MAP RENDERER ---
function makeProjector(bounds, width = 860, height = 500, pad = 22) {
  const { minLon, maxLon, minLat, maxLat, cosLat } = bounds;
  const xScale = cosLat ? Math.cos(((minLat + maxLat) / 2) * Math.PI / 180) : 1;
  const lonSpan = (maxLon - minLon) * xScale;
  const latSpan = maxLat - minLat;
  const scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
  const offX = (width - lonSpan * scale) / 2;
  const offY = (height - latSpan * scale) / 2;
  return (lon, lat) => [offX + (lon - minLon) * xScale * scale, offY + (maxLat - lat) * scale];
}

function ringToPath(ring, project) {
  if (!ring || !ring.length) return "";
  let d = "";
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = project(ring[i][0], ring[i][1]);
    d += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  }
  return d + "Z";
}

function geomToPath(geom, project) {
  if (!geom) return "";
  if (geom.type === "Polygon") return geom.coordinates.map(r => ringToPath(r, project)).join(" ");
  if (geom.type === "MultiPolygon") return geom.coordinates.map(p => p.map(r => ringToPath(r, project)).join(" ")).join(" ");
  return "";
}

function buildAttackArrowsSvg(sc, targetNode, posMap, playerFacId) {
  if (!targetNode || isScenarioCompleted(sc)) return "";
  const targetPos = posMap[targetNode.id];
  if (!targetPos) return "";

  const allNodes = sc.nodes || [];
  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === targetNode.id) adjIds.add(b);
    else if (b === targetNode.id) adjIds.add(a);
  });

  const distSq = (a, b) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  };

  function findClosestOriginForFaction(facId) {
    const tMap = sc.territoryMap || {};
    const owned = allNodes.filter(n => n.owner === facId && n.id !== targetNode.id && posMap[n.id]);
    if (!owned.length) return null;
    // Prefer nodes whose GeoJSON region is also visually owned by facId so arrows NEVER appear to launch from unowned territory
    const visuallyOwned = owned.filter(n => {
      const rk = regionKeyOf(sc, n);
      return !rk || !tMap[rk] || tMap[rk] === facId;
    });
    const verifiedOwned = visuallyOwned.length > 0 ? visuallyOwned : owned;
    const adjacent = verifiedOwned.filter(n => adjIds.has(n.id));
    const pool = adjacent.length > 0 ? adjacent : verifiedOwned;
    pool.sort((a, b) => distSq(posMap[a.id], targetPos) - distSq(posMap[b.id], targetPos));
    return pool[0];
  }

  const attackers = [];
  const usedFacIds = new Set();
  const usedOriginIds = new Set();

  function addAttackerFaction(facId, isPrimary) {
    if (!facId || facId === targetNode.owner || usedFacIds.has(facId)) return;
    const origin = findClosestOriginForFaction(facId);
    if (!origin || usedOriginIds.has(origin.id)) return;
    const fac = getFaction(sc, facId);
    if (!fac) return;
    usedFacIds.add(facId);
    usedOriginIds.add(origin.id);
    attackers.push({ origin, fac, isPrimary });
  }

  // 1) Primary attacker: Player faction strictly from the player's own controlled territory
  if (targetNode.owner !== playerFacId) {
    addAttackerFaction(playerFacId, true);

    // 2) For 3-way choice missions ONLY, also draw the 3rd faction's converging assault arrow
    //    launching strictly from an adjacent city owned by that 3rd faction!
    const planOffers = getServerScenarioBundle(sc.id)?.turnPlan?.missionOffers;
    const offer = Array.isArray(planOffers) ? planOffers.find(o => o.nodeId === targetNode.id) : null;
    const bCtx = getNodeBattleContext(sc, targetNode);
    const isThreeWay = (offer && offer.missionType === "three_way_choice")
      || (!offer && bCtx.battleType === "three_way_junction");
    if (isThreeWay) {
      const targetOwnerFac = getFaction(sc, targetNode.owner);
      const targetOwnerRace = targetOwnerFac ? String(targetOwnerFac.race || "").toLowerCase() : "";
      const pRaceLower = String(getScenarioRace(sc) || "").toLowerCase();
      const thirdRace = (offer && offer.enemyRace2) ? String(offer.enemyRace2).toLowerCase() : "";

      const adjThirdFacIds = Array.from(new Set(
        Array.from(adjIds)
          .map(id => allNodes.find(n => n.id === id))
          .filter(n => {
            if (!n || !n.owner || n.owner === playerFacId || n.owner === targetNode.owner) return false;
            const nf = getFaction(sc, n.owner);
            if (!nf || !nf.race) return false;
            const rLower = String(nf.race).toLowerCase();
            if (rLower === pRaceLower || rLower === targetOwnerRace) return false;
            return !thirdRace || rLower === thirdRace;
          })
          .map(n => n.owner)
      ));

      if (adjThirdFacIds.length > 0) {
        // The generated .scx mission is a 3-player battle (player + target owner + ONE third faction),
        // so draw only the third faction whose launch city is closest to the target.
        // (N-way battles with 5-8 player maps are on the README roadmap.)
        const closestThird = adjThirdFacIds
          .map(fid => ({ fid, origin: findClosestOriginForFaction(fid) }))
          .filter(x => x.origin)
          .sort((a, b) => distSq(posMap[a.origin.id], targetPos) - distSq(posMap[b.origin.id], targetPos))[0];
        if (closestThird) addAttackerFaction(closestThird.fid, false);
      } else if (thirdRace) {
        const thirdFac = (sc.factions || []).find(f => String(f.race || "").toLowerCase() === thirdRace && f.id !== playerFacId && f.id !== targetNode.owner);
        if (thirdFac) addAttackerFaction(thirdFac.id, false);
      }
    }
  }

  if (!attackers.length) return "";

  const dur = "2.2s";
  const kt = "0;0.10;0.62;0.82;1";

  const arrowsMarkup = attackers.map((atk, idx) => {
    const oPos = posMap[atk.origin.id];
    const dx = targetPos.x - oPos.x;
    const dy = targetPos.y - oPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) return "";

    const sign = idx % 2 === 0 ? -1 : 1;
    const d = computeAssaultArcPath(oPos.x, oPos.y, targetPos.x, targetPos.y, sign, 1.0);
    const pathId = `assaultPath_${idx}`;
    const color = atk.fac.color || "#6dff5c";
    const delay = (idx * 0.32).toFixed(2) + "s";
    const isOriginSelectable = getSelectableNodeIds(sc).has(atk.origin.id);
    const originIcon = getKnownRaceIcon(atk.fac.race);
    // Attack origins are a small DIAMOND badge with no pulse, so they never look like the
    // round, pulsing "selectable next operation" cities.
    const oR = 11;
    const oIcon = oR * 1.15;
    const ox = oPos.x, oy = oPos.y;
    const diamond = `${ox.toFixed(1)},${(oy - oR).toFixed(1)} ${(ox + oR).toFixed(1)},${oy.toFixed(1)} ${ox.toFixed(1)},${(oy + oR).toFixed(1)} ${(ox - oR).toFixed(1)},${oy.toFixed(1)}`;
    const originTip = `${atk.origin.name} · ${atk.fac.name} — ${t("map_origin_tip")}`;

    return `
      <g class="assault-arrow-unit" data-from="${atk.origin.id}" data-to="${targetNode.id}" data-ox="${oPos.x.toFixed(2)}" data-oy="${oPos.y.toFixed(2)}" data-tx="${targetPos.x.toFixed(2)}" data-ty="${targetPos.y.toFixed(2)}" data-sign="${sign}">
        <!-- Attack origin: static diamond badge (no pulse) -->
        ${!isOriginSelectable ? `<g class="zoom-anchor assault-origin-badge" pointer-events="visiblePainted" data-cx="${ox.toFixed(1)}" data-cy="${oy.toFixed(1)}">
          <title>${originTip}</title>
          <polygon class="assault-origin-mark" points="${diamond}" fill="${originIcon ? "rgba(10, 7, 10, 0.92)" : color}" stroke="${color}" stroke-width="2" stroke-linejoin="round" />
          ${originIcon ? `<image class="assault-origin-icon" href="${originIcon}" x="${(ox - oIcon / 2).toFixed(1)}" y="${(oy - oIcon / 2).toFixed(1)}" width="${oIcon.toFixed(1)}" height="${oIcon.toFixed(1)}" pointer-events="none" />` : ""}
          <text class="assault-origin-label" x="${ox.toFixed(1)}" y="${(oy + oR + 13).toFixed(1)}" font-size="11" font-weight="700" text-anchor="middle" pointer-events="none">${atk.origin.name}</text>
        </g>` : ""}

        <!-- Wide soft glowing trail -->
        <path id="${pathId}" class="arrow-stroke-path" data-base-sw="6.0" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="${color}" stroke-width="6.0" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.34;0.42;0.34;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Crisp core tactical shaft -->
        <path class="arrow-stroke-path" data-base-sw="2.8" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.95;1;0.9;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Inner bright highlight streak -->
        <path class="arrow-stroke-path" data-base-sw="1.0" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="#ffffff" stroke-width="1.0" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.62;0.72;0.6;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Synchronized sweeping arrowhead chevron locked to the leading tip -->
        <g opacity="0">
          <g class="arrow-head-scale">
            <polygon points="4,0 -8,-5.5 -5,0 -8,5.5" fill="${color}" stroke="#ffffff" stroke-width="0.9" stroke-linejoin="round" />
          </g>
          <animateMotion dur="${dur}" begin="${delay}" repeatCount="indefinite" rotate="auto" calcMode="linear" keyPoints="0;0.16;1;1;1" keyTimes="${kt}">
            <mpath href="#${pathId}" />
          </animateMotion>
          <animate attributeName="opacity" values="0;1;1;0.92;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </g>

      </g>
    `;
  }).join("");

  return `<g class="assault-arrow-layer" pointer-events="none">${arrowsMarkup}</g>`;
}

// --- MAP ZOOM & PAN CONTROLLER (Wheel + Vertical Slider + Drag Pan + Adaptive Scale) ---
const MAP_BASE_W = 860;
const MAP_BASE_H = 500;
const MAP_MIN_ZOOM = 1.0;
let mapMaxZoom = 12.0;
const mapView = { zoom: 1.0, x: 0, y: 0 };
let mapJustDragged = false;

function computeDynamicMaxZoom(feats, project) {
  if (!Array.isArray(feats) || !feats.length || !project) return 10.0;
  const spans = [];
  for (const feat of feats) {
    const geom = feat && feat.geometry;
    if (!geom || !geom.coordinates) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const visitRing = ring => {
      if (!Array.isArray(ring)) return;
      for (const pt of ring) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const [x, y] = project(pt[0], pt[1]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };
    if (geom.type === "Polygon") {
      geom.coordinates.forEach(visitRing);
    } else if (geom.type === "MultiPolygon") {
      geom.coordinates.forEach(poly => poly.forEach(visitRing));
    }
    const w = maxX - minX;
    const h = maxY - minY;
    // Ignore tiny islet specks (< 10 SVG units) so smallest real country/region fills the screen cleanly
    if (Number.isFinite(w) && Number.isFinite(h) && Math.max(w, h) >= 12) {
      const zFit = Math.min(MAP_BASE_W / Math.max(w * 1.12, 12), MAP_BASE_H / Math.max(h * 1.12, 10));
      spans.push(zFit);
    }
  }
  if (!spans.length) return 10.0;
  spans.sort((a, b) => b - a); // descending zoom needed (smallest regions first)
  // Pick the 5th-percentile smallest meaningful region so tiny countries (e.g. Korea/Taiwan) fill the viewport
  const pickIdx = Math.min(spans.length - 1, Math.floor(spans.length * 0.05));
  return Math.max(6.0, Math.min(24.0, Math.round(spans[pickIdx] * 10) / 10));
}

function clampMapView() {
  mapView.zoom = Math.max(MAP_MIN_ZOOM, Math.min(mapMaxZoom, mapView.zoom));
  const vw = MAP_BASE_W / mapView.zoom;
  const vh = MAP_BASE_H / mapView.zoom;
  mapView.x = Math.max(0, Math.min(MAP_BASE_W - vw, mapView.x));
  mapView.y = Math.max(0, Math.min(MAP_BASE_H - vh, mapView.y));
}

function computeAssaultArcPath(ox, oy, tx, ty, sign, nodeScale) {
  const dx = tx - ox;
  const dy = ty - oy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return `M ${ox.toFixed(2)},${oy.toFixed(2)} L ${tx.toFixed(2)},${ty.toFixed(2)}`;
  const ux = dx / dist;
  const uy = dy / dist;
  // Scale start/end offsets in exact lockstep with zoom-compensated circle radii so arrows ALWAYS kiss the dots!
  const startPad = Math.min(11 * nodeScale, dist * 0.25);
  const endPad = Math.min(15.5 * nodeScale, dist * 0.32);
  const sx = ox + ux * startPad;
  const sy = oy + uy * startPad;
  const ex = tx - ux * endPad;
  const ey = ty - uy * endPad;
  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const bend = Math.min(34, Math.max(8 * nodeScale, dist * 0.18)) * sign;
  const cx = mx - uy * bend;
  const cy = my + ux * bend;
  return `M ${sx.toFixed(2)},${sy.toFixed(2)} Q ${cx.toFixed(2)},${cy.toFixed(2)} ${ex.toFixed(2)},${ey.toFixed(2)}`;
}

function applyMapZoomCompensation(svg) {
  if (!svg) return;
  const z = Math.max(1.0, mapView.zoom);
  // Generous readable scale when zoomed in (markers & origin cities remain crisp and easy to click)
  const nodeScale = Math.max(0.22, 1 / Math.pow(z, 0.62));
  const borderFactor = 1 / Math.pow(z, 0.28);
  const arrowFactor = Math.max(0.65, 1 / Math.pow(z, 0.18));

  svg.querySelectorAll(".zoom-anchor").forEach(el => {
    const cx = el.dataset.cx;
    const cy = el.dataset.cy;
    if (z <= 1.001) {
      el.removeAttribute("transform");
    } else {
      el.setAttribute("transform", `translate(${cx},${cy}) scale(${nodeScale.toFixed(4)}) translate(${-Number(cx)},${-Number(cy)})`);
    }
  });

  // Recompute assault arrow paths with zoom-matched start/end padding so endpoints ALWAYS meet the city dots exactly
  svg.querySelectorAll(".assault-arrow-unit").forEach(unit => {
    const ox = Number(unit.dataset.ox);
    const oy = Number(unit.dataset.oy);
    const tx = Number(unit.dataset.tx);
    const ty = Number(unit.dataset.ty);
    const sign = Number(unit.dataset.sign || -1);
    if (!Number.isFinite(ox) || !Number.isFinite(tx)) return;
    const nextD = computeAssaultArcPath(ox, oy, tx, ty, sign, nodeScale);
    unit.querySelectorAll(".arrow-stroke-path").forEach(p => p.setAttribute("d", nextD));
  });

  svg.querySelectorAll(".arrow-head-scale").forEach(el => {
    if (z <= 1.001) el.removeAttribute("transform");
    else el.setAttribute("transform", `scale(${nodeScale.toFixed(4)})`);
  });

  // T174: zoomed in, a "선택 가능" tag is kept at least 10px tall on screen (a narrow phone screen draws the
  // whole map small). It grows away from its city, from the edge that faces the city; the cities are
  // spread apart by the zoom, so the bigger tags still have room.
  const tags = svg.querySelectorAll(".city-choice-badge");
  if (tags.length) {
    const rect = typeof svg.getBoundingClientRect === "function" ? svg.getBoundingClientRect() : null;
    const pxPerUnit = rect && rect.width > 0 && rect.height > 0
      ? Math.min(rect.width / (MAP_BASE_W / z), rect.height / (MAP_BASE_H / z)) : 0;
    const onScreen = CITY_BADGE_FONT * nodeScale * pxPerUnit;
    const boost = z > 1.001 && onScreen > 0 && onScreen < 10 ? Math.min(2, 10 / onScreen) : 1;
    tags.forEach(el => {
      const ax = el.dataset.ax;
      const ay = el.dataset.ay;
      if (boost === 1 || ax == null || ay == null) el.removeAttribute("transform");
      else el.setAttribute("transform", `translate(${ax},${ay}) scale(${boost.toFixed(3)}) translate(${-Number(ax)},${-Number(ay)})`);
    });
  }

  svg.querySelectorAll(".geo-border-path").forEach(el => {
    const baseSw = Number(el.dataset.baseSw || 1.2);
    el.setAttribute("stroke-width", Math.max(0.35, baseSw * borderFactor).toFixed(2));
  });

  svg.querySelectorAll(".arrow-stroke-path").forEach(el => {
    const baseSw = Number(el.dataset.baseSw || 2.5);
    el.setAttribute("stroke-width", Math.max(0.85, baseSw * arrowFactor).toFixed(2));
  });
}

function applyMapViewBox() {
  clampMapView();
  const svg = document.getElementById("strategicMap");
  const vw = MAP_BASE_W / mapView.zoom;
  const vh = MAP_BASE_H / mapView.zoom;
  if (svg) {
    svg.setAttribute("viewBox", `${mapView.x.toFixed(2)} ${mapView.y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    svg.classList.toggle("zoomed", mapView.zoom > 1.001);
    applyMapZoomCompensation(svg);
  }
  const slider = document.getElementById("mapZoomSlider");
  if (slider) {
    slider.max = String(Math.round(mapMaxZoom * 100));
    slider.value = String(Math.round(mapView.zoom * 100));
  }
  const btnIn = document.getElementById("btnMapZoomIn");
  if (btnIn) btnIn.disabled = mapView.zoom >= mapMaxZoom - 0.001;
  const btnOut = document.getElementById("btnMapZoomOut");
  if (btnOut) btnOut.disabled = mapView.zoom <= MAP_MIN_ZOOM + 0.001;
}

function setMapZoom(nextZoom, pivotSvgX, pivotSvgY) {
  const oldW = MAP_BASE_W / mapView.zoom;
  const oldH = MAP_BASE_H / mapView.zoom;
  const clamped = Math.max(MAP_MIN_ZOOM, Math.min(mapMaxZoom, nextZoom));
  const newW = MAP_BASE_W / clamped;
  const newH = MAP_BASE_H / clamped;

  const px = typeof pivotSvgX === "number" ? pivotSvgX : (mapView.x + oldW / 2);
  const py = typeof pivotSvgY === "number" ? pivotSvgY : (mapView.y + oldH / 2);
  const rx = (px - mapView.x) / oldW;
  const ry = (py - mapView.y) / oldH;

  mapView.zoom = clamped;
  mapView.x = px - rx * newW;
  mapView.y = py - ry * newH;
  applyMapViewBox();
}

function resetMapZoom() {
  mapView.zoom = 1.0;
  mapView.x = 0;
  mapView.y = 0;
  applyMapViewBox();
}

(function initMapZoomAndPan() {
  const svg = document.getElementById("strategicMap");
  if (!svg) return;

  // Mouse wheel zoom centered on cursor
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = MAP_BASE_W / mapView.zoom;
    const vh = MAP_BASE_H / mapView.zoom;
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const pivotX = mapView.x + fx * vw;
    const pivotY = mapView.y + fy * vh;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setMapZoom(mapView.zoom * factor, pivotX, pivotY);
  }, { passive: false });

  // Drag-to-pan when zoomed in (NEVER call setPointerCapture on pointerdown — that steals click from SVG child nodes!)
  let dragging = false;
  let startClientX = 0, startClientY = 0;
  let startViewX = 0, startViewY = 0;

  svg.addEventListener("pointerdown", e => {
    if (e.button !== 0 || mapView.zoom <= 1.001) return;
    dragging = true;
    mapJustDragged = false;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startViewX = mapView.x;
    startViewY = mapView.y;
  });

  window.addEventListener("pointermove", e => {
    if (!dragging) return;
    const dxPx = e.clientX - startClientX;
    const dyPx = e.clientY - startClientY;
    if (!mapJustDragged && Math.hypot(dxPx, dyPx) <= 6) return;
    mapJustDragged = true;
    svg.classList.add("panning");
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = MAP_BASE_W / mapView.zoom;
    const vh = MAP_BASE_H / mapView.zoom;
    mapView.x = startViewX - (dxPx / rect.width) * vw;
    mapView.y = startViewY - (dyPx / rect.height) * vh;
    applyMapViewBox();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove("panning");
    if (mapJustDragged) {
      setTimeout(() => { mapJustDragged = false; }, 60);
    }
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  // Single delegated click handler for selectable cities (works reliably at ANY zoom level!)
  svg.addEventListener("click", e => {
    if (mapJustDragged) return;
    const nodeEl = e.target && typeof e.target.closest === "function"
      ? e.target.closest(".map-node.selectable")
      : null;
    if (!nodeEl) return;
    const nid = nodeEl.dataset.id;
    if (!nid) return;
    selectedNodeId = nid;
    const sc = getScenario();
    renderMap(sc);
    renderInspector(sc);
  });

  // Vertical zoom slider & buttons
  const slider = document.getElementById("mapZoomSlider");
  if (slider) {
    slider.addEventListener("input", e => {
      setMapZoom(Number(e.target.value) / 100);
    });
  }
  const btnIn = document.getElementById("btnMapZoomIn");
  if (btnIn) btnIn.addEventListener("click", () => setMapZoom(mapView.zoom * 1.35));
  const btnOut = document.getElementById("btnMapZoomOut");
  if (btnOut) btnOut.addEventListener("click", () => setMapZoom(mapView.zoom / 1.35));
})();

function renderMap(sc) {
  if (isTournamentScenario(sc)) return; // a tournament draws a bracket in the map's place (T153)
  const svg = document.getElementById("strategicMap");
  const isGeo = sc.mapBackdrop.type === "geojson" && window.MAP_GEOJSON && window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
  const project = isGeo ? makeProjector(sc.mapBackdrop.bounds) : null;

  let backdrop = "";
  if (isGeo) {
    const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
    ensureSplitRegionOwners(sc);
    const feats = getScenarioGeoFeatures(sc).filter(feat => !excludeSet || !excludeSet.has(feat.splitFrom || feat.id));
    mapMaxZoom = computeDynamicMaxZoom(feats, project);
    const tMap = sc.territoryMap || {};
    backdrop = feats.map(feat => {
      const ownerId = tMap[feat.id];
      const f = ownerId ? getFaction(sc, ownerId) : null;
      const fill = f ? f.color : "#171d27";
      const fillOp = f ? "0.30" : "0.9";
      const stroke = f ? f.color : "#2a313c";
      const isInternal = feat.borderLevel === "internal" || feat.properties?.borderLevel === "internal";
      const strokeW = isInternal ? "0.65" : "1.5";
      const strokeOp = isInternal ? "0.28" : (f ? "0.72" : "0.9");
      return `<path class="geo-border-path" data-base-sw="${strokeW}" vector-effect="non-scaling-stroke" d="${geomToPath(feat.geometry, project)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-opacity="${strokeOp}" stroke-width="${strokeW}"><title>${feat.name}${f ? " · " + f.name : ""}</title></path>`;
    }).join("");

    // Render major rivers (Yellow River / Yangtze River) when configured for this map
    const rivers = window.MAP_RIVERS && window.MAP_RIVERS[sc.mapBackdrop.geoKey];
    if (Array.isArray(rivers)) {
      backdrop += rivers.map(rv => {
        if (!rv.points || rv.points.length < 2) return "";
        const d = rv.points.map((pt, idx) => {
          const [rx, ry] = project(pt[0], pt[1]);
          return (idx === 0 ? "M" : "L") + rx.toFixed(1) + "," + ry.toFixed(1);
        }).join(" ");
        return `<path class="geo-border-path" data-base-sw="1.9" vector-effect="non-scaling-stroke" d="${d}" fill="none" stroke="rgba(56, 189, 248, 0.36)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" pointer-events="none" />`;
      }).join("");
    }

    // Render bold major province/country overlay borders & subtle region labels
    const provBorders = window.MAP_PROVINCE_BORDERS && window.MAP_PROVINCE_BORDERS[sc.mapBackdrop.geoKey];
    if (Array.isArray(provBorders)) {
      backdrop += provBorders.map(pb => {
        const d = ringToPath(pb.ring, project);
        const [lx, ly] = project(pb.cx, pb.cy);
        return `<path class="geo-border-path" data-base-sw="1.6" vector-effect="non-scaling-stroke" d="${d}" fill="none" stroke="rgba(230,226,220,0.62)" stroke-width="1.6" pointer-events="none" />` +
               `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="rgba(230,226,220,0.34)" font-size="11" font-weight="800" text-anchor="middle" pointer-events="none">${pb.name}</text>`;
      }).join("");
    }

    const provLabels = window.MAP_PROVINCE_LABELS && window.MAP_PROVINCE_LABELS[sc.mapBackdrop.geoKey];
    if (Array.isArray(provLabels)) {
      backdrop += provLabels.map(pl => {
        const [lx, ly] = project(pl.lon, pl.lat);
        return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="rgba(253, 230, 138, 0.34)" font-size="13" font-weight="800" letter-spacing="2" text-anchor="middle" pointer-events="none">${pl.name}</text>`;
      }).join("");
    }
  }

  const posMap = {};
  sc.nodes.forEach(n => {
    if (isGeo && typeof n.lon === "number" && typeof n.lat === "number") {
      const [x, y] = project(n.lon, n.lat);
      posMap[n.id] = { x, y };
    } else {
      posMap[n.id] = { x: n.x, y: n.y };
    }
  });

  // Dashed route lines removed for cleaner strategic map readability
  const routesSvg = "";

  const playerFaction = getFaction(sc, getPlayerFactionId(sc));
  const selectableIds = getSelectableNodeIds(sc);
  if (!selectableIds.has(selectedNodeId)) {
    const firstSel = Array.from(selectableIds)[0];
    if (firstSel) selectedNodeId = firstSel;
  }

  // Arrows are drawn UNDER the cities so a fading arrow never passes over a city label.
  // Their origin marks replace the plain dot of a locked origin city.
  const selectedTargetNode = sc.nodes.find(n => n.id === selectedNodeId && selectableIds.has(n.id)) || null;
  const attackArrowsSvg = buildAttackArrowsSvg(sc, selectedTargetNode, posMap, getPlayerFactionId(sc));
  const arrowOriginIds = new Set(Array.from(attackArrowsSvg.matchAll(/data-from="([^"]+)"/g), m => m[1]));

  const lockedNodesSvg = sc.nodes.filter(n => !selectableIds.has(n.id) && !arrowOriginIds.has(n.id)).map(n => {
    const p = posMap[n.id];
    const f = getFaction(sc, n.owner);
    return `
      <g class="map-node locked" data-id="${n.id}">
        <title>${n.name} · ${f.name}</title>
        <g class="zoom-anchor" data-cx="${p.x.toFixed(1)}" data-cy="${p.y.toFixed(1)}">
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="${f.color}" stroke="#090b10" stroke-width="1.2" />
        </g>
      </g>
    `;
  }).join("");

  // T174: while the player picks the next battlefield, a tag over each city that can be picked.
  const choiceBadges = isCityChoiceOpen(sc)
    ? layoutCityChoiceBadges(sc.nodes.filter(n => selectableIds.has(n.id)), posMap, selectedNodeId)
    : null;

  const selectableNodesSvg = sc.nodes.filter(n => selectableIds.has(n.id)).map(n => {
    const p = posMap[n.id];
    const selected = n.id === selectedNodeId;
    const r = selected ? 14.5 : 12.5;
    const iconSize = r * 1.38;
    // Mark = race that currently controls the city; the outer flash ring stays in the player's
    // color so the city still reads as "attackable".
    const ownerFac = getFaction(sc, n.owner);
    const iconHref = getKnownRaceIcon(ownerFac.race);
    const strokeColor = n.isDeepStrike ? "#38bdf8" : playerFaction.color;
    const coreColor = n.isDeepStrike ? "#38bdf8" : (ownerFac.color || playerFaction.color);
    return `
      <g class="map-node selectable" data-id="${n.id}">
        <g class="zoom-anchor" data-cx="${p.x.toFixed(1)}" data-cy="${p.y.toFixed(1)}">
          <circle class="node-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 8}" fill="transparent" />
          <circle class="flash-ring" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 5.5}" fill="none" stroke="${strokeColor}" stroke-width="${selected ? 2.4 : 1.6}" pointer-events="none" />
          ${selected ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 4.5}" fill="none" stroke="#ffffff" stroke-width="2" pointer-events="none" />` : ""}
          <circle class="node-core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="rgba(10, 7, 10, 0.92)" stroke="${coreColor}" stroke-width="2.2" />
          ${iconHref ? `<image class="node-race-icon" href="${iconHref}" x="${(p.x - iconSize / 2).toFixed(1)}" y="${(p.y - iconSize / 2).toFixed(1)}" width="${iconSize.toFixed(1)}" height="${iconSize.toFixed(1)}" pointer-events="none" />` : ""}
          <text x="${p.x.toFixed(1)}" y="${(p.y + r + 16).toFixed(1)}" fill="${selected ? '#ffffff' : '#f1ede8'}" font-size="${selected ? '13.5' : '12.5'}" font-weight="800" text-anchor="middle" style="paint-order:stroke;stroke:#090b10;stroke-width:3.4px;stroke-linejoin:round;">${n.name}</text>
          ${choiceBadges && choiceBadges[n.id] ? cityChoiceBadgeSvg(choiceBadges[n.id], selected) : ""}
        </g>
      </g>
    `;
  }).join("");

  const nodesSvg = lockedNodesSvg + selectableNodesSvg;

  svg.innerHTML = backdrop + routesSvg + attackArrowsSvg + nodesSvg;
  applyMapViewBox();
  if (typeof svg.setCurrentTime === "function") {
    try { svg.setCurrentTime(0); } catch {}
  }

  document.getElementById("mapLegend").innerHTML = sc.factions
    .filter(f => {
      const alive = (sc.nodes || []).some(n => n.owner === f.id);
      // Hide minor warlords when absent, and a faction that has not arrived yet (its event has not fired, T079).
      if (f.minor && !alive) return false;
      if (!alive && isFactionAwaitingArrival(sc, f.id)) return false;
      return true;
    })
    .map(f => {
      const alive = (sc.nodes || []).some(n => n.owner === f.id);
      return `<span class="legend-item${alive ? "" : " eliminated"}"><img class="legend-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" /><span class="legend-dot" style="background:${f.color}"></span>${f.name}</span>`;
    }).join("");

  const fp = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => selectableIds.has(n.id)) || sc.nodes[0];
  // No flashpoint is left once the campaign is won (T034).
  document.getElementById("nextLabel").innerHTML = fp && !isConquestComplete(sc) ? `${t("flashpoint_label")}: <strong>${fp.name}</strong>` : "";
}

// --- T174: "선택 가능" over the cities the player can pick ---
// Shown only while the next battlefield is being picked: after a mission's result, before "다음 미션
// 생성" (the same time the text under the map asks for it). Not while a mission is being played, at the
// very start (one city, already set), once the campaign is won, or for an online guest who only looks.
function isCityChoiceOpen(sc) {
  if (!sc || liveCampaignPhase !== "needs_next_mission") return false;
  if ((getScenarioCfg(sc).completed || 0) < 1) return false;
  if (isConquestComplete(sc)) return false;
  if (typeof isOnlineGuest === "function" && isOnlineGuest()) return false;
  return true;
}

const CITY_BADGE_FONT = 10.5;
const CITY_BADGE_H = 16;

// Rough text width in map units: wide letters (Hangul) about 1em, others about 0.62em.
function cityBadgeTextWidth(text) {
  let w = 0;
  for (const ch of String(text)) w += /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/.test(ch) ? CITY_BADGE_FONT : CITY_BADGE_FONT * 0.62;
  return w;
}

function cityNodeRadius(selected) {
  return selected ? 14.5 : 12.5;
}

// Places one tag per city so tags do not cover each other, the cities or their names: over the city
// when there is room, else under its name, to the right, to the left. Worked out at zoom 1; zooming in
// only spreads the cities apart while the marks shrink, so no new overlap appears.
// Returns { [nodeId]: { cx, cy, w, h, text } } in map units.
function layoutCityChoiceBadges(nodes, posMap, selectedId) {
  const boxes = [];
  const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
  const box = (cx, cy, w, h) => ({ x1: cx - w / 2 - 2, x2: cx + w / 2 + 2, y1: cy - h / 2 - 2, y2: cy + h / 2 + 2 });
  // The cities themselves (with their ring) and their names are in the way.
  for (const n of nodes) {
    const p = posMap[n.id];
    if (!p) continue;
    const r = cityNodeRadius(n.id === selectedId);
    boxes.push(box(p.x, p.y, (r + 5.5) * 2, (r + 5.5) * 2));
    const nameW = Math.max(24, String(n.name || "").length * 11);
    boxes.push(box(p.x, p.y + r + 11, nameW, 15));
  }
  const out = {};
  // The picked city first, so its tag keeps the usual place.
  const ordered = [...nodes].sort((a, b) => (b.id === selectedId) - (a.id === selectedId));
  for (const n of ordered) {
    const p = posMap[n.id];
    if (!p) continue;
    const selected = n.id === selectedId;
    const r = cityNodeRadius(selected);
    const text = t(selected ? "map_city_selected" : "map_city_selectable");
    const w = Math.ceil(cityBadgeTextWidth(text) + 14);
    const h = CITY_BADGE_H;
    const ring = r + 5.5;
    const spots = [
      [p.x, p.y - ring - 4 - h / 2],
      [p.x, p.y + r + 22 + h / 2],
      [p.x + ring + 4 + w / 2, p.y],
      [p.x - ring - 4 - w / 2, p.y]
    ];
    // The edge of each spot that faces the city: a bigger tag grows from there (applyMapZoomCompensation).
    const edges = [[0, h / 2], [0, -h / 2], [-w / 2, 0], [w / 2, 0]];
    let at = 0;
    for (let i = 0; i < spots.length; i++) {
      const b = box(spots[i][0], spots[i][1], w, h);
      if (!boxes.some(o => overlaps(o, b))) { at = i; break; }
    }
    const pick = spots[at];
    boxes.push(box(pick[0], pick[1], w, h));
    out[n.id] = { cx: pick[0], cy: pick[1], w, h, text, ax: pick[0] + edges[at][0], ay: pick[1] + edges[at][1] };
  }
  return out;
}

function cityChoiceBadgeSvg(b, selected) {
  const x = (b.cx - b.w / 2).toFixed(1);
  const y = (b.cy - b.h / 2).toFixed(1);
  return `<g class="city-choice-badge${selected ? " is-selected" : ""}" data-ax="${b.ax.toFixed(1)}" data-ay="${b.ay.toFixed(1)}">
            <rect x="${x}" y="${y}" width="${b.w}" height="${b.h}" rx="${(b.h / 2).toFixed(1)}" />
            <text x="${b.cx.toFixed(1)}" y="${(b.cy + CITY_BADGE_FONT * 0.36).toFixed(1)}" font-size="${CITY_BADGE_FONT}" text-anchor="middle">${b.text}</text>
          </g>`;
}

function getNodeBattleContext(sc, node) {
  const playerRace = getScenarioRace(sc);
  const playerFacId = getPlayerFactionId(sc);

  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === node.id) adjIds.add(b);
    else if (b === node.id) adjIds.add(a);
  });

  const ownerFac = node.owner ? getFaction(sc, node.owner) : null;
  const ownerRace = ownerFac ? ownerFac.race : "";

  // Other rival factions directly bordering this target city (excluding player & target owner)
  const contestingOtherRaces = [];
  adjIds.forEach(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    if (!an || !an.owner || an.owner === playerFacId || an.owner === node.owner) return;
    const af = getFaction(sc, an.owner);
    if (!af || !af.race) return;
    if (String(af.race).toLowerCase() === String(playerRace).toLowerCase()) return;
    if (ownerRace && String(af.race).toLowerCase() === String(ownerRace).toLowerCase()) return;
    if (!contestingOtherRaces.includes(af.race)) contestingOtherRaces.push(af.race);
  });

  const hasPlayerNeighbor = Array.from(adjIds).some(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    return an && an.owner === playerFacId;
  });

  const uniqueEnemyRaces = [];
  if (ownerFac && node.owner !== playerFacId && ownerRace) {
    uniqueEnemyRaces.push(ownerRace);
  }
  contestingOtherRaces.forEach(r => {
    if (!uniqueEnemyRaces.includes(r)) uniqueEnemyRaces.push(r);
  });

  // Check if this enemy node is completely surrounded by player territory (interior remnant cleanup)
  const hasSameOwnerNeighbor = Array.from(adjIds).some(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    return an && an.owner === node.owner;
  });

  let battleType = "border_clash";
  let labelKey = "bf_border_clash";
  if (node.owner === playerFacId && uniqueEnemyRaces.length === 0) {
    battleType = "interior_cleanup";
    labelKey = "bf_interior_cleanup";
  } else if (node.owner !== playerFacId && hasPlayerNeighbor && !hasSameOwnerNeighbor && contestingOtherRaces.length === 0) {
    battleType = "interior_cleanup";
    labelKey = "bf_interior_cleanup";
  } else if (node.owner !== playerFacId && hasPlayerNeighbor && contestingOtherRaces.length >= 1) {
    // True 3-way clash ONLY when target is owned by Enemy A AND directly bordered by BOTH Player AND Rival Enemy B (different race)
    battleType = "three_way_junction";
    labelKey = "bf_three_way";
  }
  return {
    battleType,
    label: t(labelKey),
    enemyRace1: uniqueEnemyRaces[0] || "",
    enemyRace2: uniqueEnemyRaces[1] || ""
  };
}
