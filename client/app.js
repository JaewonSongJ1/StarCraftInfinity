// StarCraft Infinity — Complete User Flow Client
// Splash -> Main Menu -> Scenario Select (+ Save Detection Modal) -> Intro -> War Room (Left Sidebar: Map / Heroes)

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
