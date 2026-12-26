// Settings: loading them, the settings dialog, resetting a scenario completely.
// Part of the client split from app.js (T066); all page scripts share one global scope.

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

// --- AI QUALITY (T103; three tiers since T164, server T163) ---
// none ("없음") = no AI, the built-in scripts.
// low ("낮음", default) = the light model only. Online the server provides it: a few AI missions a day
//   for each account (ai.serverAi); with the local build the key from its settings.
// high ("높음") = the light model for the world situation and previews, the advanced model for mission
//   briefings, with the player's own key: online without one the server makes it low (T163 1); the local
//   build also uses the key from its settings.
// The local server keeps the tier in its settings (aiQuality). Online it stays in this browser and goes
// with each AI request as X-AI-Quality; the player's key goes along only with high (getByokRequestHeaders),
// online and locally (T171). Anything else, an old saved aiThinkingLevel alone included, is low.
// The screen names no model (T171): the server and each company pick their own.
const AI_QUALITY_LEVELS = ["none", "low", "high"];
const DEFAULT_AI_QUALITY = "low";
// What the online "낮음" description says before the server has told its own number.
const DEFAULT_SERVER_AI_DAILY_LIMIT = 10;

function normalizeAiQuality(raw) {
  const v = String(raw || "").trim().toLowerCase();
  return AI_QUALITY_LEVELS.includes(v) ? v : DEFAULT_AI_QUALITY;
}

// The tier the player picked, as kept in this browser.
function getSavedAiQuality() {
  return normalizeAiQuality(loadSettings().aiQuality);
}

// The tier the next AI request asks for: online a saved "높음" without a kept key is "낮음".
function getEffectiveAiQuality() {
  const tier = getSavedAiQuality();
  if (tier === "high" && isOnlineAiKeyMode() && !getActiveAiKey()) return "low";
  return tier;
}

// Online, the player picked "없음": missions are made without AI, and the key is not sent.
function isOnlineNoAiQuality() {
  return isOnlineAiKeyMode() && getSavedAiQuality() === "none";
}

// Online, the next mission uses the server's AI and so counts against today's missions.
function isOnlineServerAiQuality() {
  return isOnlineAiKeyMode() && getEffectiveAiQuality() === "low";
}

// Adds X-AI-Quality: high to a request that carries the player's own key (only "높음" sends it, and the
// connection check); any other request is left alone.
function withByokQualityHeader(headers) {
  if (!headers || !headers["X-AI-Provider"]) return headers;
  return { ...headers, "X-AI-Quality": "high" };
}

// Shows the field with a local server, and online to a signed-in account (T108, T131), with the
// selected tier's description under it (the same words locally, T171; online "낮음" adds today's number),
// and the key section under it with "높음".
function syncAiQualityField() {
  const field = document.getElementById("fieldAiQuality");
  if (!field) return;
  const local = getServerModeNow() === "local";
  const online = !local && isAiKeySectionAvailable();
  const show = local || online;
  field.hidden = !show;
  if (show) {
    const sel = document.getElementById("cfgAiQuality");
    const tier = normalizeAiQuality(sel && sel.value);
    if (sel && sel.value !== tier) sel.value = tier;
    const descEl = document.getElementById("aiQualityDesc");
    if (descEl) {
      const key = online && tier === "low" ? "ai_quality_low_desc_online" : `ai_quality_${tier}_desc`;
      const limit = serverAiQuota && serverAiQuota.dailyLimit > 0 ? serverAiQuota.dailyLimit : DEFAULT_SERVER_AI_DAILY_LIMIT;
      descEl.textContent = t(key, { limit });
    }
  }
  syncByokVisibility();
}

// The player picked a tier in the dialog: "높음" opens the key section, and leads to it without a key.
function onAiQualityPicked() {
  syncAiQualityField();
  const sel = document.getElementById("cfgAiQuality");
  if (sel && normalizeAiQuality(sel.value) === "high" && !byokFormHasKey() && !hasLocalSettingsAiKey()) {
    focusByokKeyField();
  }
}

// "높음" cannot be saved without a key (one typed here, or locally one in the local settings): false (and a
// note in the key section) then.
function checkAiQualityNeedsKey() {
  const field = document.getElementById("fieldAiQuality");
  const sel = document.getElementById("cfgAiQuality");
  if (!field || field.hidden || !sel || !isAiKeySectionAvailable()) return true;
  if (normalizeAiQuality(sel.value) !== "high" || byokFormHasKey() || hasLocalSettingsAiKey()) return true;
  setByokCheckResult(t("ai_quality_high_needs_key"), "error");
  focusByokKeyField();
  return false;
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
  const cfgQuality = document.getElementById("cfgAiQuality");
  // Online a kept "높음" whose key is gone shows as what it makes now, "낮음".
  if (cfgQuality) cfgQuality.value = serverAiInfo.quality ? normalizeAiQuality(serverAiInfo.quality) : getEffectiveAiQuality();
  syncByokField();
  syncAiQualityField();
  document.getElementById("modalSettings").hidden = false;
}

async function resetScenarioCompletely(sc, openIntroAfter = false) {
  if (!sc) return;
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/reset-campaign", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ scenarioId: sc.id })
      });
      // T195: the server is still busy with this player's previous request and reset nothing (409, T194):
      // keep this browser's progress too, say so in one line, and let the player try again.
      let data = null;
      if (res && res.status === 409) { try { data = await res.json(); } catch {} }
      if (noteRequestInProgress(res, data)) return;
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
  forgetTournament(sc.id);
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
