// Scenario select, the scenario intro, entering the war room, switching race mid-campaign.
// Part of the client split from app.js (T066); all page scripts share one global scope.

function renderRacePicker(sc) {
  if (isTournamentScenario(sc)) { renderTournamentRacePicker(sc); return; }
  document.querySelectorAll("#racePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const fac = (sc.factions || []).find(f => String(f.race).toLowerCase() === r.toLowerCase());
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = fac ? fac.name : getRaceLabel(r);
    if (subEl) subEl.textContent = getRaceLabel(r);
    btn.classList.toggle("active", r === selectedIntroRace);
  });
}

// --- SCENARIO SELECT ---
// A scenario marked in its data with status "in_development" (T064) is shown but cannot be started.
// A save that already exists for it can still be continued.
function isScenarioInDevelopment(sc) {
  return !!sc && sc.status === "in_development";
}

function hasScenarioSave(sc) {
  return !!sc && (!!progressMap[sc.id] || isScenarioCompleted(sc));
}

function canStartNewScenario(sc) {
  return !!sc && !isScenarioInDevelopment(sc);
}

// The first scenario that can be opened, for when the selected one is locked.
function pickOpenableScenarioId(currentId) {
  const list = window.SCENARIOS || [];
  const cur = list.find(s => s.id === currentId);
  if (cur && (canStartNewScenario(cur) || hasScenarioSave(cur))) return currentId;
  const open = list.find(s => canStartNewScenario(s) || hasScenarioSave(s));
  return open ? open.id : currentId;
}

function renderScenarioSelect() {
  activeScenarioId = pickOpenableScenarioId(activeScenarioId);
  const list = document.getElementById("scenarioList");
  list.innerHTML = window.SCENARIOS.map(sc => {
    const completed = isScenarioCompleted(sc);
    const hasProgress = !!progressMap[sc.id];
    const inDev = isScenarioInDevelopment(sc);
    const locked = inDev && !hasScenarioSave(sc);
    const badgeClass = completed ? "completed" : (hasProgress ? "" : "draft");
    const badgeText = completed ? t("badge_completed") : (hasProgress ? t("badge_in_progress") : t("badge_new"));
    const devTag = inDev ? ` <span class="si-dev">${t("badge_in_development")}</span>` : "";
    const tip = inDev ? ` title="${String(locked ? t("scenario_in_dev_tip") : t("scenario_in_dev_tip_continue")).replace(/"/g, "&quot;")}"` : "";
    return `
      <button class="scenario-item ${sc.id === activeScenarioId ? "active" : ""}${locked ? " in-dev" : ""}" data-id="${sc.id}"${locked ? ' aria-disabled="true"' : ""}${tip}>
        <div class="si-top">
          <span>${tnEsc(sc.name)}${devTag}</span>
          ${locked ? "" : `<span class="si-badge ${badgeClass}">${badgeText}</span>`}
        </div>
      </button>
    `;
  }).join("");

  list.querySelectorAll(".scenario-item").forEach(btn => {
    btn.addEventListener("click", () => {
      const picked = window.SCENARIOS.find(s => s.id === btn.dataset.id);
      if (picked && !canStartNewScenario(picked) && !hasScenarioSave(picked)) {
        toast(t("scenario_in_dev_tip"));
        return;
      }
      activeScenarioId = btn.dataset.id;
      renderScenarioSelect();
    });
  });

  const sc = getScenario();
  const completed = isScenarioCompleted(sc);
  const hasProgress = !!progressMap[sc.id];
  const playBtn = document.getElementById("btnSelectPlay");
  if (playBtn) playBtn.disabled = !canStartNewScenario(sc) && !hasScenarioSave(sc);
  if (isTournamentScenario(sc)) {
    document.getElementById("scenarioPreview").innerHTML = renderTournamentSelectPreview(sc);
    const tResetBtn = document.getElementById("btnSelectReset");
    if (tResetBtn) tResetBtn.disabled = !(hasProgress || completed);
    return;
  }
  const isFixed = sc.kind === "fixed";
  // A scenario's own preview picture (e.g. Valkarion's planets) wins over the drawn territory map.
  const thumbSvg = sc.previewImage
    ? `<img class="preview-map-thumb preview-map-img" src="${String(sc.previewImage).replace(/"/g, "&quot;")}" alt="" />`
    : buildScenarioMapThumbSvg(sc);
  const statusColor = completed ? "#facc15" : (hasProgress ? "var(--sc-green)" : "var(--muted)");
  const statusText = completed ? t("meta_completed") : (hasProgress ? t("meta_saved") : t("meta_unstarted"));

  document.getElementById("scenarioPreview").innerHTML = `
    <div class="prev-head-row">
      <div>
        <div class="prev-arc">${sc.arc}</div>
        <div class="prev-title">${sc.name}</div>
      </div>
      <div class="prev-map-thumb-wrap">${thumbSvg}</div>
    </div>
    <p class="prev-desc">${sc.description}</p>
    <div class="prev-meta">
      <div class="prev-chip">
        <div class="k">${t("meta_factions")}</div>
        <div class="v">${t("meta_factions_val", { n: sc.factions.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_heroes")}</div>
        <div class="v">${t("meta_heroes_val", { n: sc.heroes.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_progress")}</div>
        <div class="v" style="color:${statusColor}">${statusText}</div>
      </div>
    </div>
    <div class="prev-kind">${t("meta_kind")}: ${isFixed ? t("kind_fixed_full") : t("kind_generative_full")}</div>
    ${isStartLayoutKnown(sc) ? "" : `<div class="prev-start-note">${t("start_layout_varies")}</div>`}
  `;

  const resetBtn = document.getElementById("btnSelectReset");
  if (resetBtn) {
    resetBtn.disabled = !(hasProgress || completed);
  }
}

function onSelectPlay() {
  const sc = getScenario();
  const completed = isScenarioCompleted(sc);
  if (completed || progressMap[sc.id]) {
    const titleEl = document.getElementById("continueModalTitle");
    const textEl = document.getElementById("continueModalText");
    if (titleEl) titleEl.textContent = completed ? t("completed_title") : t("continue_title");
    if (textEl) textEl.textContent = completed ? t("completed_text") : t("continue_text");
    // Starting over is a new start, so it is not offered for a scenario in development.
    const restartBtn = document.getElementById("btnContinueRestart");
    if (restartBtn) restartBtn.hidden = !canStartNewScenario(sc);
    document.getElementById("modalContinue").hidden = false;
  } else if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
  } else {
    openScenarioIntro(sc);
  }
}

function openScenarioIntro(sc) {
  if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  document.getElementById("introArc").textContent = sc.arc;
  document.getElementById("introTitle").textContent = sc.name;
  document.getElementById("introDesc").textContent = sc.description;
  if (isTournamentScenario(sc)) {
    const tNote = document.getElementById("introStartNote");
    if (tNote) tNote.hidden = true;
    const tRaceWrap = document.querySelector(".race-picker-wrap");
    if (tRaceWrap) tRaceWrap.hidden = false;
    const playable = sc.playableRaces && sc.playableRaces.length ? sc.playableRaces : ["Terran", "Zerg", "Protoss"];
    const cur = getScenarioRace(sc);
    selectedIntroRace = playable.includes(cur) ? cur : playable[0];
    setIntroTournamentMode(sc);
    showScreen("intro");
    return;
  }
  setIntroTournamentMode(sc);
  // A varying start (T135): no layout is promised before the server picks it.
  const startNote = document.getElementById("introStartNote");
  if (startNote) {
    startNote.hidden = !isVaryingStart(sc);
    startNote.textContent = t("start_layout_varies");
  }
  const isFixed = sc.kind === "fixed";
  const raceWrap = document.querySelector(".race-picker-wrap");
  const mcWrap = document.querySelector(".mission-count-wrap");
  if (raceWrap) raceWrap.hidden = isFixed;
  if (mcWrap) mcWrap.hidden = isFixed;
  if (!isFixed) {
    selectedIntroRace = getScenarioRace(sc);
    renderRacePicker(sc);
    renderMissionCountSelect(sc);
    const iv = document.getElementById("chkIntroVoice");
    if (iv) iv.checked = !!getScenarioCfg(sc).enableVoice;
  }
  showScreen("intro");
}

function getScenarioFactionForRace(sc, race) {
  const r = String(race || "").toLowerCase();
  return (sc.factions || []).find(f => String(f.race || "").toLowerCase() === r) || sc.factions?.[0] || { id: "", name: getRaceLabel(race), race };
}

function updateWrHeaderFactionUi(sc) {
  const pRace = getScenarioRace(sc);
  const fac = getScenarioFactionForRace(sc, pRace);
  const raceEl = document.getElementById("wrPlayerRace");
  if (raceEl) {
    raceEl.innerHTML = `<img src="${getRaceIcon(pRace)}" alt="${pRace}" /><span>${fac.name}</span>`;
  }
  const switchBtn = document.getElementById("btnWrSwitchRace");
  if (switchBtn) {
    switchBtn.hidden = sc.kind === "fixed";
    switchBtn.disabled = isScenarioCompleted(sc) || liveCampaignPhase === "ending";
  }
}

async function enterWarRoom() {
  const sc = getScenario();
  if (isTournamentScenario(sc)) { await enterTournamentRoom(sc); return; }
  // A campaign whose varying start this page has not seen yet (another browser, cleared storage):
  // the server's layout comes first, so the written placeholder is never drawn (T135).
  if (!isStartLayoutKnown(sc) && progressMap[sc.id]) {
    showBusyOverlay(t("start_layout_loading_title"), t("start_layout_loading_text"));
    try { await fetchServerScenarioState(sc.id); } finally { hideBusyOverlay(); }
    if (activeScenarioId !== sc.id) return;
  }
  const fp = sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  selectedNodeId = fp ? fp.id : null;
  resetMapZoom();
  document.getElementById("wrScenarioTitle").textContent = sc.name;
  // Name this scenario's own Maps folder (T031), not the one of the scenario opened before.
  const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
  updateHowToPlayTooltip(getScenarioDeployFolder(sc), curMission && curMission.fileName);
  if (isScenarioCompleted(sc)) {
    liveCampaignPhase = "ending";
    const endInfo = getScenarioEndingInfo(sc);
    const bannerEl = document.getElementById("missionBannerText");
    if (bannerEl) bannerEl.textContent = endInfo.fullBanner;
  } else if (liveCampaignPhase === "ending") {
    liveCampaignPhase = "ready_to_play";
  }
  updateWrHeaderFactionUi(sc);
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  renderWarRoom(sc);
  showScreen("warroom");
  // Pull authoritative server state (worldState, diplomacy, choices, chronicle, turnPlan)
  fetchServerScenarioState(sc.id).then(applied => {
    // T195: the screen change above runs a short animation (showScreen's timer); an answer that comes back before it
    // ends is drawn too, or the buttons would keep the phase the page had before (e.g. after a reload while the
    // server was still making the mission).
    if (applied && (activeScreen === "warroom" || screenAnimTimer) && activeScenarioId === sc.id) {
      updateWrHeaderFactionUi(sc);
      renderWarRoom(sc);
    }
  });
}

// --- MID-CAMPAIGN PLAYABLE RACE SWITCHING ---
let pendingSwitchRace = "Zerg";

function updateSwitchMissionCountHint(val) {
  const hint = document.getElementById("switchMissionCountHint");
  if (!hint) return;
  hint.textContent = val === "infinite" ? t("mc_hint_inf") : t("mc_hint_n", { n: val });
}

function renderSwitchRacePanel(sc) {
  const curRace = getScenarioRace(sc);
  if (pendingSwitchRace === curRace) {
    pendingSwitchRace = ["Terran", "Zerg", "Protoss"].find(r => r !== curRace) || "Zerg";
  }

  document.querySelectorAll("#switchRacePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const isCurrent = r === curRace;
    const fac = getScenarioFactionForRace(sc, r);
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = fac ? fac.name : getRaceLabel(r);
    if (subEl) {
      subEl.innerHTML = isCurrent
        ? `${getRaceLabel(r)} <span class="race-current-tag">${t("switch_race_current_tag")}</span>`
        : getRaceLabel(r);
    }
    btn.disabled = isCurrent;
    btn.classList.toggle("is-current", isCurrent);
    btn.classList.toggle("active", !isCurrent && r === pendingSwitchRace);
  });

  const sel = document.getElementById("switchMissionCountSelect");
  if (sel) {
    const opts = sc.missionCountOptions || [5, 10, 15, 20, "infinite"];
    const cfg = getScenarioCfg(sc);
    const curVal = String(cfg.limit || opts[1] || "10");
    sel.innerHTML = opts.map(o => {
      const val = String(o);
      const label = val === "infinite" ? t("mc_option_inf") : t("mc_option_n", { n: val });
      return `<option value="${val}" ${val === curVal ? "selected" : ""}>${label}</option>`;
    }).join("");
    const locked = isMissionCountLocked(sc);
    sel.disabled = locked;
    sel.classList.toggle("is-locked", locked);
    updateSwitchMissionCountHint(sel.value);
  }
}

function openSwitchRaceView() {
  const sc = getScenario();
  if (sc.kind === "fixed" || isScenarioCompleted(sc) || liveCampaignPhase === "ending") return;
  const curRace = getScenarioRace(sc);
  pendingSwitchRace = ["Terran", "Zerg", "Protoss"].find(r => r !== curRace) || "Zerg";
  renderSwitchRacePanel(sc);
  activeWrTab = "switch-race";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-switch-race"));
  setBackdrop(getRaceBgKey(pendingSwitchRace), "dim-surface");
}

function closeSwitchRaceView() {
  const sc = getScenario();
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  setBackdrop(getRaceBgKey(getScenarioRace(sc)), "dim-warroom");
}

async function applySwitchRaceConfirmed() {
  // Switching race makes a mission too: the same sign-in and AI limit checks as the other two (T117).
  if (!ensureSignedInForOnlinePlay()) return;
  if (!(await confirmAiForNextMission())) return;
  // Check the Maps folder before anything changes, so cancelling leaves the campaign as it was.
  if (!(await ensureMissionFolderReady(document.getElementById("btnSwitchRaceApply")))) return;
  const sc = getScenario();
  const prevRace = getScenarioRace(sc);
  const newRace = pendingSwitchRace;
  const sel = document.getElementById("switchMissionCountSelect");
  const newLimit = sel ? sel.value : "10";
  const cfg = getScenarioCfg(sc);
  // T195: what this function changes before the server answers, to put back when the server changed nothing (409).
  const before = {
    race: raceMap[sc.id],
    cfg: campaignCfgMap[sc.id],
    selectedNodeId,
    nodes: (sc.nodes || []).map(n => ({ n, owner: n.owner, lossReason: n.lossReason, flashpoint: n.flashpoint }))
  };
  let revivedFactionId = null;

  // Switch active race & reset mission counter while PRESERVING current territory map!
  raceMap[sc.id] = newRace;
  saveRaceMap(raceMap);
  campaignCfgMap[sc.id] = { limit: newLimit, completed: 0, enableVoice: !!cfg.enableVoice };
  saveCampaignCfgMap(campaignCfgMap);

  const newFaction = getScenarioFactionForRace(sc, newRace);
  const ownedNodes = (sc.nodes || []).filter(n => n.owner === newFaction.id);

  // If this faction was previously wiped out, revive 1 edge stronghold as a last-stand comeback base!
  let comebackNote = "";
  if (ownedNodes.length === 0 && sc.nodes && sc.nodes.length > 0) {
    const lastStand = sc.nodes[sc.nodes.length - 1];
    revivedFactionId = lastStand.owner;
    lastStand.owner = newFaction.id;
    lastStand.lossReason = null;
    if (window.TerritoryEngine?.StrategicGraph) {
      new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(newFaction.id);
    }
    comebackNote = `${newFaction.name}의 최후 잔당이 ${lastStand.name}에서 대역전 반격을 개시합니다.`;
  } else {
    const total = (sc.nodes || []).length;
    comebackNote = `현재 ${newFaction.name} 보유 거점 ${ownedNodes.length}/${total}곳. 기존 전선 판도를 이어받아 작전을 개시합니다.`;
  }

  // Pick a compelling border target for the newly chosen faction (preferring recently contested/border enemy city)
  sc.nodes.forEach(n => { n.flashpoint = false; });
  const selectableIds = getSelectableNodeIds(sc);
  const candidates = sc.nodes.filter(n => selectableIds.has(n.id));
  const pickedTarget = candidates[0] || sc.nodes.find(n => n.owner !== newFaction.id) || sc.nodes[0];
  if (pickedTarget) {
    pickedTarget.flashpoint = true;
    selectedNodeId = pickedTarget.id;
  }

  const bCtx = pickedTarget ? getNodeBattleContext(sc, pickedTarget) : { battleType: "border_clash", enemyRace1: "", enemyRace2: "" };
  const preview = pickedTarget ? buildNodeMissionPreview(sc, pickedTarget) : null;
  const enemyOwnerFac = pickedTarget ? getFaction(sc, pickedTarget.owner) : null;
  const enemyRace1 = bCtx.enemyRace1 || (enemyOwnerFac && enemyOwnerFac.race !== newRace ? enemyOwnerFac.race : (prevRace !== newRace ? prevRace : ""));
  const battleType = bCtx.battleType || "border_clash";

  const applyBtn = document.getElementById("btnSwitchRaceApply");
  if (applyBtn) applyBtn.disabled = true;
  toast(t("toast_generating", { race: getRaceLabel(newRace) }));

  let switchRaceAiResult = null;
  if (location.protocol !== "file:") {
    showBusyOverlay("종족 전환 및 미션 생성중...", "새 지휘 세력의 전선 판도와 반격 미션을 생성하고 있습니다.");
    try {
      const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
      const res = await fetch("/api/switch-race", {
        method: "POST",
        headers: getAiApiJsonHeaders(),
        body: JSON.stringify({
          scenarioId: sc.id,
          race: newRace,
          previousRace: prevRace,
          missionLimit: newLimit,
          nodeName: pickedTarget ? pickedTarget.name : "핵심 전선 거점",
          battleType,
          enemyRace1,
          enemyRace2: bCtx.enemyRace2 || "",
          missionArchetype: preview ? preview.archetypeId : "counteroffensive",
          missionArchetypeLabel: preview ? preview.archetypeLabel : "전선 역습 공세",
          regionLore: preview ? preview.regionLore : "",
          missionOverview: preview ? preview.missionOverview : comebackNote,
          enableVoice: !!cfg.enableVoice,
          contextNote: comebackNote,
          mapImageBase64
        })
      });
      const data = await res.json();
      if (data && data.perf) console.info("[StarCraft Infinity PERF] start-campaign", data.perf);
      if (res.ok && data.ok) {
        applyServerScenarioState(sc, data);
        liveCampaignPhase = "ready_to_play";
        if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
        if (pickedTarget && data.fileName) pickedTarget.file = data.fileName;
        rememberDeployFolder(sc.id, data.deployFolder);
        updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName);
        document.getElementById("missionBannerText").textContent = t("mission_banner_created");
        toast(data.message || t("toast_next_done"));
        await tryAutoDeployMissionToLocalFolder(data, sc.id);
        switchRaceAiResult = data;
      } else if (isLoginRequiredReply(res, data)) {
        openLoginRequiredModal();
      } else {
        if (data && data.serverAi) applyServerAiQuota(data.serverAi);
        if (noteRequestInProgress(res, data)) {
          // The server is busy with an earlier request and changed nothing: the race, the mission count and the map
          // go back as they were, and the server's state is read again on top.
          if (before.race) raceMap[sc.id] = before.race; else delete raceMap[sc.id];
          saveRaceMap(raceMap);
          if (before.cfg) campaignCfgMap[sc.id] = before.cfg; else delete campaignCfgMap[sc.id];
          saveCampaignCfgMap(campaignCfgMap);
          for (const b of before.nodes) { b.n.owner = b.owner; b.n.lossReason = b.lossReason; b.n.flashpoint = b.flashpoint; }
          selectedNodeId = before.selectedNodeId;
          if (revivedFactionId && window.TerritoryEngine?.StrategicGraph) {
            new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(revivedFactionId);
          }
          await fetchServerScenarioState(sc.id);
        } else {
          showInfo(t("info_title"), `${serverReplyErrorText(res, data, t("toast_server_fail"))}\n(HTTP ${res.status})`);
        }
      }
    } catch {
      showInfo(t("info_title"), t("toast_server_fail"));
    } finally {
      hideBusyOverlay();
      if (applyBtn) applyBtn.disabled = false;
    }
  } else {
    liveCampaignPhase = "ready_to_play";
    if (applyBtn) applyBtn.disabled = false;
  }

  updateWrHeaderFactionUi(sc);
  saveScenarioMapState(sc);
  closeSwitchRaceView();
  renderWarRoom(sc);
  if (switchRaceAiResult) announceMissionAiResult(sc.id, switchRaceAiResult);
}
