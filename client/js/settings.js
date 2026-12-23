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

// --- AI THINKING LEVEL (T071) ---
// How long the AI thinks before it writes a mission (server T062): only Gemini uses it. The local
// server keeps it in its settings (aiThinkingLevel); a player's own key (BYOK) sends it as X-AI-Thinking.
// The online server's own AI uses SERVER_AI_THINKING, so the choice is shown only with a local server.
const AI_THINKING_LEVELS = ["none", "low", "medium", "high"];
const DEFAULT_AI_THINKING = "medium";
const DEFAULT_AI_MODEL = "gemini-4-helium";

function normalizeAiThinkingLevel(raw) {
  const v = String(raw || "").trim().toLowerCase();
  return AI_THINKING_LEVELS.includes(v) ? v : DEFAULT_AI_THINKING;
}

// Adds X-AI-Thinking to a request that carries the player's own key; any other request is left alone.
function withByokThinkingHeader(headers) {
  if (!headers || !headers["X-AI-Provider"]) return headers;
  return { ...headers, "X-AI-Thinking": normalizeAiThinkingLevel(loadSettings().aiThinkingLevel) };
}

function syncAiThinkingField() {
  const field = document.getElementById("fieldAiThinking");
  if (!field) return;
  const show = getServerModeNow() === "local";
  field.hidden = !show;
  if (!show) return;
  const modelEl = document.getElementById("aiThinkingModel");
  if (modelEl) modelEl.textContent = t("settings_ai_model", { model: serverAiInfo.model || DEFAULT_AI_MODEL });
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
  const cfgThinking = document.getElementById("cfgAiThinking");
  if (cfgThinking) cfgThinking.value = normalizeAiThinkingLevel(serverAiInfo.thinkingLevel || cfg.aiThinkingLevel);
  syncAiThinkingField();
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
