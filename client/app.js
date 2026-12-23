// StarCraft Infinity — Complete User Flow Client
// Splash -> Main Menu -> Scenario Select (+ Save Detection Modal) -> Intro -> War Room (Left Sidebar: Map / Heroes)

const serverScenarioStateCache = new Map();

function getServerScenarioBundle(scId) {
  return serverScenarioStateCache.get(scId) || null;
}

// AI availability as reported by the server (/api/state). The client never holds an AI key:
// the server answers with its own AI (SERVER_AI_* env vars) or the local settings.json.
let serverAiInfo = { available: false, provider: "none", sendMapImage: false };

// Per-user API keys (BYOK) are not offered in the UI for now. The server still accepts
// X-AI-* headers, so a future BYOK option only needs to return them here.
function getByokRequestHeaders() {
  return {};
}

function getAuthRequestHeaders() {
  return window.AuthClient ? window.AuthClient.getAuthHeaders() : {};
}

function getApiJsonHeaders() {
  return { "Content-Type": "application/json", ...getAuthRequestHeaders(), ...getByokRequestHeaders() };
}

function shouldSendMapSnapshot() {
  if (location.protocol === "file:") return false;
  return !!(serverAiInfo.available && serverAiInfo.sendMapImage);
}

function captureMapSnapshotPng(sc) {
  try {
    if (!sc || !sc.mapBackdrop || sc.mapBackdrop.type !== "geojson") return null;
    ensureSplitRegionOwners(sc);
    const feats = getScenarioGeoFeatures(sc);
    if (!Array.isArray(feats) || feats.length === 0) return null;

    const w = 640, h = 370;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#080b12";
    ctx.fillRect(0, 0, w, h);

    const project = makeProjector(sc.mapBackdrop.bounds, w, h, 14);
    const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
    const tMap = sc.territoryMap || {};

    const drawRing = (ring) => {
      if (!ring || ring.length < 2) return;
      ctx.moveTo(...project(ring[0][0], ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        ctx.lineTo(...project(ring[i][0], ring[i][1]));
      }
      ctx.closePath();
    };

    for (const feat of feats) {
      if (excludeSet && excludeSet.has(feat.id)) continue;
      const ownerId = tMap[feat.id];
      const f = ownerId ? getFaction(sc, ownerId) : null;
      ctx.beginPath();
      const geom = feat.geometry;
      if (geom?.type === "Polygon") {
        geom.coordinates.forEach(drawRing);
      } else if (geom?.type === "MultiPolygon") {
        geom.coordinates.forEach(p => p.forEach(drawRing));
      }
      ctx.fillStyle = f ? f.color : "#171d27";
      ctx.globalAlpha = f ? 0.42 : 0.9;
      ctx.fill();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = f ? f.color : "#2a313c";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    ctx.globalAlpha = 1.0;
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    for (const n of (sc.nodes || [])) {
      if (typeof n.lon !== "number" || typeof n.lat !== "number") continue;
      const [x, y] = project(n.lon, n.lat);
      const f = getFaction(sc, n.owner);
      ctx.beginPath();
      ctx.arc(x, y, n.flashpoint ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = f ? f.color : "#cbd5e1";
      ctx.fill();
      ctx.strokeStyle = n.flashpoint ? "#ffffff" : "#090b10";
      ctx.lineWidth = n.flashpoint ? 2 : 1;
      ctx.stroke();
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(n.name, x, y + 13);
    }

    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    return dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : null;
  } catch {
    return null;
  }
}

// ---- One map per continent (P013/T049) ----
// A scenario with several continents (Valkarion: sectorPlanets[].continents) draws the continent the
// campaign is on: GET /api/scenarios/{id}/continents/{index} gives its nodes, routes, territoryMap and
// geojson, in the same shape as the scenario's own. Each continent is asked for once per page; if it
// cannot be had, the scenario's own map is drawn, as before. Other scenarios never ask.
const continentMapCache = new Map(); // "scId|index" -> data, or null when it could not be had
const continentMapPending = new Map(); // "scId|index" -> Promise

function scenarioHasContinentMaps(sc) {
  return !!(sc && Array.isArray(sc.sectorPlanets)
    && sc.sectorPlanets.some(p => p && Array.isArray(p.continents) && p.continents.length));
}

function isValidContinentMap(data) {
  return !!(data && typeof data === "object"
    && Array.isArray(data.nodes) && data.nodes.length > 0
    && Array.isArray(data.routes)
    && data.territoryMap && typeof data.territoryMap === "object"
    && data.geojson && data.geojson.type === "FeatureCollection" && Array.isArray(data.geojson.features)
    && data.geojson.features.length > 0);
}

// The scenario's own map, kept the first time a continent map replaces it.
function keepBaseScenarioMap(sc) {
  if (sc._baseMap) return sc._baseMap;
  sc._baseMap = {
    nodes: JSON.parse(JSON.stringify(sc.nodes || [])),
    routes: JSON.parse(JSON.stringify(sc.routes || [])),
    territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
    geoKey: sc.mapBackdrop ? sc.mapBackdrop.geoKey : ""
  };
  return sc._baseMap;
}

function useContinentMap(sc, index, data) {
  if (sc._continentIndex === index) return;
  const base = keepBaseScenarioMap(sc);
  const geoKey = `${base.geoKey}__continent${index}`;
  window.MAP_GEOJSON = window.MAP_GEOJSON || {};
  // MAP_GEOJSON entries are plain feature arrays ({ id, name, geometry }), so the file's features go in.
  window.MAP_GEOJSON[geoKey] = data.geojson.features;
  sc.nodes = JSON.parse(JSON.stringify(data.nodes));
  sc.routes = JSON.parse(JSON.stringify(data.routes));
  sc.territoryMap = JSON.parse(JSON.stringify(data.territoryMap));
  sc.mapBackdrop = { ...sc.mapBackdrop, geoKey };
  sc._continentIndex = index;
}

function useBaseScenarioMap(sc) {
  if (!sc || sc._continentIndex === undefined || !sc._baseMap) return;
  const base = sc._baseMap;
  sc.nodes = JSON.parse(JSON.stringify(base.nodes));
  sc.routes = JSON.parse(JSON.stringify(base.routes));
  sc.territoryMap = base.territoryMap ? JSON.parse(JSON.stringify(base.territoryMap)) : null;
  sc.mapBackdrop = { ...sc.mapBackdrop, geoKey: base.geoKey };
  delete sc._continentIndex;
}

async function fetchContinentMap(scId, index) {
  const key = `${scId}|${index}`;
  if (continentMapCache.has(key)) return continentMapCache.get(key);
  if (continentMapPending.has(key)) return continentMapPending.get(key);
  const p = (async () => {
    let data = null;
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scId)}/continents/${index}`, {
        headers: getAuthRequestHeaders()
      });
      if (res.ok) {
        const body = await res.json();
        if (isValidContinentMap(body)) data = body;
      }
    } catch {}
    continentMapCache.set(key, data);
    continentMapPending.delete(key);
    return data;
  })();
  continentMapPending.set(key, p);
  return p;
}

// Puts the continent the campaign is on in place, if its map is already here. Returns false when it
// still has to be fetched (the caller applies the state again once it arrives).
function syncContinentMap(sc, ws) {
  if (!scenarioHasContinentMaps(sc)) return true;
  const index = Number.isInteger(ws?.currentContinentIndex) ? ws.currentContinentIndex : null;
  if (index === null || location.protocol === "file:") {
    useBaseScenarioMap(sc);
    return true;
  }
  const key = `${sc.id}|${index}`;
  if (!continentMapCache.has(key)) return false;
  const data = continentMapCache.get(key);
  if (data) useContinentMap(sc, index, data);
  else useBaseScenarioMap(sc);
  return true;
}

function applyServerScenarioState(sc, payload) {
  if (!sc || !payload) return false;
  rememberDeployFolder(sc.id, payload.deployFolder);
  const ws = payload.worldState;
  if (ws && !syncContinentMap(sc, ws)) {
    // Draw what we have now; once the continent's map is here, apply this state again on top of it.
    const index = ws.currentContinentIndex;
    fetchContinentMap(sc.id, index).then(() => {
      const latest = getServerScenarioBundle(sc.id)?.worldState;
      if (latest && latest.currentContinentIndex !== index) return; // moved on meanwhile
      applyServerScenarioState(sc, payload);
      if (activeScenarioId === sc.id && activeScreen === "warroom") renderWarRoom(sc);
    });
  }
  const bundle = {
    worldState: ws || getServerScenarioBundle(sc.id)?.worldState || null,
    choices: payload.choices || getServerScenarioBundle(sc.id)?.choices || null,
    chronicle: payload.chronicle || getServerScenarioBundle(sc.id)?.chronicle || null,
    turnPlan: payload.turnPlan || ws?.currentTurnPlan || getServerScenarioBundle(sc.id)?.turnPlan || null,
    mapReport: payload.mapReport || getServerScenarioBundle(sc.id)?.mapReport || null
  };
  serverScenarioStateCache.set(sc.id, bundle);

  if (!ws) return false;

  if (ws.playerRace) {
    raceMap[sc.id] = ws.playerRace;
    saveRaceMap(raceMap);
  }
  campaignCfgMap[sc.id] = {
    limit: String(ws.missionLimit || "10"),
    completed: ws.completedMissions || 0,
    enableVoice: !!ws.enableVoice
  };
  saveCampaignCfgMap(campaignCfgMap);
  progressMap[sc.id] = ws.endingReached ? "completed" : true;
  saveProgressMap(progressMap);

  if (ws.activeHero) liveActiveHero = ws.activeHero;
  if (ws.campaignPhase) liveCampaignPhase = ws.campaignPhase;

  if (Array.isArray(ws.nodes) && ws.nodes.length > 0) {
    const byId = new Map(ws.nodes.map(n => [n.id, n]));
    (sc.nodes || []).forEach(n => {
      const sn = byId.get(n.id);
      if (sn) {
        n.owner = sn.owner;
        n.flashpoint = !!sn.flashpoint;
        if (sn.lossReason) n.lossReason = sn.lossReason;
        else delete n.lossReason;
        if (sn.isDeepStrike) {
          n.isDeepStrike = true;
          n.deepStrikeKind = sn.deepStrikeKind || "특수 침투 작전";
        } else {
          delete n.isDeepStrike;
          delete n.deepStrikeKind;
        }
        if (sn.file) n.file = sn.file;
      }
    });
  }

  sc._triggeredEvents = new Set(Array.isArray(ws.triggeredEvents) ? ws.triggeredEvents : []);
  sc._arrivalGrace = ws.arrivalGrace ? { ...ws.arrivalGrace } : {};

  if (window.TerritoryEngine?.StrategicGraph) {
    new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(ws.playerFactionId || getPlayerFactionId(sc));
  }
  if (ws.selectedNodeId) selectedNodeId = ws.selectedNodeId;
  if (ws.currentMission?.file) {
    // The bare name the player sees in StarCraft; "file" may be the server's own path.
    const curFile = ws.currentMission.fileName || ws.currentMission.file.split(/[\\/]/).pop();
    updateHowToPlayTooltip(getScenarioDeployFolder(sc), curFile);
  }
  saveScenarioMapState(sc);
  return true;
}

async function fetchServerScenarioState(scenarioId) {
  if (location.protocol === "file:") return false;
  try {
    const res = await fetch(`/api/scenario-state?scenarioId=${encodeURIComponent(scenarioId)}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.ok) rememberDeployFolder(scenarioId, data.deployFolder);
    if (!data.ok || !data.hasProgress || !data.worldState) return false;
    const sc = window.SCENARIOS.find(s => s.id === scenarioId);
    if (!sc) return false;
    return applyServerScenarioState(sc, data);
  } catch {
    return false;
  }
}

async function syncServerScenariosSummary(refresh = false) {
  if (location.protocol === "file:") return false;
  try {
    const qs = refresh ? "?full=true&refresh=true" : "?full=true";
    const res = await fetch(`/api/scenarios${qs}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.scenarios)) return false;

    // Hydrate window.SCENARIOS directly from canonical scenarios/*/scenario.json on the server!
    const canonicalList = [];
    for (const s of data.scenarios) {
      if (s.definition && s.definition.id) {
        canonicalList.push(s.definition);
      }
      rememberDeployFolder(s.id, s.deployFolder);
      if (s.completed) {
        progressMap[s.id] = "completed";
      } else if (s.hasProgress) {
        progressMap[s.id] = true;
      }
      if (s.playerRace) {
        raceMap[s.id] = s.playerRace;
      }
      if (s.hasProgress) {
        const cur = campaignCfgMap[s.id] || {};
        campaignCfgMap[s.id] = {
          limit: String(s.missionLimit || cur.limit || "10"),
          completed: s.completedMissions || 0,
          enableVoice: !!cur.enableVoice
        };
      }
    }

    if (canonicalList.length > 0) {
      window.SCENARIOS = canonicalList;
      // Rebuild initial snapshots from canonical server scenario.json definitions
      canonicalList.forEach(sc => {
        INITIAL_SCENARIO_SNAPSHOTS[sc.id] = {
          territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
          nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint }))
        };
      });
      if (!window.SCENARIOS.some(s => s.id === activeScenarioId)) {
        activeScenarioId = window.SCENARIOS[0].id;
      }
      restoreSavedScenarioMapStates();
    }

    saveProgressMap(progressMap);
    saveRaceMap(raceMap);
    saveCampaignCfgMap(campaignCfgMap);
    if (activeScreen === "select") renderScenarioSelect();
    return true;
  } catch {
    return false;
  }
}

// The server shortens a long event title to a fixed length (T053: TurnDirector cuts the major-event
// line at 34 characters), which can stop inside "[...]", e.g. "… 다음 원정지 [". When the summary starts
// with the same line, the whole sentence is shown from it; otherwise the title ends before the open
// bracket with "…". Titles without an open bracket are shown as they are.
function tidyWorldSituationTitle(title, summary) {
  const text = String(title || "").trim();
  const opens = s => (s.split("[").length - s.split("]").length) + (s.split("(").length - s.split(")").length);
  if (!text || opens(text) <= 0) return text;
  const sum = String(summary || "").trim();
  if (sum.startsWith(text)) {
    const rest = /^[^!?。\n]*[!?。]?/.exec(sum.slice(text.length));
    const full = (text + (rest ? rest[0] : "")).trim();
    if (opens(full) === 0 && full.length <= 90) return full;
  }
  const cut = Math.max(text.lastIndexOf("["), text.lastIndexOf("("));
  return text.slice(0, cut).replace(/[\s—–\-·:,]+$/u, "") + "…";
}

function renderTurnSituationBanner(sc) {
  const banner = document.getElementById("turnSituationBanner");
  if (!banner) return;
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const ws = bundle?.worldState;

  if (!plan || !plan.worldSituationSummary) {
    banner.hidden = true;
    return;
  }

  banner.hidden = false;
  banner.classList.remove("theme-zerg", "theme-terran", "theme-protoss", "theme-neutral");
  banner.classList.add(`theme-${plan.worldSituationTheme || "neutral"}`);

  const kickerEl = document.getElementById("tsbKicker");
  const yrStr = plan.historicalYear ? ` · 서기 ${plan.historicalYear}년` : "";
  if (kickerEl) kickerEl.textContent = `TURN ${plan.turnNumber || ws?.turnNumber || 1}${yrStr} · 세계 정세`;

  const titleEl = document.getElementById("tsbTitle");
  if (titleEl) titleEl.textContent = tidyWorldSituationTitle(plan.worldSituationTitle, plan.worldSituationSummary);

  const aiPill = document.getElementById("tsbAiPill");
  if (aiPill) aiPill.hidden = true;

  const sumEl = document.getElementById("tsbSummary");
  if (sumEl) sumEl.textContent = plan.worldSituationSummary || "";

  const effStrip = document.getElementById("activeEffectsStrip");
  if (effStrip) {
    effStrip.hidden = true;
    effStrip.innerHTML = "";
  }
}

function formatFallbackChronicleDate(sc, turn) {
  if (turn && turn.inGameDate) return turn.inGameDate;
  const tNum = Number(turn?.turn || 0);
  if (sc.id === "three_kingdoms") {
    const yr = turn?.historicalYear || (184 + tNum * 2);
    const m = 1 + ((tNum * 5 + 2) % 12);
    const d = 1 + ((tNum * 9 + 11) % 28);
    return `서기 ${yr}년 ${m}월 ${d}일`;
  }
  if (sc.id === "earth_invasion") {
    const dt = new Date(Date.UTC(2050, 2, 14 + tNum * 17));
    return `서기 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
  }
  if (sc.id === "valkarion_sector") {
    const dt = new Date(Date.UTC(2542, 6, 19 + tNum * 21));
    return `성력 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
  }
  const dt = new Date(Date.UTC(2514, 3, 8 + tNum * 14));
  return `성력 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
}

function renderChronicleAndDiplomacy(sc) {
  const histEl = document.getElementById("warChronicleList");
  const metaEl = document.getElementById("chronicleTurnMeta");
  if (!histEl) return;

  const bundle = getServerScenarioBundle(sc.id);
  const ws = bundle?.worldState;
  const eraSummaries = bundle?.chronicle?.eraSummaries || [];
  const recentTurns = bundle?.chronicle?.recentTurns || [];

  if (metaEl) {
    metaEl.textContent = ws ? `완료 미션 ${ws.completedMissions}회` : "로컬 오프라인 모드";
  }

  if (eraSummaries.length === 0 && recentTurns.length === 0) {
    histEl.innerHTML = `<div class="empty-note">전쟁 연대기가 아직 비어 있습니다. 미션을 완료하면 각 세력의 주요 활동과 플레이어의 작전 기록이 연대기 순으로 기록됩니다.</div>`;
    return;
  }

  const eraHtml = eraSummaries.map(era => `
    <div class="era-summary-card">
      <div class="log-meta"><span>📜 ${era.title}</span></div>
      <div class="log-body">${era.summary}</div>
    </div>
  `).join("");

  const recentHtml = recentTurns.slice().reverse().map(turn => {
    const dateLabel = formatFallbackChronicleDate(sc, turn);
    const hasMission = !!turn.missionTitle;
    const durationLabel = turn.missionDuration ? `수행 시간 ${turn.missionDuration}` : "";

    const missionBoxHtml = hasMission
      ? `
        <div class="chronicle-mission-box">
          <div class="chronicle-mission-head">
            <span class="chronicle-mission-title">⚔️ ${turn.missionTitle}</span>
            ${durationLabel ? `<span class="chronicle-mission-time">⏱ ${durationLabel}</span>` : ""}
          </div>
          <div class="log-body">${turn.playerActionSummary || ""}</div>
        </div>
      `
      : `<div class="log-body">${turn.playerActionSummary || ""}</div>`;

    const factionActs = Array.isArray(turn.factionActivities) && turn.factionActivities.length > 0
      ? turn.factionActivities.map(act => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${act.date || dateLabel}]</span>
            <span>${act.summary}</span>
          </div>
        `).join("")
      : (turn.aiWarEvents || []).map(a => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${dateLabel}]</span>
            <span>${a}</span>
          </div>
        `).join("");

    const worldEvHtml = (turn.worldEvents || [])
      .filter(w => !String(w).startsWith("캠페인 개시 ("))
      .map(w => `<div class="log-sub world-ev">⚡ ${w}</div>`)
      .join("");

    return `
      <div class="turn-log-item">
        <div class="log-meta">
          <span class="chronicle-date-pill">${dateLabel}</span>
        </div>
        ${missionBoxHtml}
        ${worldEvHtml}
        ${factionActs}
      </div>
    `;
  }).join("");

  histEl.innerHTML = recentHtml + eraHtml;
}

// Right panel once the campaign is won (T034): no city or mission preview is left, only the result.
function renderConquestCompleteHtml(sc) {
  const el = document.getElementById("mapInspector");
  if (!el) return;
  const endInfo = getScenarioEndingInfo(sc);
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  const victor = getFaction(sc, getPlayerFactionId(sc));
  const cfg = getScenarioCfg(sc);
  const wins = getScenarioWinCount(sc);
  const fought = Math.max(wins, Array.isArray(ws?.history) ? ws.history.length : 0);
  const owned = sc.nodes.filter(n => n.owner === victor.id).length;
  el.innerHTML = `
    <div class="insp-complete" id="conquestCompletePanel">
      <div class="insp-complete-kicker">${t("insp_complete_kicker")}</div>
      <div class="insp-title insp-complete-title">${endInfo.headline}</div>
      <div class="insp-sub-row">
        <img class="insp-race-icon" src="${getRaceIcon(victor.race)}" alt="${victor.race}" />
        <div class="insp-sub"><span class="insp-owner-label">${t("insp_complete_victor")} : </span><span style="color:${victor.color}">${victor.name}</span></div>
      </div>
      <div class="insp-section insp-complete-result">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_result_label")}</span></div>
        <div class="insp-row"><span>${t("insp_complete_missions")}</span><span>${t("insp_complete_missions_value", { n: fought, w: wins })}</span></div>
        <div class="insp-row"><span>${t("insp_complete_territory")}</span><span>${owned} / ${sc.nodes.length}</span></div>
        ${endInfo.desc ? `<div class="insp-overview-text insp-complete-desc">${endInfo.desc}</div>` : ""}
      </div>
      <div class="insp-section insp-complete-next">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_next_label")}</span></div>
        <div class="insp-overview-text">${t("insp_complete_next_text")}</div>
        <button class="sc-btn insp-complete-btn" id="btnConquestToSelect">${t("insp_complete_to_select")}</button>
      </div>
    </div>
  `;
  document.getElementById("btnConquestToSelect")?.addEventListener("click", () => {
    renderScenarioSelect();
    showScreen("select");
  });
}

function renderInspectorHtml(sc, node, preview, aiStatus) {
  // A late mission preview (e.g. an AI answer) must not bring a city back after the campaign is won.
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const f = getFaction(sc, node.owner);
  const isAnalyzing = aiStatus === "loading";
  const histBadgeHtml = preview.historicalEvent
    ? `<span class="insp-history-badge">📜 ${preview.historicalEvent.title}${preview.historicalYear ? ` (${preview.historicalYear}년)` : ""}</span>`
    : (preview.historicalYear ? `<span class="insp-history-badge">🗓️ 서기 ${preview.historicalYear}년</span>` : "");

  const mTypeInfo = preview.missionType ? getMissionTypeDisplay(preview.missionType) : null;
  const mTypeBadgeHtml = !isAnalyzing && mTypeInfo
    ? `<span class="insp-mtype-badge mtype-${preview.missionType}">${mTypeInfo.icon} ${mTypeInfo.label}</span>`
    : "";

  const allianceHtml = !isAnalyzing && preview.allianceInfo
    ? `<div class="insp-alliance-pill">⚔️ 연합 구도: ${preview.allianceInfo.label}</div>`
    : "";

  // Global Rule: NEVER display numeric diplomacy deltas, mechanical spoiler pills, or internal AI engine status tags!
  const previewBodyHtml = isAnalyzing
    ? `<div class="insp-analyzing-box"><span class="insp-scan-dot"></span><span class="insp-analyzing-text">전황 분석중...</span></div>`
    : `
      <div class="insp-overview-text">${preview.missionOverview}</div>
      ${allianceHtml}
    `;

  const badgesHtml = isAnalyzing
    ? (histBadgeHtml ? `<span class="insp-badges-row">${histBadgeHtml}</span>` : "")
    : `<span class="insp-badges-row">${mTypeBadgeHtml}${histBadgeHtml}<span class="insp-archetype-badge">${preview.archetypeLabel}</span></span>`;

  document.getElementById("mapInspector").innerHTML = `
    <div class="insp-title">${node.name}</div>
    <div class="insp-sub-row">
      <img class="insp-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" />
      <div class="insp-sub"><span class="insp-owner-label">${t("insp_owner_prefix")} : </span><span style="color:${f.color}">${f.name}</span></div>
    </div>
    <div class="insp-section insp-lore">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_region_label")}</span>
      </div>
      <div class="insp-lore-text">${preview.regionLore}</div>
    </div>
    <div class="insp-section insp-mission-preview tone-${isAnalyzing ? "muted" : preview.tone}">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_mission_preview_label")}</span>
        ${badgesHtml}
      </div>
      ${previewBodyHtml}
    </div>
  `;
}

async function fetchAiMissionPreviewIfEnabled(sc, node, basePreview) {
  if (location.protocol === "file:") return;
  if (!serverAiInfo.available) return;

  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  const reqSeq = ++aiPreviewReqSeq;
  renderInspectorHtml(sc, node, basePreview, "loading");

  try {
    const playerFac = getFaction(sc, getPlayerFactionId(sc));
    const ownerFac = getFaction(sc, node.owner);
    const res = await fetch("/api/preview-mission", {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({
        scenarioId: sc.id,
        scenarioName: sc.name,
        nodeId: node.id,
        nodeName: node.name,
        tileset: node.tileset || "",
        regionLore: basePreview.regionLore,
        ownerFactionName: ownerFac ? ownerFac.name : "",
        playerFactionName: playerFac ? playerFac.name : "",
        playerRace: getScenarioRace(sc),
        isOwnedByPlayer: basePreview.isOwnedByPlayer,
        archetypeId: basePreview.archetypeId,
        archetypeLabel: basePreview.archetypeLabel,
        playerNodeCount: basePreview.playerNodeCount,
        totalNodeCount: basePreview.totalNodeCount,
        enemy1FactionName: basePreview.enemy1Name,
        enemy2FactionName: basePreview.enemy2Name,
        lossReason: node.lossReason || "",
        historicalYear: basePreview.historicalYear,
        historicalEventTitle: basePreview.historicalEvent ? basePreview.historicalEvent.title : "",
        historicalEventSummary: basePreview.historicalEvent ? basePreview.historicalEvent.summary : "",
        allianceLabel: basePreview.allianceInfo ? basePreview.allianceInfo.label : "",
        eliminatedFactionsSummary: basePreview.eliminatedFactionsSummary || "",
        remainingEnemiesSummary: basePreview.remainingEnemiesSummary || ""
      })
    });
    if (reqSeq !== aiPreviewReqSeq) return; // User clicked another city in the meantime
    if (!res.ok) {
      renderInspectorHtml(sc, node, basePreview, "none");
      return;
    }
    const data = await res.json();
    if (reqSeq !== aiPreviewReqSeq) return;
    if (data.ok && data.usedAi && data.overview) {
      aiPreviewCache.set(cacheKey, {
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        overview: data.overview
      });
      renderInspectorHtml(sc, node, {
        ...basePreview,
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        missionOverview: data.overview
      }, "ready");
    } else {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  } catch {
    if (reqSeq === aiPreviewReqSeq) {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  }
}

function getEffectiveMissionPreview(sc, node) {
  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    return {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    };
  }
  return basePreview;
}

function renderInspector(sc) {
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  if (!node) return;

  // Instantaneous 0ms render from pre-generated Server Turn Director MissionOffers!
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const offer = Array.isArray(plan?.missionOffers)
    ? plan.missionOffers.find(o => o.nodeId === node.id)
    : null;
  if (offer) {
    const regionLore = node.brief || `${koJosa(node.name, "은/는")} ${node.tileset || "전략"} 지형에 자리한 주요 전략 거점입니다.`;
    const offerPreview = {
      archetypeId: offer.archetypeId || offer.missionType,
      archetypeLabel: offer.archetypeLabel || offer.missionTypeLabel,
      missionType: offer.missionType || "annihilation",
      tone: offer.tone || "emerald",
      regionLore,
      missionOverview: offer.overview || "",
      diplomacyPreview: offer.diplomacyPreview || "",
      effectPreview: offer.effectPreview || "",
      historicalYear: offer.historicalYear || plan.historicalYear || null,
      historicalEvent: offer.historicalEventTitle ? { title: offer.historicalEventTitle } : null,
      allianceInfo: offer.allianceLabel ? { label: offer.allianceLabel } : null
    };
    renderInspectorHtml(sc, node, offerPreview, plan.usedAi ? "ready" : "none");
    return;
  }

  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  const aiEnabled = location.protocol !== "file:" && serverAiInfo.available;
  if (aiEnabled) {
    fetchAiMissionPreviewIfEnabled(sc, node, basePreview);
  } else {
    renderInspectorHtml(sc, node, basePreview, "none");
  }
}

let isDebugMode = false;
let liveActiveHero = null;
let liveFallenHeroes = [];
let liveCampaignPhase = "ready_to_play"; // ready_to_play | needs_next_mission | ending

function getDefaultRaceHero(race) {
  if (race === "Terran") return { id: "terran_hero", name: "사령관 마르쿠스 반", title: "마린 영웅", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 200, armor: 2, damage: 18, kills: 0 };
  if (race === "Protoss") return { id: "protoss_hero", name: "집행관 세라엘", title: "드라군 영웅", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 260, armor: 3, damage: 28, kills: 0 };
  return { id: "zerg_hero", name: "파쇄자 보라크", title: "히드라리스크 영웅", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 220, armor: 2, damage: 22, kills: 0 };
}

function renderHeroes(sc) {
  const playerRace = getScenarioRace(sc);
  let active = liveActiveHero && String(liveActiveHero.race).toLowerCase() === playerRace.toLowerCase()
    ? liveActiveHero
    : getDefaultRaceHero(playerRace);

  // Hero death system removed: always display the single active hero for the player's race.
  const cards = [active];

  document.getElementById("heroCount").textContent = t("heroes_count", { n: cards.length });
  document.getElementById("heroList").innerHTML = cards.map(h => {
    const nextXp = h.nextXp || 60;
    const xp = h.xp || 0;
    const pct = nextXp > 0 ? Math.min(100, Math.round((xp / nextXp) * 100)) : 0;
    return `
      <div class="hero-card">
        <div class="hero-top">
          <div class="hero-avatar"><img class="hero-race-icon" src="${getRaceIcon(h.race)}" alt="${h.race}" /></div>
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-role">${h.title || h.race}</div>
          </div>
          <span class="tag">Lv.${h.level || 1}</span>
        </div>
        <div class="stats">
          <div class="stat"><div class="k">${t("stat_hp")}</div><div class="v">${h.hp}</div></div>
          <div class="stat"><div class="k">${t("stat_damage")}</div><div class="v">${h.damage || 0}</div></div>
          <div class="stat"><div class="k">${t("stat_armor")}</div><div class="v">${h.armor}</div></div>
          <div class="stat"><div class="k">${t("stat_kills")}</div><div class="v">${h.kills || 0}</div></div>
        </div>
        <div class="xp-meta"><span>XP</span><span>${xp} / ${nextXp}</span></div>
        <div class="bar"><div style="width:${pct}%"></div></div>
      </div>
    `;
  }).join("");
}

function updateActionButtonsUi() {
  const btnUpd = document.getElementById("btnUpdateBattlefield");
  const btnDbgWin = document.getElementById("btnDebugWin");
  const btnNext = document.getElementById("btnNextMission");
  const ctaHead = document.querySelector(".mission-cta-head");
  const dbgBadge = document.getElementById("debugModeBadge");
  if (dbgBadge) dbgBadge.hidden = !isDebugMode;
  if (!btnUpd || !btnNext) return;

  // Always keep both "전장 상황 업데이트" and "다음 미션 생성" visible; toggle disabled state.
  btnUpd.hidden = false;
  btnNext.hidden = false;
  if (btnDbgWin) btnDbgWin.hidden = !isDebugMode;

  const btnSwitchRace = document.getElementById("btnWrSwitchRace");
  const scCur = getScenario();
  if (btnSwitchRace) {
    btnSwitchRace.disabled = isScenarioCompleted(scCur) || liveCampaignPhase === "ending";
  }

  if (liveCampaignPhase === "ending" || isConquestComplete(scCur)) {
    // The campaign is won (T034): no next mission and nothing to update, so the buttons go away.
    btnUpd.disabled = true;
    btnNext.disabled = true;
    btnUpd.hidden = true;
    btnNext.hidden = true;
    if (btnDbgWin) { btnDbgWin.disabled = true; btnDbgWin.hidden = true; }
    if (ctaHead) ctaHead.style.display = "none";
  } else if (liveCampaignPhase === "needs_next_mission") {
    btnUpd.disabled = true;
    btnNext.disabled = false;
    if (btnDbgWin) btnDbgWin.disabled = true;
    if (ctaHead) ctaHead.style.display = "none";
  } else {
    btnUpd.disabled = false;
    btnNext.disabled = true;
    if (btnDbgWin) btnDbgWin.disabled = false;
    if (ctaHead) ctaHead.style.display = "";
  }
}

function renderWarRoom(sc) {
  renderTurnSituationBanner(sc);
  renderMap(sc);
  renderInspector(sc);
  renderHeroes(sc);
  renderChronicleAndDiplomacy(sc);
  renderMissionProgress(sc);
  updateActionButtonsUi();
  // Keep the ending text under the map (a language switch re-applies the default banner text).
  if (isConquestComplete(sc)) {
    const bannerEl = document.getElementById("missionBannerText");
    if (bannerEl) bannerEl.textContent = getScenarioEndingInfo(sc).fullBanner;
  }
  const sv = document.getElementById("chkScenarioVoice");
  if (sv) sv.checked = !!getScenarioCfg(sc).enableVoice;
}

// --- LIVE API ---
async function syncState() {
  if (location.protocol === "file:") return;
  try {
    const res = await fetch("/api/state", { headers: getAuthRequestHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok) {
      isDebugMode = !!data.debug;
      const dbgBadge = document.getElementById("debugModeBadge");
      if (dbgBadge) dbgBadge.hidden = !isDebugMode;
      updateActionButtonsUi();
      // T012: the local server says whether its Maps folder exists (null online).
      serverMapsDirExists = typeof data.mapsDirExists === "boolean" ? data.mapsDirExists : null;
      // The local server always answers true/false here, the online server always null.
      serverStateMode = typeof data.mapsDirExists === "boolean" ? "local" : "online";
      syncMapsSettingsExtras();
      if (data.defaultSettings) {
        DEFAULT_SETTINGS.installDir = data.defaultSettings.installDir || DEFAULT_SETTINGS.installDir;
        DEFAULT_SETTINGS.mapsDir = data.defaultSettings.mapsDir || DEFAULT_SETTINGS.mapsDir;
        DEFAULT_SETTINGS.replaysDir = data.defaultSettings.replaysDir || DEFAULT_SETTINGS.replaysDir;
      }
      if (data.ai) {
        serverAiInfo = {
          available: !!data.ai.available,
          provider: data.ai.provider || "none",
          sendMapImage: !!data.ai.sendMapImage
        };
      }
      if (data.settings) {
        const merged = {
          installDir: data.settings.installDir || DEFAULT_SETTINGS.installDir,
          mapsDir: data.settings.mapsDir || DEFAULT_SETTINGS.mapsDir,
          replaysDir: data.settings.replaysDir || DEFAULT_SETTINGS.replaysDir
        };
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch {}
      }
      if (data.state) {
        if (data.state.activeHero) liveActiveHero = data.state.activeHero;
        if (Array.isArray(data.state.fallenHeroes)) liveFallenHeroes = data.state.fallenHeroes;
        if (data.state.campaignPhase) liveCampaignPhase = data.state.campaignPhase;
        const taros = window.SCENARIOS.find(s => s.id === "taros_iv");
        if (taros && data.state.currentMission?.file) {
          const curFile = data.state.currentMission.file.replace(/^output[\\/]/, "");
          const fp = taros.nodes.find(n => n.flashpoint);
          if (fp) fp.file = curFile;
          // Only while Taros IV is the open scenario: another scenario's help names its own folder.
          if (activeScenarioId === taros.id) {
            updateHowToPlayTooltip(getScenarioDeployFolder(taros), data.state.currentMission.fileName || curFile.split(/[\\/]/).pop());
          }
        }
        if (data.state.campaignProgress?.endingReached && data.state.scenarioId) {
          progressMap[data.state.scenarioId] = "completed";
          saveProgressMap(progressMap);
        }
      }
    }
  } catch {}
  syncServerScenariosSummary();
}

async function onDebugWin() {
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnDebugWin");
  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/debug-simulate-win", { method: "POST", headers: getAuthRequestHeaders() });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      toast(data.error || t("toast_server_fail"));
      return;
    }
    toast(data.message || "승리 결과가 기록되었습니다. '전장 상황 업데이트'를 눌러주세요.");
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    if (btn) btn.disabled = liveCampaignPhase !== "ready_to_play";
  }
}

// Mission files are per account, so the download must carry the auth headers:
// a plain <a href> link would arrive without them and the server could not find the file.
async function downloadMissionFile(url, fileName) {
  const res = await fetch(url, { headers: getAuthRequestHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

async function onDownloadCurrentMission() {
  const sc = getScenario();
  const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
  if (!curMission || !curMission.downloadUrl) {
    toast("다운로드할 미션(.scx) 파일이 없습니다.");
    return;
  }
  const fileName = curMission.fileName || `${curMission.id || "mission"}.scx`;
  try {
    await downloadMissionFile(curMission.downloadUrl, fileName);
    toast(`${fileName} 다운로드를 시작합니다.`);
  } catch (e) {
    toast(`미션 파일 다운로드 실패 (${e.message})`);
  }
}

function syncFolderBridgeUi(status) {
  const bar = document.getElementById("folderBridgeBar");
  const stEl = document.getElementById("folderBridgeStatus");
  const btnConn = document.getElementById("btnConnectMapsFolder");
  const btnDisc = document.getElementById("btnDisconnectMapsFolder");
  if (!bar || !stEl || !btnConn || !btnDisc) return;

  const s = status || (window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : { supported: false });
  bar.classList.remove("connected", "reauth", "not-maps");
  // Warn (without blocking) when the connected folder is not named "Maps".
  const notMapsEl = document.getElementById("folderBridgeNotMaps");
  const notMaps = !!(s.supported && s.folderName && !isMapsFolderName(s.folderName));
  if (notMapsEl) {
    notMapsEl.hidden = !notMaps;
    if (notMaps) notMapsEl.textContent = t("maps_gate_not_maps_warn", { name: s.folderName });
  }
  if (notMaps) bar.classList.add("not-maps");

  if (!s.supported) {
    stEl.textContent = currentLang === "en"
      ? "Manual mode — use Download .scx & Upload/Drop .rep"
      : "수동 연동 모드 — 아래 '.scx 다운로드' 및 '.rep 업로드(또는 드래그)'를 사용해 주세요.";
    btnConn.hidden = true;
    btnDisc.hidden = true;
  } else if (s.connected) {
    bar.classList.add("connected");
    stEl.textContent = currentLang === "en"
      ? `Connected [${s.folderName}] · Auto-save .scx & auto-read LastReplay.rep`
      : `[${s.folderName}] 자동 연동 중 (.scx 자동 저장 · LastReplay.rep 자동 읽기)`;
    btnConn.hidden = true;
    btnDisc.hidden = false;
    btnDisc.textContent = currentLang === "en" ? "Disconnect" : "연결 해제";
  } else if (s.needsReauth) {
    bar.classList.add("reauth");
    stEl.textContent = currentLang === "en"
      ? `[${s.folderName}] Click to re-authorize folder access`
      : `[${s.folderName}] 브라우저 재시작으로 폴더 권한 재승인이 필요합니다`;
    btnConn.hidden = false;
    btnConn.textContent = currentLang === "en" ? "Re-authorize" : "권한 재승인";
    btnDisc.hidden = false;
    btnDisc.textContent = currentLang === "en" ? "Disconnect" : "연결 해제";
  } else {
    stEl.textContent = currentLang === "en"
      ? "Maps folder not connected (connect once for auto .scx save & .rep read)"
      : "StarCraft Maps 폴더 미연결 (1회 연결 시 .scx 자동 저장 · 리플레이 자동 읽기)";
    btnConn.hidden = false;
    btnConn.textContent = currentLang === "en" ? "Connect Maps Folder" : "Maps 폴더 연결";
    btnDisc.hidden = true;
  }
  // The settings line about the server's Maps path depends on whether a folder is connected (T019).
  syncMapsSettingsExtras();
}

// --- MAPS FOLDER GATE (T013) ---
// AI mission generation needs somewhere for the .scx to go. Local build: the server writes into its
// configured Maps folder (T012 reports whether that folder exists). Online: the browser writes into the
// Maps folder the player connected here, or the player chose to move files by hand on this browser.
const MANUAL_MAPS_KEY = "sc_infinity_manual_maps_v1";
let serverMapsDirExists = null; // true/false from the local server; null online or unknown

function isManualMapsMode() {
  try { return localStorage.getItem(MANUAL_MAPS_KEY) === "1"; } catch { return false; }
}

function setManualMapsMode(on) {
  try {
    if (on) localStorage.setItem(MANUAL_MAPS_KEY, "1");
    else localStorage.removeItem(MANUAL_MAPS_KEY);
  } catch {}
  syncMapsSettingsExtras();
}

// Online or local build, from what is known right now: "online", "local" or "unknown".
// 1) /api/auth/config (AuthClient, modeSource "config"), or its address-based guess when config failed
//    off localhost (modeSource "hostname"); 2) /api/state: the local server always sends mapsDirExists
//    as true/false and the online server always sends null (serverStateMode).
let serverStateMode = ""; // "online" | "local" | "" (no /api/state answer yet)

function getServerModeNow() {
  const st = window.AuthClient ? window.AuthClient.getState() : null;
  if (st && st.modeSource) return st.onlineMode ? "online" : "local";
  if (serverStateMode) return serverStateMode;
  return "unknown";
}

// Anything not known to be the local build is treated as online, so the player is asked about the
// Maps folder and gets the .scx as a download instead of silently getting nothing.
function isOnlineServerMode() {
  return getServerModeNow() !== "local";
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(null), ms))]);
}

// Before generating a mission: if the mode is not known yet (config answer still on its way, or it
// failed), wait for AuthClient, then ask /api/state once. Both share one time limit, so the whole
// wait is at most SERVER_MODE_WAIT_MS. Still unknown -> "unknown" (handled as online).
const SERVER_MODE_WAIT_MS = 5000;

async function resolveServerMode() {
  let mode = getServerModeNow();
  if (mode !== "unknown") return mode;
  toast(t("toast_checking_server_mode"));
  const deadline = Date.now() + SERVER_MODE_WAIT_MS;
  if (window.AuthClient && window.AuthClient.whenReady) {
    await withTimeout(window.AuthClient.whenReady(), Math.max(0, deadline - Date.now()));
    mode = getServerModeNow();
    if (mode !== "unknown") return mode;
  }
  const left = deadline - Date.now();
  if (left <= 0) return getServerModeNow();
  try {
    const res = await withTimeout(fetch("/api/state", { headers: getAuthRequestHeaders() }), left);
    if (res && res.ok) {
      const data = await res.json();
      if (data && data.ok) {
        serverStateMode = typeof data.mapsDirExists === "boolean" ? "local" : "online";
        serverMapsDirExists = typeof data.mapsDirExists === "boolean" ? data.mapsDirExists : null;
      }
    }
  } catch {}
  return getServerModeNow();
}

function isMapsFolderName(name) {
  return String(name || "").trim().toLowerCase() === "maps";
}

let mapsGateResolve = null;

function setI18nText(el, key, vars) {
  if (!el) return;
  if (vars) delete el.dataset.i18n; // texts with values are not re-applied by a language switch
  else el.dataset.i18n = key;
  el.textContent = t(key, vars);
}

// Shows the Maps folder dialog. mode: "connect" | "reauth" | "unsupported" | "local_missing" | "not_maps".
// Resolves with "connect", "manual", "settings", "continue" or "cancel".
function askMapsFolderChoice(mode, folderName = "") {
  const modal = document.getElementById("modalMapsGate");
  if (!modal) return Promise.resolve("cancel");
  const textKey = {
    connect: "maps_gate_text_connect",
    reauth: "maps_gate_text_reauth",
    unsupported: "maps_gate_text_unsupported",
    local_missing: "maps_gate_text_local_missing",
    not_maps: "maps_gate_not_maps_warn"
  }[mode] || "maps_gate_text_connect";
  setI18nText(document.getElementById("mapsGateText"), textKey, mode === "not_maps" ? { name: folderName } : null);
  setI18nText(document.getElementById("mapsGateTitle"), mode === "local_missing" ? "maps_gate_title_local" : "maps_gate_title");
  const btnConnect = document.getElementById("btnMapsGateConnect");
  btnConnect.hidden = !(mode === "connect" || mode === "reauth" || mode === "not_maps");
  setI18nText(btnConnect, mode === "reauth" ? "maps_gate_btn_reauth" : (mode === "not_maps" ? "maps_gate_btn_repick" : "maps_gate_btn_connect"));
  document.getElementById("btnMapsGateManual").hidden = !(mode === "connect" || mode === "reauth" || mode === "unsupported");
  document.getElementById("btnMapsGateSettings").hidden = mode !== "local_missing";
  document.getElementById("btnMapsGateContinue").hidden = mode !== "not_maps";
  if (mapsGateResolve) mapsGateResolve("cancel");
  modal.hidden = false;
  return new Promise(resolve => { mapsGateResolve = resolve; });
}

function closeMapsGate(choice) {
  const modal = document.getElementById("modalMapsGate");
  if (modal) modal.hidden = true;
  const resolve = mapsGateResolve;
  mapsGateResolve = null;
  if (resolve) resolve(choice);
}

let missionFolderCheckBusy = false;

// Call right before an AI mission-generation request. Returns true to go ahead, false to stop
// (nothing has been sent to the server and no local state has changed yet).
// Only one check runs at a time: the check can wait for the server mode (up to ~5 s) or for the
// player in the Maps dialog, and clicks during that time must not each start their own mission.
// triggerBtn (the button that started it) is disabled while the check runs and restored after;
// on true the caller disables it again in the same tick, before its request.
async function ensureMissionFolderReady(triggerBtn) {
  if (missionFolderCheckBusy) return false;
  missionFolderCheckBusy = true;
  const wasDisabled = triggerBtn ? triggerBtn.disabled : false;
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    return await checkMissionFolderReady();
  } finally {
    missionFolderCheckBusy = false;
    if (triggerBtn) triggerBtn.disabled = wasDisabled;
  }
}

async function checkMissionFolderReady() {
  if (location.protocol === "file:") return true;
  const bridge = window.LocalFolderBridge;
  const st = bridge ? bridge.getStatus() : { supported: false, connected: false, needsReauth: false };
  if (st.connected) return true;

  if ((await resolveServerMode()) === "local") {
    // Local build: the server deploys straight into its Maps folder, unless that folder is missing.
    if (serverMapsDirExists !== false) return true;
    const choice = await askMapsFolderChoice("local_missing");
    if (choice === "settings") openSettingsModal();
    return false;
  }

  if (isManualMapsMode()) return true;
  const mode = !st.supported ? "unsupported" : (st.needsReauth ? "reauth" : "connect");
  const choice = await askMapsFolderChoice(mode);
  if (choice === "manual") {
    setManualMapsMode(true);
    toast(t("maps_gate_manual_set"));
    return true;
  }
  if (choice !== "connect" || !bridge) return false;
  let res = st.needsReauth ? await bridge.reauthorize() : await bridge.connect();
  // A folder not named "Maps" is only a warning: the player may continue or pick again.
  while (res && res.ok && !isMapsFolderName(res.folderName)) {
    const again = await askMapsFolderChoice("not_maps", res.folderName);
    if (again === "continue") break;
    if (again !== "connect") return false;
    res = await bridge.connect();
  }
  if (res && res.ok) {
    toast(t("maps_gate_connected", { name: res.folderName }));
    return true;
  }
  if (res && !res.cancelled && res.error) toast(res.error);
  return false;
}

// Settings extras around the Maps folder: local folder check result and the manual-mode switch.
function syncMapsSettingsExtras() {
  const localEl = document.getElementById("mapsDirLocalStatus");
  if (localEl) {
    const show = !isOnlineServerMode() && serverMapsDirExists !== null;
    localEl.hidden = !show;
    if (show) {
      // A connected browser folder takes over saving, so a missing server path is not a blocker then.
      const bridge = window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : null;
      const bridgeOn = !!(bridge && bridge.connected && serverMapsDirExists === false);
      localEl.classList.toggle("ok", serverMapsDirExists === true);
      localEl.classList.toggle("missing", serverMapsDirExists === false && !bridgeOn);
      localEl.classList.toggle("info", bridgeOn);
      localEl.dataset.i18n = serverMapsDirExists ? "maps_local_found" : (bridgeOn ? "maps_local_missing_bridge" : "maps_local_missing");
      localEl.textContent = t(localEl.dataset.i18n, { name: bridgeOn ? bridge.folderName : "" });
    }
  }
  const manualRow = document.getElementById("mapsManualRow");
  if (manualRow) manualRow.hidden = !(isOnlineServerMode() && isManualMapsMode());
}

// --- FILES THIS BROWSER WROTE INTO THE CONNECTED MAPS FOLDER (T019) ---
// A deploy folder may hold files the player put there (and, before T031, the shared TarosIV_Campaign
// folder held every scenario's files), so a reset deletes only the exact files this browser wrote for
// that scenario, in whichever folder they were written to.
// Stored per scenario: [{ root, rootKey, folder, file }]. root is the connected folder's name (for
// messages only); rootKey points at that folder's handle kept by LocalFolderBridge, so a reset can check
// with isSameEntry that the folder connected now is the same folder, not just one with the same name.
const BRIDGE_WRITTEN_KEY = "sc_infinity_bridge_written_v1";

function loadBridgeWrittenMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(BRIDGE_WRITTEN_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

function saveBridgeWrittenMap(map) {
  try { localStorage.setItem(BRIDGE_WRITTEN_KEY, JSON.stringify(map)); } catch {}
}

function sameBridgeFile(a, b) {
  const sameRoot = a.rootKey || b.rootKey ? a.rootKey === b.rootKey : a.root === b.root;
  return sameRoot && a.folder === b.folder && a.file.toLowerCase() === b.file.toLowerCase();
}

function recordBridgeWrittenFile(scenarioId, entry) {
  if (!scenarioId || !entry || !entry.folder || !entry.file) return;
  const map = loadBridgeWrittenMap();
  // The latest write owns the file: if another scenario wrote the same name, it no longer owns it.
  for (const id of Object.keys(map)) {
    map[id] = (map[id] || []).filter(e => !sameBridgeFile(e, entry));
    if (!map[id].length) delete map[id];
  }
  (map[scenarioId] = map[scenarioId] || []).push(entry);
  saveBridgeWrittenMap(map);
}

// On reset: delete this scenario's recorded files from the connected folder.
// Returns { status, removed, left } with status "none" (nothing recorded), "done", "partial",
// "other_folder", "needs_reauth" or "not_connected". Entries not deleted stay recorded, so a later
// reset can retry.
async function deleteScenarioBridgeFiles(scenarioId) {
  const res = await deleteScenarioBridgeRecordedFiles(scenarioId);
  // Then the scenario's own folder in the connected folder, when nothing is left in it (T041/T042).
  // Quiet when it cannot: the files above are what the player is told about.
  let folder = { removed: false, files: 0 };
  try { folder = await removeScenarioBridgeFolder(scenarioId); } catch {}
  const removed = res.removed + (folder.files || 0);
  // An empty folder removed with no recorded files is not worth a message: the status stays as it was.
  return { status: res.status, removed, left: res.left, folderRemoved: folder.removed ? folder.name : "" };
}

// Removes <connected>/<scenario folder> once it is empty after the recorded files went (T041, T042),
// unless another scenario uses a folder of that name or this browser still has another scenario's
// files recorded there. Returns { removed, files, name }.
async function removeScenarioBridgeFolder(scenarioId) {
  const none = { removed: false, files: 0, name: "" };
  const bridge = window.LocalFolderBridge;
  if (!scenarioId || !bridge || !bridge.removeScenarioFolder || !bridge.matchRootKeys || !bridge.getStatus().connected) return none;
  const name = getScenarioDeployFolder(scenarioId);
  if (!name) return none;
  const lower = name.toLowerCase();
  const others = (window.SCENARIOS || []).filter(s => s && s.id && s.id !== scenarioId);
  if (others.some(s => String(getScenarioDeployFolder(s) || "").toLowerCase() === lower)) return none;
  const map = loadBridgeWrittenMap();
  const keys = new Set();
  for (const id of Object.keys(map)) {
    if (id === scenarioId) continue;
    for (const e of map[id] || []) {
      if (e && String(e.folder || "").toLowerCase() === lower) keys.add(e.rootKey || "");
    }
  }
  if (keys.size) {
    // A record with no key could be in this folder; one whose key is this folder certainly is.
    if (keys.has("")) return none;
    const match = await bridge.matchRootKeys([...keys]);
    if ([...keys].some(k => match[k] !== false)) return none;
  }
  // Only an empty folder (T042): EP files this browser did not record may be another account's missions
  // copied there by a local server using the same Maps folder, so they and their folder stay.
  const res = await bridge.removeScenarioFolder(name, { emptyOnly: true });
  return { removed: !!(res && res.removed), files: (res && res.files) || 0, name };
}

async function deleteScenarioBridgeRecordedFiles(scenarioId) {
  const entries = loadBridgeWrittenMap()[scenarioId] || [];
  if (!entries.length) return { status: "none", removed: 0, left: 0 };
  const bridge = window.LocalFolderBridge;
  const st = bridge ? bridge.getStatus() : { connected: false, needsReauth: false };
  if (!bridge || !bridge.deleteMissionFiles || !bridge.matchRootKeys || (!st.connected && !st.needsReauth)) {
    return { status: "not_connected", removed: 0, left: entries.length };
  }
  if (!st.connected) return { status: "needs_reauth", removed: 0, left: entries.length };
  // Only files written into the very folder connected now. A folder that merely has the same name,
  // or a record whose folder cannot be confirmed, is left alone.
  const match = await bridge.matchRootKeys([...new Set(entries.map(e => e.rootKey || ""))]);
  const here = entries.filter(e => e.rootKey && match[e.rootKey] === true);
  const elsewhere = entries.filter(e => !(e.rootKey && match[e.rootKey] === true));
  if (!here.length) return { status: "other_folder", removed: 0, left: entries.length };
  const res = await bridge.deleteMissionFiles(here);
  if (!res || res.needsReauth || res.notConnected) {
    return { status: res && res.needsReauth ? "needs_reauth" : "not_connected", removed: 0, left: entries.length };
  }
  const failed = res.failed || [];
  const left = elsewhere.concat(failed);
  const fresh = loadBridgeWrittenMap();
  if (left.length) fresh[scenarioId] = left;
  else delete fresh[scenarioId];
  saveBridgeWrittenMap(fresh);
  const status = !left.length ? "done" : (failed.length ? "partial" : "other_folder");
  return { status, removed: (res.removed || []).length, left: left.length };
}

async function tryAutoDeployMissionToLocalFolder(data, scenarioId = activeScenarioId) {
  if (!data || !data.downloadUrl || !data.fileName) return;
  const st = window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : { supported: false, connected: false };
  rememberDeployFolder(scenarioId, data.deployFolder);
  if (st.connected) {
    const res = await window.LocalFolderBridge.writeMissionScx(
      data.downloadUrl,
      getScenarioDeployFolder(scenarioId),
      data.fileName
    );
    if (res && res.ok) {
      recordBridgeWrittenFile(scenarioId, { root: res.rootName, rootKey: res.rootKey || "", folder: res.folder, file: res.file });
      toast(`로컬 폴더 자동 저장 완료: ${res.savedPath}`);
      return;
    } else if (res && res.needsReauth) {
      toast("환경 설정에서 Maps 폴더 권한을 재승인해 주세요.");
    }
  }
  // If server couldn't deploy directly to a local StarCraft Maps folder (e.g. online server or unconfigured PC),
  // automatically download the generated .scx via the browser as part of mission generation!
  // Online the server never deploys and sends no deployWarning, so the online case is checked too.
  if (data.deployWarning || data.mapsDirMissing || isOnlineServerMode()) {
    try {
      await downloadMissionFile(data.downloadUrl, data.fileName);
    } catch (e) {
      toast(`미션 파일 다운로드 실패 (${e.message})`);
      return;
    }
    toast(`${data.fileName} 자동 다운로드를 시작합니다. (환경 설정에서 Maps 폴더를 연결하면 자동 저장됩니다)`);
  }
}

async function handleReplayFileObject(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".rep")) {
    toast(".rep 리플레이 파일만 업로드할 수 있습니다.");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    toast("리플레이 파일 크기는 최대 10MB까지 지원합니다.");
    return;
  }
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    const replayBase64 = btoa(binary);
    await onUpdateBattlefield({ replayBase64, replayFileName: file.name });
  } catch {
    toast("리플레이 파일을 읽는 중 오류가 발생했습니다.");
  }
}

async function onUploadReplayFileSelected(e) {
  const file = e.target && e.target.files && e.target.files[0];
  if (e.target) e.target.value = "";
  await handleReplayFileObject(file);
}

async function onUpdateBattlefield(uploadedReplay = null) {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);

  if (sc.kind === "fixed") {
    liveCampaignPhase = "needs_next_mission";
    toast("전장 상황이 업데이트되었습니다.");
    renderWarRoom(sc);
    return;
  }
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }

  // Section 3: If no manual replay uploaded & Maps folder is connected via File System Access API,
  // auto-read Replays/LastReplay.rep directly from the user's connected folder!
  let effectiveReplay = uploadedReplay;
  if ((!effectiveReplay || !effectiveReplay.replayBase64) && !isDebugMode && window.LocalFolderBridge?.getStatus().connected) {
    const readRes = await window.LocalFolderBridge.readLastReplay();
    if (readRes && readRes.ok) {
      const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
      const genAtMs = curMission?.generatedAtUtc ? Date.parse(curMission.generatedAtUtc) : 0;
      if (genAtMs > 0 && readRes.lastModified && readRes.lastModified < genAtMs - 1500) {
        toast("아직 새 게임을 플레이하지 않았습니다. 게임을 마친 뒤 '전장 상황 업데이트'를 눌러주세요.");
        return;
      }
      effectiveReplay = { replayBase64: readRes.replayBase64, replayFileName: readRes.fileName };
    } else if (readRes && readRes.needsReauth) {
      toast("Maps 폴더 권한이 만료되었습니다. 하단의 '권한 재승인'을 눌러주세요.");
      return;
    }
  }

  const btn = document.getElementById("btnUpdateBattlefield");
  if (btn) btn.disabled = true;
  const hasUpload = !!(effectiveReplay && typeof effectiveReplay === "object" && effectiveReplay.replayBase64);
  showBusyOverlay(
    hasUpload ? "리플레이 분석 및 전장 업데이트중..." : "전장 상황 업데이트중...",
    "전투 결과와 전선 판도를 분석하고 다음 턴 세계 정세를 연산하고 있습니다."
  );
  toast(t("toast_analyzing"));
  try {
    const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
    const qs = new URLSearchParams({
      scenarioId: sc.id,
      outcome: "victory",
      mode: "analyze",
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice)
    });
    const reqPayload = {
      scenarioId: sc.id,
      outcome: "victory",
      mode: "analyze",
      missionLimit: cfg.limit,
      mapImageBase64
    };
    if (hasUpload) {
      reqPayload.replayBase64 = effectiveReplay.replayBase64;
      reqPayload.replayFileName = effectiveReplay.replayFileName || "LastReplay.rep";
    }
    const res = await fetch(`/api/complete-mission?${qs.toString()}`, {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify(reqPayload)
    });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      // Seamless online fallback: if server cannot find local LastReplay.rep (HTTP 404) and no replay was uploaded yet,
      // open the .rep file picker directly from '전장 상황 업데이트' so no separate upload button is needed!
      if (res.status === 404 && !hasUpload && !isDebugMode) {
        toast("리플레이 파일(LastReplay.rep)을 선택해 주세요. (환경 설정에서 Maps 폴더를 연결하면 자동으로 읽어옵니다)");
        document.getElementById("inputUploadReplay")?.click();
        return;
      }
      toast(data.error || t("toast_analyze_fail"));
      return;
    }

    const syncedFromServer = !!data.worldState && applyServerScenarioState(sc, data);
    if (!syncedFromServer) {
      progressMap[activeScenarioId] = true;
      saveProgressMap(progressMap);
      if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
      const nextCfg = { ...cfg, completed: (cfg.completed || 0) + 1 };
      campaignCfgMap[activeScenarioId] = nextCfg;
      saveCampaignCfgMap(campaignCfgMap);
    }

    const isEnding = !!data.endingReached || !!data.worldState?.endingReached;
    const sectorJustCleared = !!data.sectorCleared;

    if (isEnding) {
      liveCampaignPhase = "ending";
      progressMap[activeScenarioId] = "completed";
      saveProgressMap(progressMap);
      if (!syncedFromServer) {
        applyTerritoryShift(sc, data.territoryEvent, true, cfg.completed + 1, Number(cfg.limit || 10));
        saveScenarioMapState(sc);
      }
      const endInfo = getScenarioEndingInfo(sc);
      document.getElementById("missionBannerText").textContent = endInfo.fullBanner;
      showInfo(`${sc.name} — ${endInfo.headline}`, endInfo.fullBanner, { theme: getScenarioRace(sc), eventKind: "arrival" });
      toast(endInfo.headline);
    } else if (sectorJustCleared) {
      liveCampaignPhase = "needs_next_mission";
      const sectorMsg = data.message || "전장을 정복했습니다! 새 전장으로 이동합니다.";
      document.getElementById("missionBannerText").textContent = sectorMsg;
      showInfo(sc.name, sectorMsg, { theme: getScenarioRace(sc), eventKind: "arrival" });
      toast("새 전장 개시!");
    } else {
      liveCampaignPhase = "needs_next_mission";
      const defaultUpdateMsg = "전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";
      const cleanMsg = syncedFromServer
        ? (data.message || defaultUpdateMsg)
        : (applyTerritoryShift(sc, data.territoryEvent, false, (cfg.completed || 0) + 1, cfg.limit === "infinite" ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10))
          || defaultUpdateMsg);
      saveScenarioMapState(sc);
      document.getElementById("missionBannerText").textContent = cleanMsg;

      // Popups are strictly reserved for dramatic milestone events:
      // 1) New faction arrival (e.g. Protoss orbital arrival) -> *_arrival.jpg artwork
      // 2) Rival faction completely eliminated -> *_defeated.jpg artwork
      if (data.resolution?.majorEventTitle) {
        showInfo(
          `${sc.name} — ${data.resolution.majorEventTitle}`,
          data.turnPlan?.worldSituationSummary || cleanMsg,
          { theme: data.resolution.majorEventTheme || "protoss", eventKind: "arrival" }
        );
      } else if (data.resolution?.eliminatedFactionName) {
        const elimName = data.resolution.eliminatedFactionName;
        const elimRace = (data.resolution.eliminatedFactionRace || "").toLowerCase() || "terran";
        showInfo(
          `${sc.name} — ${elimName} 전멸`,
          `${koJosa(elimName, "이/가")} 전장에서 완전히 괴멸했습니다. 남은 저항 세력을 향해 진격을 계속하십시오.`,
          { theme: elimRace, eventKind: "defeated" }
        );
      }
      toast("전장 상황이 업데이트되었습니다.");
    }
    updateWrHeaderFactionUi(sc);
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    updateActionButtonsUi();
  }
}

async function onNextMission() {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);
  if (isConquestComplete(sc)) {
    toast(t("toast_conquest_no_next"));
    updateActionButtonsUi();
    return;
  }

  if (sc.kind === "fixed") {
    const missions = sc.missions || [];
    const nextIdx = (cfg.completed || 0) + 1;
    const total = missions.length || Number(cfg.limit) || 1;
    campaignCfgMap[activeScenarioId] = { limit: String(total), completed: nextIdx };
    saveCampaignCfgMap(campaignCfgMap);
    liveCampaignPhase = "ready_to_play";
    const nextMission = missions[nextIdx];
    document.getElementById("missionBannerText").textContent =
      t("mission_banner_created", {
        folder: getScenarioDeployFolder(sc),
        file: (nextMission && nextMission.file) || `M${nextIdx + 1}.scx`
      });
    toast(t("toast_next_done"));
    renderWarRoom(sc);
    return;
  }

  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnNextMission");
  if (!(await ensureMissionFolderReady(btn))) return;
  btn.disabled = true;
  showBusyOverlay("미션 생성중...", "선택한 거점의 작전 목표와 스타크래프트 미션(.scx)을 생성하고 있습니다.");
  toast(t("toast_generating", { race: getRaceLabel(getScenarioRace(sc)) }));
  try {
    const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
    const bCtx = node ? getNodeBattleContext(sc, node) : { battleType: "border_clash", enemyRace1: "", enemyRace2: "" };
    const preview = node ? getEffectiveMissionPreview(sc, node) : null;
    const alliance = preview ? preview.allianceInfo : null;
    const isInf = cfg.limit === "infinite";
    const nextNum = isInf ? ((cfg.completed || 0) % INFINITE_SECTOR_SIZE) + 1 : (cfg.completed || 0) + 1;
    const lim = isInf ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10);
    const mRole = node ? getGraph(sc).classifyMissionRole(node, getPlayerFactionId(sc), nextNum, lim) : { role: "normal" };
    const effEnemy1 = (alliance && alliance.enemyRace1) || bCtx.enemyRace1;
    const effEnemy2 = (alliance && alliance.enemyRace2) || bCtx.enemyRace2;
    const qs = new URLSearchParams({
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice),
      nodeName: node ? node.name : "전선 지역",
      battleType: bCtx.battleType,
      missionRole: mRole.role,
      enemyRace1: effEnemy1,
      enemyRace2: effEnemy2
    });
    const res = await fetch(`/api/generate-next-mission?${qs.toString()}`, {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({
        scenarioId: sc.id,
        nodeId: node ? node.id : "",
        missionLimit: cfg.limit,
        enableVoice: !!cfg.enableVoice,
        nodeName: node ? node.name : "전선 지역",
        battleType: bCtx.battleType,
        missionRole: mRole.role,
        enemyRace1: effEnemy1,
        enemyRace2: effEnemy2,
        missionArchetype: preview ? preview.archetypeId : "frontline_assault",
        missionArchetypeLabel: preview ? preview.archetypeLabel : "전선 돌파 공세",
        regionLore: preview ? preview.regionLore : "",
        missionOverview: preview ? preview.missionOverview : "",
        historicalYear: preview ? preview.historicalYear : null,
        historicalEventTitle: preview && preview.historicalEvent ? preview.historicalEvent.title : "",
        historicalEventSummary: preview && preview.historicalEvent ? preview.historicalEvent.summary : "",
        allianceLabel: alliance ? alliance.label : "",
        alliedCpuRace: alliance ? (alliance.alliedCpuRace || "") : "",
        enemyAlliedCoalition: !!(alliance && alliance.enemyAlliedCoalition),
        eliminatedFactionsSummary: preview ? (preview.eliminatedFactionsSummary || "") : "",
        remainingEnemiesSummary: preview ? (preview.remainingEnemiesSummary || "") : ""
      })
    });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      // Generating the next mission reads no replay, so a 404 here is not a missing LastReplay.rep:
      // the server only answers 404 when it cannot find this scenario's definition.
      if (res.status === 404) {
        toast(t("toast_next_scenario_missing", { id: sc.id }));
        return;
      }
      toast(data.error || t("toast_analyze_fail"));
      return;
    }
    if (data.worldState) applyServerScenarioState(sc, data);
    liveCampaignPhase = "ready_to_play";
    sc.nodes.forEach(n => { n.flashpoint = (n.id === (node ? node.id : "")); });
    if (node) selectedNodeId = node.id;
    rememberDeployFolder(sc.id, data.deployFolder);
    updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName || "OK");
    document.getElementById("missionBannerText").textContent = t("mission_banner_created");
    toast(data.message || "미션이 생성되었습니다.");
    await tryAutoDeployMissionToLocalFolder(data, sc.id);
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    updateActionButtonsUi();
  }
}

// --- EVENTS ---
function handleToggleBgm(e) {
  e.stopPropagation();
  bgmEnabled = !bgmEnabled;
  try { localStorage.setItem(BGM_KEY, String(bgmEnabled)); } catch {}
  updateSoundToggleUi();
  ensureBgm();
  if (sfxEnabled) playUiClick(true);
}

function handleToggleSfx(e) {
  e.stopPropagation();
  sfxEnabled = !sfxEnabled;
  try { localStorage.setItem(SFX_KEY, String(sfxEnabled)); } catch {}
  updateSoundToggleUi();
  if (sfxEnabled) playUiClick(true);
}

const btnBgmToggleEl = document.getElementById("btnBgmToggle");
if (btnBgmToggleEl) btnBgmToggleEl.addEventListener("click", handleToggleBgm);
const btnSfxToggleEl = document.getElementById("btnSfxToggle");
if (btnSfxToggleEl) btnSfxToggleEl.addEventListener("click", handleToggleSfx);
const btnTopSettingsEl = document.getElementById("btnTopSettings");
if (btnTopSettingsEl) btnTopSettingsEl.addEventListener("click", e => {
  e.stopPropagation();
  openSettingsModal();
});

// StarCraft-style UI click/hover SFX & unlock ambient BGM on first gesture
document.addEventListener("pointerdown", e => {
  if (e.target.closest(".sound-controls, #btnBgmToggle, #btnSfxToggle, #btnTopSettings")) return;
  if (bgmEnabled) ensureBgm();
  const interactive = e.target.closest("button, .scenario-card, .race-card, .map-node");
  if (interactive) playUiClick(interactive.classList.contains("primary"));
});

let lastHoverTarget = null;
document.addEventListener("pointerover", e => {
  const el = e.target.closest("button, .scenario-card, .race-card, .map-node, .help-tip, .nav-btn, .lang-option, .about-dot");
  if (el && el !== lastHoverTarget) {
    lastHoverTarget = el;
    playUiHover();
  } else if (!el) {
    lastHoverTarget = null;
  }
});

// Splash Top-Right Language Dropdown
const btnSplashLang = document.getElementById("btnSplashLang");
const splashLangDropdown = document.getElementById("splashLangDropdown");
const splashLangMenu = document.getElementById("splashLangMenu");

if (btnSplashLang && splashLangDropdown && splashLangMenu) {
  btnSplashLang.addEventListener("click", e => {
    e.stopPropagation();
    const willOpen = splashLangMenu.hidden;
    splashLangMenu.hidden = !willOpen;
    splashLangDropdown.classList.toggle("open", willOpen);
    btnSplashLang.setAttribute("aria-expanded", String(willOpen));
    if (sfxEnabled) playUiClick(false);
  });

  splashLangMenu.querySelectorAll(".lang-option").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      applyLanguage(btn.dataset.lang);
      closeSplashLangMenu();
      if (sfxEnabled) playUiClick(true);
    });
  });

  document.addEventListener("click", e => {
    if (!splashLangMenu.hidden && !e.target.closest("#splashLangDropdown")) {
      closeSplashLangMenu();
    }
  });
}

document.getElementById("screen-splash").addEventListener("click", () => {
  if (splashLangMenu && !splashLangMenu.hidden) closeSplashLangMenu();
});
document.getElementById("btnSplashStart").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSplashLogin").addEventListener("click", () => startLogin({ enterMenuAfter: true }));

document.getElementById("btnMenuScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});
document.getElementById("btnMenuAbout").addEventListener("click", () => openAboutScreen(0));
document.getElementById("btnMenuSettings").addEventListener("click", openSettingsModal);

document.getElementById("btnAboutMain").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnAboutPrev").addEventListener("click", () => {
  if (aboutPageIndex > 0) {
    aboutPageIndex--;
    renderAboutPage();
  }
});
document.getElementById("btnAboutNext").addEventListener("click", () => {
  if (aboutPageIndex < ABOUT_SLIDES.length - 1) {
    aboutPageIndex++;
    renderAboutPage();
  } else {
    showScreen("menu");
  }
});
document.querySelectorAll("#aboutDots .about-dot").forEach(dot => {
  dot.addEventListener("click", () => {
    aboutPageIndex = Number(dot.dataset.page) || 0;
    renderAboutPage();
  });
});
document.getElementById("btnMenuCommunity").addEventListener("click", () => {
  showInfo(t("info_community_title"), t("info_community_text"));
});
const DONATION_EXTERNAL_URL = ""; // Set Buy Me a Coffee / Ko-fi URL when launching publicly

document.getElementById("btnMenuDonation").addEventListener("click", () => {
  const statusEl = document.getElementById("donationLinkStatus");
  if (statusEl) {
    statusEl.hidden = true;
    statusEl.textContent = "";
  }
  document.getElementById("modalDonation").hidden = false;
});
document.getElementById("btnDonationClose").addEventListener("click", () => {
  document.getElementById("modalDonation").hidden = true;
});
document.getElementById("btnDonationExternal").addEventListener("click", () => {
  if (DONATION_EXTERNAL_URL) {
    window.open(DONATION_EXTERNAL_URL, "_blank", "noopener,noreferrer");
  } else {
    const statusEl = document.getElementById("donationLinkStatus");
    if (statusEl) {
      statusEl.textContent = t("donation_link_pending");
      statusEl.hidden = false;
    }
  }
});
document.getElementById("btnMenuExit").addEventListener("click", () => {
  document.getElementById("modalExitConfirm").hidden = false;
});

document.getElementById("btnExitNo").addEventListener("click", () => {
  document.getElementById("modalExitConfirm").hidden = true;
});

document.getElementById("btnExitYes").addEventListener("click", async () => {
  document.getElementById("modalExitConfirm").hidden = true;
  const menuEl = document.getElementById("screen-menu");
  if (menuEl) {
    menuEl.classList.remove("mech-in");
    menuEl.classList.add("mech-exiting");
    playPanelSlideSfx("out");
  }
  if (location.protocol !== "file:") {
    try {
      await fetch("/api/shutdown", { method: "POST" });
    } catch {}
  }
  setTimeout(() => {
    try { window.open("", "_self"); window.close(); } catch {}
    const overlay = document.getElementById("shutdownOverlay");
    if (overlay) overlay.hidden = false;
  }, 340);
});

// --- SETTINGS (StarCraft install / maps / replays paths + AI Mission Director) ---
const SETTINGS_KEY = "sc_infinity_settings_v1";
const DEFAULT_SETTINGS = {
  installDir: "C:\\Program Files (x86)\\StarCraft",
  mapsDir: "%USERPROFILE%\\Documents\\StarCraft\\Maps",
  replaysDir: "%USERPROFILE%\\Documents\\StarCraft\\Maps\\Replays"
};
const LEGACY_AI_SETTING_FIELDS = ["aiProvider", "aiModel", "aiApiKey", "aiBaseUrl", "aiSendMapImage"];

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Older builds kept a personal AI key here; drop it so it is neither shown nor sent.
      if (parsed && LEGACY_AI_SETTING_FIELDS.some(k => k in parsed)) {
        for (const k of LEGACY_AI_SETTING_FIELDS) delete parsed[k];
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed)); } catch {}
      }
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

let settingsInitialLang = currentLang;

function openSettingsModal() {
  const cfg = loadSettings();
  settingsInitialLang = currentLang;
  const cfgLang = document.getElementById("cfgLang");
  if (cfgLang) cfgLang.value = currentLang;
  document.getElementById("cfgInstallDir").value = cfg.installDir;
  document.getElementById("cfgMapsDir").value = cfg.mapsDir;
  document.getElementById("cfgReplaysDir").value = cfg.replaysDir;
  syncMapsSettingsExtras();
  document.getElementById("modalSettings").hidden = false;
}

const cfgLangEl = document.getElementById("cfgLang");
if (cfgLangEl) {
  cfgLangEl.addEventListener("change", e => {
    applyLanguage(e.target.value);
  });
}

document.getElementById("cfgInstallDir").addEventListener("input", e => {
  const base = e.target.value.replace(/[\\\/]+$/, "");
  if (base) document.getElementById("cfgMapsDir").value = `${base}\\Maps`;
});

document.getElementById("btnSettingsReset").addEventListener("click", () => {
  if (cfgLangEl) cfgLangEl.value = "ko";
  applyLanguage("ko");
  bgmEnabled = true;
  sfxEnabled = true;
  try {
    localStorage.setItem(BGM_KEY, "true");
    localStorage.setItem(SFX_KEY, "true");
  } catch {}
  updateSoundToggleUi();
  ensureBgm();
  document.getElementById("cfgInstallDir").value = DEFAULT_SETTINGS.installDir;
  document.getElementById("cfgMapsDir").value = DEFAULT_SETTINGS.mapsDir;
  document.getElementById("cfgReplaysDir").value = DEFAULT_SETTINGS.replaysDir;
});

document.getElementById("btnSettingsCancel").addEventListener("click", () => {
  if (currentLang !== settingsInitialLang) applyLanguage(settingsInitialLang);
  document.getElementById("modalSettings").hidden = true;
});

document.getElementById("btnSettingsSave").addEventListener("click", async () => {
  if (cfgLangEl) applyLanguage(cfgLangEl.value);
  const cfg = {
    installDir: document.getElementById("cfgInstallDir").value.trim() || DEFAULT_SETTINGS.installDir,
    mapsDir: document.getElementById("cfgMapsDir").value.trim() || DEFAULT_SETTINGS.mapsDir,
    replaysDir: document.getElementById("cfgReplaysDir").value.trim() || DEFAULT_SETTINGS.replaysDir
  };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {}
  document.getElementById("modalSettings").hidden = true;
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg)
      });
      const data = await res.json();
      if (typeof data.mapsDirExists === "boolean") {
        serverMapsDirExists = data.mapsDirExists;
        syncMapsSettingsExtras();
      }
      toast(data.ok ? (data.message || t("toast_settings_saved")) : (data.error || t("toast_settings_save_fail")));
      if (data.ok && data.mapsDirExists === false) toast(t("maps_local_missing"));
      return;
    } catch {}
  }
  toast(t("toast_settings_saved"));
});

async function resetScenarioCompletely(sc, openIntroAfter = false) {
  if (!sc) return;
  if (location.protocol !== "file:") {
    try {
      await fetch("/api/reset-campaign", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ scenarioId: sc.id })
      });
    } catch {}
  }
  // Files this browser wrote into the connected Maps folder for this scenario (T019).
  // The reset goes on even if they could not be deleted; the player is told why.
  let bridgeCleanup = { status: "none", removed: 0, left: 0 };
  try { bridgeCleanup = await deleteScenarioBridgeFiles(sc.id); } catch {}
  delete progressMap[sc.id];
  saveProgressMap(progressMap);
  delete raceMap[sc.id];
  saveRaceMap(raceMap);
  delete campaignCfgMap[sc.id];
  saveCampaignCfgMap(campaignCfgMap);
  clearSavedScenarioMapState(sc.id);
  for (const key of Array.from(aiPreviewCache.keys())) {
    if (key.startsWith(`${sc.id}|`)) aiPreviewCache.delete(key);
  }
  serverScenarioStateCache.delete(sc.id);
  delete sc._triggeredEvents;
  resetScenarioMapData(sc);
  liveCampaignPhase = "ready_to_play";
  liveActiveHero = null;
  if (openIntroAfter) {
    toast(t("toast_reset_done"));
    openScenarioIntro(sc);
  } else {
    renderScenarioSelect();
    toast(t("toast_scenario_reset", { name: sc.name }));
  }
  if (bridgeCleanup.status === "done") {
    toast(bridgeCleanup.folderRemoved
      ? t("toast_reset_bridge_removed_folder", { n: bridgeCleanup.removed, folder: bridgeCleanup.folderRemoved })
      : t("toast_reset_bridge_removed", { n: bridgeCleanup.removed }));
  } else if (bridgeCleanup.status !== "none") {
    // A lasting message (not a toast) so the player knows files may be left in the Maps folder.
    const key = {
      needs_reauth: "reset_bridge_needs_reauth",
      partial: "reset_bridge_partial",
      other_folder: "reset_bridge_other_folder",
      not_connected: "reset_bridge_not_connected"
    }[bridgeCleanup.status];
    if (key) showInfo(t("reset_bridge_title"), t(key, { n: bridgeCleanup.left }));
  }
}

document.getElementById("btnSelectBack").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSelectPlay").addEventListener("click", onSelectPlay);
const btnSelectResetEl = document.getElementById("btnSelectReset");
if (btnSelectResetEl) {
  btnSelectResetEl.addEventListener("click", () => {
    const sc = getScenario();
    if (!progressMap[sc.id] && !isScenarioCompleted(sc)) return;
    const textEl = document.getElementById("resetScenarioText");
    if (textEl) textEl.textContent = t("reset_scenario_text", { name: sc.name });
    document.getElementById("modalResetScenario").hidden = false;
  });
}
const btnResetScenarioNoEl = document.getElementById("btnResetScenarioNo");
if (btnResetScenarioNoEl) {
  btnResetScenarioNoEl.addEventListener("click", () => {
    document.getElementById("modalResetScenario").hidden = true;
  });
}
const btnResetScenarioYesEl = document.getElementById("btnResetScenarioYes");
if (btnResetScenarioYesEl) {
  btnResetScenarioYesEl.addEventListener("click", async () => {
    document.getElementById("modalResetScenario").hidden = true;
    await resetScenarioCompletely(getScenario(), false);
  });
}
document.getElementById("btnUserDownload").addEventListener("click", () => {
  showInfo(t("info_download_title"), t("info_download_text"));
});
document.getElementById("btnRefreshScenarios").addEventListener("click", async () => {
  await syncServerScenariosSummary(true);
  renderScenarioSelect();
  toast(t("toast_refreshed"));
});

document.getElementById("btnContinueYes").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  enterWarRoom();
});
document.getElementById("btnContinueNo").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
});
document.getElementById("btnContinueRestart").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  if (!canStartNewScenario(getScenario())) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  document.getElementById("modalOverwriteConfirm").hidden = false;
});
document.getElementById("btnOverwriteNo").addEventListener("click", () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
});
document.getElementById("btnOverwriteYes").addEventListener("click", async () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
  // Never wipe a save of a scenario that could not be started again afterwards.
  if (!canStartNewScenario(getScenario())) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  await resetScenarioCompletely(getScenario(), true);
});

document.getElementById("chkScenarioVoice").addEventListener("change", async e => {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);
  cfg.enableVoice = !!e.target.checked;
  campaignCfgMap[sc.id] = cfg;
  saveCampaignCfgMap(campaignCfgMap);
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/scenario-settings", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ enableVoice: cfg.enableVoice })
      });
      const data = await res.json();
      if (res.ok && data.ok) toast(data.message);
    } catch {}
  }
});

document.getElementById("missionCountSelect").addEventListener("change", e => {
  updateMissionCountHint(e.target.value);
});

document.querySelectorAll("#racePicker .race-card").forEach(btn => {
  btn.addEventListener("click", () => {
    selectedIntroRace = btn.dataset.race;
    document.querySelectorAll("#racePicker .race-card").forEach(b => {
      b.classList.toggle("active", b === btn);
    });
    if (activeScreen === "intro") {
      setBackdrop(getRaceBgKey(selectedIntroRace), "dim-surface");
    }
  });
});

const btnIntroBackEl = document.getElementById("btnIntroBack");
if (btnIntroBackEl) {
  btnIntroBackEl.addEventListener("click", () => {
    renderScenarioSelect();
    showScreen("select");
  });
}

document.getElementById("btnIntroStart").addEventListener("click", async () => {
  const sc = getScenario();
  const btn = document.getElementById("btnIntroStart");
  const sel = document.getElementById("missionCountSelect");
  const isFixed = sc.kind === "fixed";
  if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
    return;
  }

  if (isFixed) {
    const missions = sc.missions || [];
    campaignCfgMap[activeScenarioId] = { limit: String(missions.length || 1), completed: 0 };
    saveCampaignCfgMap(campaignCfgMap);
    progressMap[activeScenarioId] = true;
    saveProgressMap(progressMap);
    if (missions[0]?.file) {
      document.getElementById("missionBannerText").textContent =
        t("mission_banner_created", {
          folder: getScenarioDeployFolder(sc),
          file: missions[0].file
        });
    }
    enterWarRoom();
    return;
  }

  // Check the Maps folder before saving anything, so cancelling leaves no half-started campaign.
  if (!(await ensureMissionFolderReady(btn))) return;
  const limitVal = sel ? sel.value : "10";
  const chkVoice = document.getElementById("chkIntroVoice");
  const enableVoice = !!(chkVoice && chkVoice.checked);

  raceMap[activeScenarioId] = selectedIntroRace;
  saveRaceMap(raceMap);
  campaignCfgMap[activeScenarioId] = { limit: limitVal, completed: 0, enableVoice };
  saveCampaignCfgMap(campaignCfgMap);
  progressMap[activeScenarioId] = true;
  saveProgressMap(progressMap);
  // Pick a random border city adjacent to the chosen race's territory for Mission 1!
  resetScenarioMapData(sc, selectedIntroRace);
  if (!sc.initialLayoutsByRace || !sc.initialLayoutsByRace[selectedIntroRace]?.flashpointId) {
    pickRandomBorderCity(sc);
  }
  saveScenarioMapState(sc);

  if (location.protocol !== "file:") {
    btn.disabled = true;
    showBusyOverlay("미션 생성중...", "초기 전황을 분석하고 첫 스타크래프트 미션(.scx)을 생성하고 있습니다.");
    toast(t("toast_generating", { race: getRaceLabel(selectedIntroRace) }));
    try {
      const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
      const res = await fetch("/api/start-campaign", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({
          scenarioId: activeScenarioId,
          race: selectedIntroRace,
          missionLimit: limitVal,
          enableVoice,
          mapImageBase64
        })
      });
      const data = await res.json();
      if (data && data.perf) console.info("[StarCraft Infinity PERF] start-campaign", data.perf);
      if (res.ok && data.ok) {
        if (data.worldState) applyServerScenarioState(sc, data);
        liveCampaignPhase = "ready_to_play";
        if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
        rememberDeployFolder(sc.id, data.deployFolder);
        updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName);
        document.getElementById("missionBannerText").textContent = t("mission_banner_created");
        toast(data.message || t("toast_next_done"));
        await tryAutoDeployMissionToLocalFolder(data, sc.id);
      } else {
        showInfo(
          t("info_title"),
          `${data.error || t("toast_server_fail")}\n(HTTP ${res.status})`
        );
        return;
      }
    } catch (err) {
      console.error("[btnIntroStart] error:", err);
      showInfo(t("info_title"), `${t("toast_server_fail")}${err?.message ? `\n(${err.message})` : ""}`);
      return;
    } finally {
      hideBusyOverlay();
      btn.disabled = false;
    }
  }
  enterWarRoom();
});

document.getElementById("btnWrBack").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});

document.getElementById("btnWrMainMenu").addEventListener("click", () => {
  showScreen("menu");
});

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    activeWrTab = btn.dataset.wrTab;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === `wr-view-${activeWrTab}`));
    if (activeScreen === "warroom") {
      setBackdrop(getRaceBgKey(getScenarioRace(getScenario())), "dim-warroom");
    }
  });
});

// Mid-Campaign Switch Race Controls
const btnWrSwitchRaceEl = document.getElementById("btnWrSwitchRace");
if (btnWrSwitchRaceEl) btnWrSwitchRaceEl.addEventListener("click", openSwitchRaceView);

document.querySelectorAll("#switchRacePicker .race-card").forEach(btn => {
  btn.addEventListener("click", () => {
    if (btn.disabled || btn.classList.contains("is-current")) return;
    pendingSwitchRace = btn.dataset.race;
    document.querySelectorAll("#switchRacePicker .race-card").forEach(b => {
      b.classList.toggle("active", b === btn);
    });
    setBackdrop(getRaceBgKey(pendingSwitchRace), "dim-surface");
  });
});

const switchMissionSelEl = document.getElementById("switchMissionCountSelect");
if (switchMissionSelEl) {
  switchMissionSelEl.addEventListener("change", e => updateSwitchMissionCountHint(e.target.value));
}

const btnSwitchCancelEl = document.getElementById("btnSwitchRaceCancel");
if (btnSwitchCancelEl) btnSwitchCancelEl.addEventListener("click", closeSwitchRaceView);

const btnSwitchApplyEl = document.getElementById("btnSwitchRaceApply");
if (btnSwitchApplyEl) {
  btnSwitchApplyEl.addEventListener("click", () => {
    const sc = getScenario();
    const curRace = getScenarioRace(sc);
    if (pendingSwitchRace === curRace) return;
    const chosenFac = getScenarioFactionForRace(sc, pendingSwitchRace);
    const textEl = document.getElementById("switchRaceConfirmText");
    if (textEl) {
      textEl.textContent = t("switch_confirm_change", { faction: chosenFac.name, race: getRaceLabel(pendingSwitchRace) });
    }
    document.getElementById("modalSwitchRaceConfirm").hidden = false;
  });
}

const btnSwitchNoEl = document.getElementById("btnSwitchConfirmNo");
if (btnSwitchNoEl) {
  btnSwitchNoEl.addEventListener("click", () => {
    document.getElementById("modalSwitchRaceConfirm").hidden = true;
  });
}

const btnSwitchYesEl = document.getElementById("btnSwitchConfirmYes");
if (btnSwitchYesEl) {
  btnSwitchYesEl.addEventListener("click", () => {
    document.getElementById("modalSwitchRaceConfirm").hidden = true;
    applySwitchRaceConfirmed();
  });
}

document.getElementById("inputUploadReplay")?.addEventListener("change", onUploadReplayFileSelected);
document.getElementById("btnConnectMapsFolder")?.addEventListener("click", async () => {
  if (!window.LocalFolderBridge) return;
  const st = window.LocalFolderBridge.getStatus();
  const res = st.needsReauth ? await window.LocalFolderBridge.reauthorize() : await window.LocalFolderBridge.connect();
  if (res && res.ok) {
    toast(`Maps 폴더 [${res.folderName}] 연결 완료! 이제 .scx 자동 저장 및 리플레이 자동 읽기가 작동합니다.`);
    // If a mission is already ready to play, immediately deploy it to the newly connected folder!
    const curMission = getServerScenarioBundle(activeScenarioId)?.worldState?.currentMission;
    if (liveCampaignPhase === "ready_to_play" && curMission && curMission.downloadUrl && curMission.fileName) {
      await tryAutoDeployMissionToLocalFolder({
        downloadUrl: curMission.downloadUrl,
        deployFolder: getScenarioDeployFolder(activeScenarioId),
        fileName: curMission.fileName
      }, activeScenarioId);
    }
  } else if (res && !res.cancelled && res.error) {
    toast(res.error);
  }
});
document.getElementById("btnMapsGateConnect")?.addEventListener("click", () => closeMapsGate("connect"));
document.getElementById("btnMapsGateContinue")?.addEventListener("click", () => closeMapsGate("continue"));
document.getElementById("btnMapsGateSettings")?.addEventListener("click", () => closeMapsGate("settings"));
document.getElementById("btnMapsGateManual")?.addEventListener("click", () => closeMapsGate("manual"));
document.getElementById("btnMapsGateCancel")?.addEventListener("click", () => closeMapsGate("cancel"));
document.getElementById("btnMapsManualReset")?.addEventListener("click", () => {
  setManualMapsMode(false);
  toast(t("maps_manual_reset_done"));
});
document.getElementById("btnDisconnectMapsFolder")?.addEventListener("click", async () => {
  if (!window.LocalFolderBridge) return;
  await window.LocalFolderBridge.disconnect();
  toast("Maps 폴더 연결이 해제되었습니다.");
});

// Drag-and-drop .rep upload fallback directly onto the Mission CTA Panel
const missionCtaPanel = document.getElementById("missionCtaPanel");
if (missionCtaPanel) {
  missionCtaPanel.addEventListener("dragover", e => {
    if (liveCampaignPhase !== "ready_to_play") return;
    e.preventDefault();
    missionCtaPanel.classList.add("drag-over");
  });
  missionCtaPanel.addEventListener("dragleave", () => {
    missionCtaPanel.classList.remove("drag-over");
  });
  missionCtaPanel.addEventListener("drop", async e => {
    e.preventDefault();
    missionCtaPanel.classList.remove("drag-over");
    if (liveCampaignPhase !== "ready_to_play") return;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) await handleReplayFileObject(file);
  });
}

if (window.LocalFolderBridge) {
  window.LocalFolderBridge.onChange(syncFolderBridgeUi);
  window.LocalFolderBridge.init();
}

// ============================================================
// Auth & Account Profile UI (Section 5: Google OAuth / Local Test Account)
// ============================================================
function syncOnlineModeUi(isOnline) {
  const online = !!isOnline;
  const exitSlot = document.getElementById("menuSlotExit");
  if (exitSlot) exitSlot.hidden = online;
  const fieldInstall = document.getElementById("fieldInstallDir");
  if (fieldInstall) fieldInstall.hidden = online;
  const fieldReplays = document.getElementById("fieldReplaysDir");
  if (fieldReplays) fieldReplays.hidden = online;
  const cfgMapsInput = document.getElementById("cfgMapsDir");
  if (cfgMapsInput) cfgMapsInput.hidden = online;
  syncMapsSettingsExtras();
}

// Renders a profile photo (e.g. Google avatar) or the name's initial into an avatar element.
// Built with DOM APIs (no innerHTML); falls back to the initial if the image fails to load.
function setAvatarContent(el, avatarUrl, name) {
  const initial = String(name || "").trim().charAt(0).toUpperCase() || "C";
  el.textContent = "";
  if (!avatarUrl) {
    el.textContent = initial;
    return;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.referrerPolicy = "no-referrer"; // Google profile photos may reject requests carrying a foreign Referer
  img.addEventListener("error", () => { el.textContent = initial; }, { once: true });
  img.src = avatarUrl;
  el.appendChild(img);
}

// Signed-in: profile photo (or initial). Guest: generic person silhouette.
function renderPlayerAvatar(el, user) {
  if (!el) return;
  if (user && user.authenticated) {
    setAvatarContent(el, user.avatarUrl, user.displayName || user.email || "Commander");
    return;
  }
  el.textContent = "";
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svgNs, "use");
  use.setAttribute("href", "#guestSilhouette");
  svg.appendChild(use);
  el.appendChild(svg);
}

function renderProfileModal(state) {
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "Guest";
  renderPlayerAvatar(document.getElementById("profileAvatarLg"), authed ? user : null);
  document.getElementById("profileName").textContent = name;
  document.getElementById("profileEmail").textContent = authed ? (user.email || "") : "";
  document.getElementById("profileGuestBox").hidden = authed;
  document.getElementById("btnProfileLogout").hidden = !authed;
  document.getElementById("profileAvatarLg").classList.toggle("signed-in", authed);
}

function openProfileModal() {
  if (!window.AuthClient || location.protocol === "file:") return;
  renderProfileModal(window.AuthClient.getState());
  document.getElementById("modalProfile").hidden = false;
}

function syncAuthUi(state) {
  syncOnlineModeUi(state?.onlineMode);
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "";

  // Top-right avatar: always shows whether you are signed in or playing as Guest.
  const btnTopProfile = document.getElementById("btnTopProfile");
  if (btnTopProfile) {
    renderPlayerAvatar(document.getElementById("topProfileAvatar"), authed ? user : null);
    btnTopProfile.classList.toggle("signed-in", authed);
    btnTopProfile.title = authed ? (user.email ? `${name} (${user.email})` : name) : "Guest";
    btnTopProfile.setAttribute("aria-label", `${t("profile_title")}: ${authed ? name : "Guest"}`);
  }
  if (!document.getElementById("modalProfile").hidden) renderProfileModal(state);

  // Auth is unavailable when the page is opened as a plain file (no server).
  const authAvailable = location.protocol !== "file:";

  // Splash: "로그인해서 시작하기" for guests; a signed-in note once logged in.
  const splashLoginRow = document.getElementById("splashLoginRow");
  const splashSignedIn = document.getElementById("splashSignedIn");
  if (splashLoginRow) splashLoginRow.hidden = !authAvailable || authed;
  if (splashSignedIn) {
    splashSignedIn.hidden = !authed;
    splashSignedIn.textContent = authed ? t("splash_signed_in", { name }) : "";
  }

  // Settings > 계정: Guest + Google button, or a compact profile with sign-out.
  const accField = document.getElementById("settingsAccountField");
  const accGuest = document.getElementById("settingsAccountGuest");
  const accUser = document.getElementById("settingsAccountUser");
  if (accField) accField.hidden = !authAvailable;
  if (accGuest) accGuest.hidden = authed;
  if (accUser) accUser.hidden = !authed;
  if (authed) {
    const sAvatar = document.getElementById("settingsAccAvatar");
    const sName = document.getElementById("settingsAccName");
    const sEmail = document.getElementById("settingsAccEmail");
    if (sAvatar) setAvatarContent(sAvatar, user.avatarUrl, name);
    if (sName) sName.textContent = name;
    if (sEmail) sEmail.textContent = user.email || "";
  }
}

const ENTER_MENU_AFTER_LOGIN_KEY = "sc_infinity_enter_menu_after_login";
let enterMenuAfterDevLogin = false;

// Google OAuth when Supabase is configured; otherwise the local test-account modal.
function startLogin({ enterMenuAfter = false } = {}) {
  if (!window.AuthClient || location.protocol === "file:") return;
  const state = window.AuthClient.getState();
  if (state.supabaseEnabled) {
    try {
      if (enterMenuAfter) sessionStorage.setItem(ENTER_MENU_AFTER_LOGIN_KEY, "1");
      else sessionStorage.removeItem(ENTER_MENU_AFTER_LOGIN_KEY);
    } catch {}
    const res = window.AuthClient.loginWithGoogle();
    if (res && !res.ok && res.error) toast(res.error);
    return;
  }
  enterMenuAfterDevLogin = enterMenuAfter;
  openLoginModal();
}

async function signOut() {
  await window.AuthClient.logout();
  await refreshAfterAuthChange();
  toast(currentLang === "en" ? "Signed out." : "로그아웃되었습니다.");
}

function openLoginModal() {
  const state = window.AuthClient.getState();
  const googleSec = document.getElementById("loginGoogleSection");
  const devSec = document.getElementById("loginDevSection");
  if (googleSec) googleSec.hidden = !state.supabaseEnabled;
  if (devSec) devSec.hidden = !state.devAuthEnabled;
  document.getElementById("modalLogin").hidden = false;
  const nickInput = document.getElementById("inputDevLoginName");
  if (nickInput && !devSec?.hidden) setTimeout(() => nickInput.focus(), 40);
}

async function refreshAfterAuthChange() {
  serverScenarioStateCache.clear();
  progressMap = {};
  raceMap = {};
  campaignCfgMap = {};
  saveProgressMap(progressMap);
  saveRaceMap(raceMap);
  saveCampaignCfgMap(campaignCfgMap);
  await syncServerScenariosSummary(true);
  if (activeScreen === "select") renderScenarioSelect();
}

const btnLoginCancelEl = document.getElementById("btnLoginCancel");
if (btnLoginCancelEl) btnLoginCancelEl.addEventListener("click", () => {
  document.getElementById("modalLogin").hidden = true;
});

const btnLoginGoogleEl = document.getElementById("btnLoginGoogle");
if (btnLoginGoogleEl) btnLoginGoogleEl.addEventListener("click", () => startLogin({ enterMenuAfter: enterMenuAfterDevLogin }));

document.getElementById("btnSettingsLogin")?.addEventListener("click", () => startLogin());
document.getElementById("btnTopProfile")?.addEventListener("click", openProfileModal);
document.getElementById("btnProfileClose")?.addEventListener("click", () => {
  document.getElementById("modalProfile").hidden = true;
});
document.getElementById("btnProfileLogin")?.addEventListener("click", () => startLogin());
document.getElementById("btnProfileLogout")?.addEventListener("click", () => signOut());
document.getElementById("btnSettingsLogout")?.addEventListener("click", () => signOut());

const btnLoginDevEl = document.getElementById("btnLoginDev");
if (btnLoginDevEl) btnLoginDevEl.addEventListener("click", async () => {
  const input = document.getElementById("inputDevLoginName");
  const displayName = (input?.value || "").trim() || "Commander";
  btnLoginDevEl.disabled = true;
  try {
    await window.AuthClient.loginDev(displayName);
    document.getElementById("modalLogin").hidden = true;
    await refreshAfterAuthChange();
    toast(currentLang === "en" ? `Signed in as ${displayName}.` : `${displayName} 사령관으로 로그인되었습니다.`);
    if (enterMenuAfterDevLogin && activeScreen === "splash") showScreen("menu");
    enterMenuAfterDevLogin = false;
  } catch (err) {
    toast(err.message || "Login failed");
  } finally {
    btnLoginDevEl.disabled = false;
  }
});

if (window.AuthClient) {
  window.AuthClient.onChange(syncAuthUi);
  window.AuthClient.init().then(() => {
    let enterMenu = false;
    try {
      enterMenu = sessionStorage.getItem(ENTER_MENU_AFTER_LOGIN_KEY) === "1";
      sessionStorage.removeItem(ENTER_MENU_AFTER_LOGIN_KEY);
    } catch {}
    if (window.AuthClient.getState()?.user?.authenticated) {
      // Returning from "로그인해서 시작하기" via Google OAuth: go straight to the main menu.
      if (enterMenu && activeScreen === "splash") showScreen("menu");
      refreshAfterAuthChange();
    }
  });
}
document.getElementById("btnUpdateBattlefield").addEventListener("click", () => onUpdateBattlefield());
document.getElementById("btnDebugWin").addEventListener("click", onDebugWin);
document.getElementById("btnNextMission").addEventListener("click", onNextMission);
document.getElementById("btnInfoClose").addEventListener("click", () => {
  document.getElementById("modalInfo").hidden = true;
});

// Keyboard shortcuts matching StarCraft menu!
document.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (k === "escape" && !document.getElementById("modalMapsGate").hidden) {
    document.getElementById("btnMapsGateCancel").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalResetScenario").hidden) {
    document.getElementById("btnResetScenarioNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalOverwriteConfirm").hidden) {
    document.getElementById("btnOverwriteNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalContinue").hidden) {
    document.getElementById("btnContinueNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalSwitchRaceConfirm").hidden) {
    document.getElementById("btnSwitchConfirmNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalDonation").hidden) {
    document.getElementById("btnDonationClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalInfo").hidden) {
    document.getElementById("btnInfoClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalExitConfirm").hidden) {
    document.getElementById("btnExitNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalProfile").hidden) {
    document.getElementById("btnProfileClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalLogin").hidden) {
    document.getElementById("btnLoginCancel").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalSettings").hidden) {
    document.getElementById("btnSettingsCancel").click();
    return;
  }
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (activeScreen === "splash" && (k === "enter" || k === " ") && e.target.tagName !== "BUTTON") {
    showScreen("menu");
  } else if (activeScreen === "menu") {
    if (k === "s") { renderScenarioSelect(); showScreen("select"); }
    else if (k === "i") openAboutScreen(0);
    else if (k === "o") openSettingsModal();
    else if (k === "c") document.getElementById("btnMenuCommunity").click();
    else if (k === "d") document.getElementById("btnMenuDonation").click();
    else if (k === "x") {
      const exitSlot = document.getElementById("menuSlotExit");
      if (!exitSlot || !exitSlot.hidden) document.getElementById("btnMenuExit").click();
    }
  } else if (activeScreen === "about") {
    if (k === "escape") showScreen("menu");
    else if (k === "arrowleft" && aboutPageIndex > 0) { aboutPageIndex--; renderAboutPage(); }
    else if (k === "arrowright" || k === "enter") document.getElementById("btnAboutNext").click();
  } else if (activeScreen === "select") {
    if (k === "escape") showScreen("menu");
    else if (k === "enter" && document.getElementById("modalContinue").hidden) onSelectPlay();
  } else if (activeScreen === "intro") {
    if (k === "escape") { renderScenarioSelect(); showScreen("select"); }
  } else if (activeScreen === "warroom" && activeWrTab === "switch-race") {
    if (k === "escape") closeSwitchRaceView();
  }
});

restoreSavedScenarioMapStates();
applyLanguage(currentLang);
updateSoundToggleUi();
startSplashAura();
syncState();
