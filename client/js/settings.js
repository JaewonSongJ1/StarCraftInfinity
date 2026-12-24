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

// --- AI QUALITY (T103; two tiers since T131) ---
// high (default) = an AI model makes the mission: the light model for the world situation and previews,
// the advanced model for mission briefings. none ("낮음" on screen) = no AI, the built-in scripts.
// The old middle tier "low" (light model only) is read as high (T131, server T132 does the same).
// The local server keeps it in its settings (aiQuality). Online it stays in this browser: high sends
// nothing extra (a kept key goes with X-AI-Quality: high), none sends X-AI-Quality: none alone, so the
// server calls no AI and spends no high-performance AI mission trial (builtin_quality_none).
// An old saved aiThinkingLevel alone counts as high.
const AI_QUALITY_LEVELS = ["none", "high"];
const DEFAULT_AI_QUALITY = "high";
// Model names shown in the local descriptions only; the server's table decides the real calls.
const AI_QUALITY_MODELS = { light: "gemini-3.5-flash-lite", advanced: "gemini-4-helium" };

function normalizeAiQuality(raw) {
  const v = String(raw || "").trim().toLowerCase();
  return AI_QUALITY_LEVELS.includes(v) ? v : DEFAULT_AI_QUALITY;
}

// The tier the player picked, as kept in this browser.
function getSavedAiQuality() {
  return normalizeAiQuality(loadSettings().aiQuality);
}

// Online, the player picked "낮음": missions are made without AI, and the key is not sent.
function isOnlineNoAiQuality() {
  return isAiKeyModeAvailable() && getSavedAiQuality() === "none";
}

// Adds X-AI-Quality to a request that carries the player's own key; any other request is left alone.
// A request with the key always asks for high: with "낮음" the key is not sent at all (getByokRequestHeaders).
function withByokQualityHeader(headers) {
  if (!headers || !headers["X-AI-Provider"]) return headers;
  return { ...headers, "X-AI-Quality": DEFAULT_AI_QUALITY };
}

// Shows the field with a local server, and online to a signed-in account (T108, T131), with the
// selected tier's description under it. Online the descriptions name no model, since the server and
// each company pick their own, and say what the choice means for the trial and the player's key.
function syncAiQualityField() {
  const field = document.getElementById("fieldAiQuality");
  if (!field) return;
  const local = getServerModeNow() === "local";
  const online = !local && isAiKeySectionAvailable();
  const show = local || online;
  field.hidden = !show;
  if (!show) return;
  const sel = document.getElementById("cfgAiQuality");
  const tier = normalizeAiQuality(sel && sel.value);
  if (sel && sel.value !== tier) sel.value = tier;
  const descEl = document.getElementById("aiQualityDesc");
  if (descEl) {
    let key = `ai_quality_${tier}_desc`;
    if (online) key += tier === "high" ? (getActiveAiKey() ? "_byok" : "_trial") : "_online";
    descEl.textContent = t(key, AI_QUALITY_MODELS);
  }
  const hintLocal = document.getElementById("aiQualityHintLocal");
  if (hintLocal) hintLocal.hidden = online;
  const hintOnline = document.getElementById("aiQualityHintOnline");
  if (hintOnline) hintOnline.hidden = !online;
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
  if (cfgQuality) cfgQuality.value = normalizeAiQuality(serverAiInfo.quality || cfg.aiQuality);
  syncByokField();
  syncAiQualityField();
  document.getElementById("modalSettings").hidden = false;
}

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
