// Shared state kept in this browser: the open screen and scenario, campaign settings, progress,
// races, saved map states, scenario deploy folders; getScenario / getFaction.
// Part of the client split from app.js (T066); all page scripts share one global scope.

// The scenario the server falls back to (ScenarioRepository.DefaultScenarioId): its legacy /api/state
// answer is about this one, and a first visit shows its Continue dialog.
const DEFAULT_SCENARIO_ID = "taros_iv";

let activeScreen = "splash";
let activeScenarioId = window.SCENARIOS[0].id;
let activeWrTab = "map";
let selectedNodeId = null;

// --- SCENARIO MAPS SUB-FOLDER (T031) ---
// Each scenario has its own Maps sub-folder (SCInfinity_TarosIV …, T030). The server's value wins;
// before it has answered, the same rule is worked out here (LocalFolderBridge.scenarioDeployFolder).
const serverDeployFolders = {};

function rememberDeployFolder(scenarioId, folder) {
  const clean = window.LocalFolderBridge ? window.LocalFolderBridge.safeFolderName(folder) : String(folder || "");
  if (scenarioId && clean) serverDeployFolders[scenarioId] = clean;
}

function getScenarioDeployFolder(scOrId) {
  const id = typeof scOrId === "string" ? scOrId : (scOrId && scOrId.id) || "";
  if (serverDeployFolders[id]) return serverDeployFolders[id];
  const sc = typeof scOrId === "object" && scOrId ? scOrId : (window.SCENARIOS || []).find(s => s.id === id);
  if (window.LocalFolderBridge) return window.LocalFolderBridge.scenarioDeployFolder(id, sc && sc.deployFolder);
  return (sc && sc.deployFolder) || id;
}

let howToPlayArgs = null;

function updateHowToPlayTooltip(folder, file) {
  howToPlayArgs = { folder, file };
  const el = document.getElementById("howToPlayTooltip");
  if (!el) return;
  const text = t("how_to_play_tip", {
    folder: folder || getScenarioDeployFolder(activeScenarioId),
    file: file || "EP01_Terran_Annihilation.scx"
  });
  // A mission with a victory code says where the code comes from (T193).
  const withCode = typeof victoryCodeNeeded === "function" && victoryCodeNeeded();
  el.textContent = withCode ? `${text} ${t("how_to_play_code")}` : text;
}

function refreshHowToPlayTooltip() {
  if (howToPlayArgs) updateHowToPlayTooltip(howToPlayArgs.folder, howToPlayArgs.file);
}

// Tracks campaign mission target & completed count per scenario
const CAMPAIGN_CFG_KEY = "sc_infinity_campaign_cfg_v1";

function loadCampaignCfgMap() {
  try {
    const raw = localStorage.getItem(CAMPAIGN_CFG_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveCampaignCfgMap(map) {
  try {
    localStorage.setItem(CAMPAIGN_CFG_KEY, JSON.stringify(map));
  } catch {}
}

let campaignCfgMap = loadCampaignCfgMap();

function getScenarioCfg(sc) {
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = campaignCfgMap[sc.id];
  if (cur) {
    let limit = String(cur.limit || opts[0]);
    // A scenario that lists its own choices (e.g. Valkarion: only "infinite") ignores an old saved
    // value that is no longer one of them. Fixed scenarios store their mission total, so skip them.
    if (sc.kind !== "fixed" && Array.isArray(sc.missionCountOptions) && !sc.missionCountOptions.some(o => String(o) === limit)) {
      limit = String(opts[0]);
    }
    return { limit, completed: cur.completed || 0, enableVoice: !!cur.enableVoice };
  }
  return { limit: String(opts[0]), completed: 0, enableVoice: false };
}

// True when the scenario offers exactly one mission-count choice, so there is nothing to pick.
function isMissionCountLocked(sc) {
  return Array.isArray(sc.missionCountOptions) && sc.missionCountOptions.length === 1;
}

function formatMissionOption(val) {
  return val === "infinite" ? t("mc_option_inf") : t("mc_option_n", { n: val });
}

function updateMissionCountHint(val) {
  const el = document.getElementById("missionCountHint");
  if (!el) return;
  if (val === "infinite") {
    el.textContent = t("mc_hint_inf");
    el.style.display = "";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function renderMissionCountSelect(sc) {
  const sel = document.getElementById("missionCountSelect");
  if (!sel) return;
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = getScenarioCfg(sc).limit;
  sel.innerHTML = opts.map(v => {
    const sv = String(v);
    return `<option value="${sv}" ${sv === String(cur) ? "selected" : ""}>${formatMissionOption(v)}</option>`;
  }).join("");
  const locked = isMissionCountLocked(sc);
  sel.disabled = locked;
  sel.classList.toggle("is-locked", locked);
  const label = document.querySelector('label[for="missionCountSelect"]');
  if (label) {
    // Swap the i18n key too, so a later language switch keeps the right sentence.
    label.dataset.i18n = locked ? "mission_count_locked_label" : "mission_count_label";
    label.textContent = t(label.dataset.i18n);
  }
  updateMissionCountHint(sel.value);
}

const INFINITE_SECTOR_SIZE = 20;

function isScenarioCompleted(sc) {
  if (!sc) return false;
  if (progressMap[sc.id] === "completed") return true;
  if (!progressMap[sc.id]) return false;
  const cfg = getScenarioCfg(sc);
  return cfg.limit !== "infinite" && (cfg.completed || 0) >= Number(cfg.limit || 10);
}

// The campaign is won for good (T034): the server says the ending was reached, or the scenario is
// marked completed here (all missions of a limited campaign won). No city is left to pick then.
function isConquestComplete(sc) {
  if (!sc) return false;
  if (getServerScenarioBundle(sc.id)?.worldState?.endingReached) return true;
  return isScenarioCompleted(sc);
}

// Victories so far: the server's count when it has one, else this browser's.
function getScenarioWinCount(sc) {
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  return Number(ws?.completedMissions ?? getScenarioCfg(sc).completed ?? 0) || 0;
}

// A faction that enters later through a scenario event (historicalEvents[].arrivals) and whose event
// has not fired yet: it holds nothing because it has not arrived, not because it was wiped out (T079).
function isFactionAwaitingArrival(sc, factionId) {
  const fired = sc && sc._triggeredEvents;
  return ((sc && sc.historicalEvents) || []).some(ev =>
    (ev.arrivals || []).some(a => a && a.factionId === factionId) && !(fired && fired.has(ev.id)));
}

// Fills an ending text from the scenario data (T069; docs/SCENARIO_GUIDE.md, raceStorylines): {planet} is
// the server's current planet, else planetName; {continent} the current continent, else continents[0];
// {faction} the player faction's name; {sector} the sector's name. A text that names a value nobody knows
// counts as missing.
function fillEndingText(text, vars) {
  if (!text) return "";
  let missing = false;
  const out = String(text).replace(/\{(planet|continent|faction|sector)\}/g, (m, k) => {
    if (!vars[k]) missing = true;
    return vars[k] || "";
  });
  return missing ? "" : out;
}

// English names for a planet and continent the server names in Korean (T076 data, T078): the planet's
// sectorPlanets[] entry (nameEn, continentsEn), else the scenario's planetNameEn / continentsEn. A
// continent is matched by its place in the Korean list. A name with no English form comes back "".
function getPlaceNamesEn(sc, planet, continent) {
  const p = (sc.sectorPlanets || []).find(x => x && x.name === planet);
  const planetEn = p ? p.nameEn : (planet === sc.planetName ? sc.planetNameEn : "");
  const ko = (p ? p.continents : sc.continents) || [];
  const enNames = (p ? p.continentsEn : sc.continentsEn) || [];
  const i = ko.indexOf(continent);
  return { planet: planetEn || "", continent: i >= 0 ? (enNames[i] || "") : "" };
}

// The ending banner: raceStorylines[race].endingTitle / endingDesc (endingTitleEn / endingDescEn in
// English), else "{scenario} 정복 완료" without a description. No scenario ids in code (T069).
function getScenarioEndingInfo(sc) {
  const race = getScenarioRace(sc);
  const fac = getScenarioFactionForRace(sc, race);
  const cfg = getScenarioCfg(sc);
  // The banner counts the same victories as the conquest panel (T042); the goal only when none are known.
  const target = getScenarioWinCount(sc) || (cfg.limit === "infinite" ? (cfg.completed || 0) : Number(cfg.limit || 10));
  const en = currentLang === "en";
  const storylines = sc.raceStorylines || {};
  const slKey = Object.keys(storylines).find(k => k.toLowerCase() === String(race).toLowerCase());
  const sl = slKey ? storylines[slKey] : null;
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  const planet = ws?.currentPlanetName || sc.planetName || "";
  const continent = ws?.currentContinentName || (Array.isArray(sc.continents) ? sc.continents[0] : "") || "";
  // In English every name comes from an English field (T078): one without it leaves the text unused
  // rather than showing a Korean name.
  const vars = en
    ? { ...getPlaceNamesEn(sc, planet, continent), faction: (fac && fac.nameEn) || "", sector: sc.sectorNameEn || "" }
    : { planet, continent, faction: (fac && fac.name) || "", sector: sc.sectorName || "" };
  const headline = fillEndingText(sl && (en ? sl.endingTitleEn : sl.endingTitle), vars)
    || (en ? `${sc.nameEn || sc.name} Conquered!` : `${sc.name} 정복 완료`);
  const desc = fillEndingText(sl && (en ? sl.endingDescEn : sl.endingDesc), vars);
  const head = `${headline} (${t("ending_missions_won", { n: target })})`;
  return { headline, desc, fullBanner: desc ? `${head}\n${desc}` : head };
}

function renderMissionProgress(sc) {
  const el = document.getElementById("wrMissionProgress");
  if (!el) return;
  const cfg = getScenarioCfg(sc);
  const done = cfg.completed || 0;
  const year = getScenarioCampaignYear(sc);
  const yearPrefix = year ? `서기 ${year}년 · ` : "";
  const bundle = getServerScenarioBundle(sc.id);
  const planetName = bundle?.worldState?.currentPlanetName || sc.planetName || "";
  const contName = bundle?.worldState?.currentContinentName || (Array.isArray(sc.continents) && sc.continents[0]) || "";
  const contPrefix = contName ? `${planetName ? `${planetName} · ` : ""}${contName} · ` : "";
  if (cfg.limit === "infinite") {
    const sector = Math.floor(done / INFINITE_SECTOR_SIZE) + 1;
    const inSector = done % INFINITE_SECTOR_SIZE;
    el.textContent = contName
      ? `${planetName} · ${contName} (${inSector}/${INFINITE_SECTOR_SIZE} · 누적 ${done}승)`
      : `${yearPrefix}전장 #${sector} · ${inSector} / ${INFINITE_SECTOR_SIZE} (누적 ${done}승)`;
  } else {
    const target = Number(cfg.limit) || 10;
    const baseText = done >= target
      ? `${getScenarioEndingInfo(sc).headline} (${done} / ${target})`
      : t("progress_n", { done, target });
    el.textContent = `${yearPrefix}${contPrefix}${baseText}`;
  }
}

const MAP_STATE_KEY = "sc_infinity_map_state_v1";

// T133/T135: a scenario whose startLayout.vary is true gets its start territory from the server on each
// new campaign. Until this page has that layout (from the server, or a copy saved after it), the
// scenario file's own owners are only a placeholder and are not shown, sent or saved as if they were real.
// The local file page has no server to pick one, so it keeps the written layout.
function isVaryingStart(sc) {
  return !!(sc && sc.kind !== "fixed" && sc.startLayout && sc.startLayout.vary === true) && location.protocol !== "file:";
}

// True when the owners now in sc.nodes are this campaign's real ones (always true without vary).
function isStartLayoutKnown(sc) {
  return !isVaryingStart(sc) || sc._layoutKnown === true;
}

function saveScenarioMapState(sc) {
  if (!sc) return;
  if (!isStartLayoutKnown(sc)) return; // a placeholder layout is never kept
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[sc.id] = {
      territoryMap: sc.territoryMap ? { ...sc.territoryMap } : null,
      nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint, lossReason: n.lossReason || null }))
    };
    localStorage.setItem(MAP_STATE_KEY, JSON.stringify(all));
  } catch {}
}

function clearSavedScenarioMapState(scId) {
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    if (!raw) return;
    const all = JSON.parse(raw);
    delete all[scId];
    localStorage.setItem(MAP_STATE_KEY, JSON.stringify(all));
  } catch {}
}

function restoreSavedScenarioMapStates() {
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    if (!raw) return;
    const all = JSON.parse(raw);
    (window.SCENARIOS || []).forEach(sc => {
      const saved = all[sc.id];
      if (!saved) return;
      sc._layoutKnown = true;
      if (saved.territoryMap) sc.territoryMap = { ...saved.territoryMap };
      if (Array.isArray(saved.nodes)) {
        const byId = new Map(saved.nodes.map(n => [n.id, n]));
        (sc.nodes || []).forEach(n => {
          const s = byId.get(n.id);
          if (s) {
            n.owner = s.owner;
            n.flashpoint = !!s.flashpoint;
            if (s.lossReason) n.lossReason = s.lossReason;
            else delete n.lossReason;
          }
        });
      }
    });
  } catch {}
}

// Snapshot initial scenario maps so "처음부터" resets territory & nodes completely
const INITIAL_SCENARIO_SNAPSHOTS = {};
(window.SCENARIOS || []).forEach(sc => {
  INITIAL_SCENARIO_SNAPSHOTS[sc.id] = {
    territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
    nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint }))
  };
});

function resetScenarioMapData(sc, raceOverride) {
  useBaseScenarioMap(sc); // back to the scenario's own map if a continent map was drawn (T049)
  sc._layoutKnown = false; // the written layout again: a placeholder for a varying start (T135)
  const snap = INITIAL_SCENARIO_SNAPSHOTS[sc.id];
  if (!snap) return;
  if (snap.territoryMap) sc.territoryMap = JSON.parse(JSON.stringify(snap.territoryMap));
  (sc.nodes || []).forEach(n => {
    const sn = snap.nodes.find(x => x.id === n.id);
    if (sn) {
      n.owner = sn.owner;
      n.flashpoint = sn.flashpoint;
      delete n.lossReason;
    }
  });

  // Apply race-specific initial layout when configured (e.g., Earth Invasion: Zerg tiny foothold vs Terran/Protoss counterattack)
  const targetRace = raceOverride || getScenarioRace(sc);
  const raceLayout = sc.initialLayoutsByRace && sc.initialLayoutsByRace[targetRace];
  if (raceLayout && raceLayout.nodeOwners) {
    (sc.nodes || []).forEach(n => {
      if (raceLayout.nodeOwners[n.id]) {
        n.owner = raceLayout.nodeOwners[n.id];
      }
      n.flashpoint = raceLayout.flashpointId ? (n.id === raceLayout.flashpointId) : false;
      delete n.lossReason;
    });
    const playerFac = getScenarioFactionForRace(sc, targetRace);
    if (window.TerritoryEngine?.StrategicGraph && playerFac) {
      new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(playerFac.id);
    }
  }

  liveActiveHero = null;
  liveFallenHeroes = [];
  liveCampaignPhase = "ready_to_play";
  selectedNodeId = null;
  delete sc._triggeredEvents;
  delete sc._arrivalGrace;
}

function getPlayerFactionId(sc) {
  const race = getScenarioRace(sc);
  const matched = (sc.factions || []).find(f => String(f.race).toLowerCase() === String(race).toLowerCase());
  return matched ? matched.id : sc.playerFactionId;
}

function getGraph(sc) {
  return new window.TerritoryEngine.StrategicGraph(sc);
}

function getBorderCityPool(sc, factionId) {
  return getGraph(sc).getBorderEnemies(factionId);
}

function pickRandomBorderCity(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const pool = getBorderCityPool(sc, playerFaction);
  sc.nodes.forEach(n => { n.flashpoint = false; });
  if (pool.length === 0) return null;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  chosen.flashpoint = true;
  selectedNodeId = chosen.id;
  return chosen;
}

function getSelectableNodeIds(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const cfg = getScenarioCfg(sc);
  const completed = cfg.completed || 0;
  const pool = getBorderCityPool(sc, playerFaction);

  // During gameplay ("ready_to_play"), lock selection to the single active mission city!
  if (!(liveCampaignPhase === "needs_next_mission" && completed >= 1)) {
    const active = (sc.nodes || []).find(n => (n.id === selectedNodeId || n.flashpoint) && n.owner !== playerFaction) || pool[0];
    return active ? new Set([active.id]) : new Set();
  }

  // If the Server Turn Director generated MissionOffers for this turn, expose those exact candidate cities!
  const bundle = getServerScenarioBundle(sc.id);
  const offers = bundle?.turnPlan?.missionOffers;
  if (Array.isArray(offers) && offers.length > 0) {
    const validIds = offers
      .map(o => o.nodeId)
      .filter(id => (sc.nodes || []).some(n => n.id === id && n.owner !== playerFaction));
    if (validIds.length > 0) return new Set(validIds);
  }

  // Right after "전장 상황 업데이트" (offline fallback): up to 4 selectable frontier cities
  const deep = (sc.nodes || []).find(n => n.isDeepStrike && n.owner !== playerFaction);
  const preferred = pool.filter(n => n.id === selectedNodeId || n.flashpoint);
  const others = pool.filter(n => n.id !== selectedNodeId && !n.flashpoint);
  const ordered = [...preferred, ...others];

  const maxNormal = deep ? 3 : 4;
  const chosen = ordered.slice(0, maxNormal).map(n => n.id);
  if (deep && !chosen.includes(deep.id)) chosen.push(deep.id);
  return new Set(chosen);
}

function applyTerritoryShift(sc, serverEvent, isEnding = false, completedCount = null, targetLimit = null) {
  const playerFaction = getPlayerFactionId(sc);
  const playerFactionObj = getFaction(sc, playerFaction);
  const g = getGraph(sc);
  const result = g.resolveVictory({
    playerFactionId: playerFaction,
    playerRace: playerFactionObj?.race || "",
    selectedNodeId,
    serverEvent,
    isEnding,
    completedCount,
    targetLimit,
    getFaction
  });
  if (result.nextSelectedId) {
    selectedNodeId = result.nextSelectedId;
  }
  return result.message;
}

// Tracks chosen player race per scenario
const RACE_KEY = "sc_infinity_race_v1";

function loadRaceMap() {
  try {
    const raw = localStorage.getItem(RACE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveRaceMap(map) {
  try {
    localStorage.setItem(RACE_KEY, JSON.stringify(map));
  } catch {}
}

let raceMap = loadRaceMap();

function getRaceIcon(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return "assets/races/terran.png";
  if (r.includes("protoss")) return "assets/races/protoss.png";
  return "assets/races/zerg.png";
}

// Race mark only for a real race; null for neutral / unknown owners (getRaceIcon would fall back to Zerg).
function getKnownRaceIcon(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran") || r.includes("protoss") || r.includes("zerg")) return getRaceIcon(r);
  return null;
}

function getRaceLabel(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return t("race_terran");
  if (r.includes("protoss")) return t("race_protoss");
  return t("race_zerg");
}

function getScenarioRace(sc) {
  if (raceMap[sc.id]) return raceMap[sc.id];
  const pf = sc.factions.find(f => f.id === sc.playerFactionId) || sc.factions[0];
  return pf ? pf.race : "Zerg";
}

let selectedIntroRace = "Zerg";

// Tracks scenarios with existing replay/progress folder (simulated locally via localStorage when offline, synced with /api/state when online)
const PROGRESS_KEY = "sc_infinity_progress_v1";

function loadProgressMap() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  // Default: the default scenario already has a replay folder/progress to showcase the Continue dialog!
  return { [DEFAULT_SCENARIO_ID]: true };
}

function saveProgressMap(map) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {}
}

let progressMap = loadProgressMap();

const getScenario = () => window.SCENARIOS.find(s => s.id === activeScenarioId) || window.SCENARIOS[0];
const getFaction = (sc, id) => sc.factions.find(f => f.id === id) || { name: id, color: "#a49894", race: "-" };
