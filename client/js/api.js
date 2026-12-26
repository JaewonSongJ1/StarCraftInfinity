// Server calls: request headers, the map snapshot, per-continent maps, applying and syncing the
// server's scenario state, syncState, the debug win, mission file download.
// Part of the client split from app.js (T066); all page scripts share one global scope.

const serverScenarioStateCache = new Map();

function getServerScenarioBundle(scId) {
  return serverScenarioStateCache.get(scId) || null;
}

// AI availability as reported by the server (/api/state). The client never holds an AI key:
// the server answers with its own AI (SERVER_AI_* env vars) or the local settings.json.
// quality is the local server's saved AI quality tier (T103); empty online.
let serverAiInfo = { available: false, provider: "none", sendMapImage: false, quality: "" };

// The AI tier for requests that may make AI calls (T164, server T163): online "높음" with a kept key sends
// it (ai-key.js) as X-AI-Provider / X-AI-Key with X-AI-Quality: high; "낮음" sends X-AI-Quality: low
// alone (the server's AI, no key even when one is kept), "없음" X-AI-Quality: none alone. The local build
// keeps the tier in its own settings, so it gets only the key headers, with "높음" and a key kept here
// (T171); else nothing, and its server uses its settings. Empty while the mode is not known yet.
function getByokRequestHeaders() {
  if (!isAiKeyModeAvailable()) return {};
  if (isLocalAiKeyMode()) {
    const localTier = serverAiInfo.quality ? normalizeAiQuality(serverAiInfo.quality) : getSavedAiQuality();
    const kept = localTier === "high" ? getActiveAiKey() : null;
    return kept ? buildAiKeyHeaders(kept.provider, kept.key) : {};
  }
  const tier = getEffectiveAiQuality();
  if (tier === "high") {
    const saved = getActiveAiKey();
    if (saved) return buildAiKeyHeaders(saved.provider, saved.key);
  }
  return { "X-AI-Quality": tier === "none" ? "none" : "low" };
}

function getAuthRequestHeaders() {
  return window.AuthClient ? window.AuthClient.getAuthHeaders() : {};
}

// JSON requests that make no AI call: the key does not go along.
function getApiJsonHeaders() {
  return { "Content-Type": "application/json", ...getAuthRequestHeaders() };
}

// Requests that may make an AI call (campaign start, next mission, mission result, race switch,
// mission preview): these, and only these, carry the player's own key.
function getAiApiJsonHeaders() {
  return { ...getApiJsonHeaders(), ...getByokRequestHeaders() };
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

  // The server's owners are this campaign's real start (T133/T135), so they may be shown and saved.
  if (Array.isArray(ws.nodes) && ws.nodes.length > 0) sc._layoutKnown = true;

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
    // The server may write the turn's world situation here, so the player's own key goes along.
    const res = await fetch(`/api/scenario-state?scenarioId=${encodeURIComponent(scenarioId)}`, {
      headers: { ...getAuthRequestHeaders(), ...getByokRequestHeaders() }
    });
    if (!res.ok) { await noteIfAuthUnavailable(res); return false; }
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

// T181: opening the page asked for the list twice at once (the end of syncState and the sign-in check). A call made
// while one for the same account is still on its way shares that answer instead of asking again. Only while it is
// on its way: a later call always asks anew.
let scenariosSummaryInFlight = null;

function syncServerScenariosSummary(refresh = false) {
  if (location.protocol === "file:") return Promise.resolve(false);
  const key = JSON.stringify(getAuthRequestHeaders());
  if (scenariosSummaryInFlight && scenariosSummaryInFlight.key === key) return scenariosSummaryInFlight.promise;
  const promise = fetchServerScenariosSummary(refresh).finally(() => {
    if (scenariosSummaryInFlight && scenariosSummaryInFlight.promise === promise) scenariosSummaryInFlight = null;
  });
  scenariosSummaryInFlight = { key, promise };
  return promise;
}

async function fetchServerScenariosSummary(refresh) {
  try {
    const qs = refresh ? "?full=true&refresh=true" : "?full=true";
    const res = await fetch(`/api/scenarios${qs}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) { await noteIfAuthUnavailable(res); return false; }
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.scenarios)) return false;

    // Hydrate window.SCENARIOS directly from canonical scenarios/*/scenario.json on the server!
    const canonicalList = [];
    for (const s of data.scenarios) {
      // A tournament (T144/T153) comes without a definition: its own small scenario object, its own progress.
      if (s.type === "tournament") {
        canonicalList.push(tournamentScenarioFromListEntry(s));
        if (s.completed) progressMap[s.id] = "completed";
        else if (s.hasProgress) progressMap[s.id] = true;
        else delete progressMap[s.id];
        if (s.playerRace) raceMap[s.id] = s.playerRace;
        continue;
      }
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

// --- LIVE API ---
async function syncState() {
  if (location.protocol === "file:") return;
  try {
    const res = await fetch("/api/state", { headers: getAuthRequestHeaders() });
    if (!res.ok) { await noteIfAuthUnavailable(res); return; }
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
          sendMapImage: !!data.ai.sendMapImage,
          quality: serverAiInfo.quality
        };
      }
      // Online, a signed-in account's AI missions for today (T163 5): ai.serverAi.
      // A reply without it (a guest, the local build) clears what an earlier account had.
      serverAiQuota = parseServerAiQuota(data.ai && data.ai.serverAi);
      serverLoginRequired = data.loginRequired === true;
      renderAiStatus();
      if (data.settings && serverStateMode === "local") {
        // A server that only knows the old aiThinkingLevel (or nothing) counts as low.
        serverAiInfo.quality = normalizeAiQuality(data.settings.aiQuality);
      }
      if (data.settings) {
        const merged = {
          installDir: data.settings.installDir || DEFAULT_SETTINGS.installDir,
          mapsDir: data.settings.mapsDir || DEFAULT_SETTINGS.mapsDir,
          replaysDir: data.settings.replaysDir || DEFAULT_SETTINGS.replaysDir
        };
        // The BYOK quality tier lives only in this browser (T103), so keep it. The old
        // aiThinkingLevel is not carried over.
        const keptQuality = loadSettings().aiQuality;
        if (keptQuality) merged.aiQuality = normalizeAiQuality(keptQuality);
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch {}
      }
      if (data.state) {
        if (data.state.activeHero) liveActiveHero = data.state.activeHero;
        if (Array.isArray(data.state.fallenHeroes)) liveFallenHeroes = data.state.fallenHeroes;
        if (data.state.campaignPhase) liveCampaignPhase = data.state.campaignPhase;
        const defaultSc = window.SCENARIOS.find(s => s.id === DEFAULT_SCENARIO_ID);
        if (defaultSc && data.state.currentMission?.file) {
          const curFile = data.state.currentMission.file.replace(/^output[\\/]/, "");
          const fp = defaultSc.nodes.find(n => n.flashpoint);
          if (fp) fp.file = curFile;
          // Only while that scenario is open: another scenario's help names its own folder.
          if (activeScenarioId === defaultSc.id) {
            updateHowToPlayTooltip(getScenarioDeployFolder(defaultSc), data.state.currentMission.fileName || curFile.split(/[\\/]/).pop());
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
      toast(serverReplyErrorText(res, data, t("toast_server_fail")));
      return;
    }
    debugWinRecorded = true;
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
  if (!res.ok) {
    // The sign-in service could not be reached (T114): say so rather than "HTTP 503".
    let data = null;
    try { data = await res.json(); } catch {}
    if (isAuthUnavailableReply(res, data)) throw new Error(t("auth_unavailable_text"));
    throw new Error(`HTTP ${res.status}`);
  }
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}
