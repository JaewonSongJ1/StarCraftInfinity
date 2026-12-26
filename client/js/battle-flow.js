// Battle flow: uploading a replay, onUpdateBattlefield, onNextMission.
// Part of the client split from app.js (T066); all page scripts share one global scope.

// "승리하였습니까?" (T191): yes resolves true, no or Escape resolves false. One dialog at a time.
let askVictoryOpen = false;

function askVictory() {
  return new Promise(resolve => {
    const modal = document.getElementById("modalAskVictory");
    if (!modal) { resolve(true); return; }
    const yes = document.getElementById("btnAskVictoryYes");
    const no = document.getElementById("btnAskVictoryNo");
    askVictoryOpen = true;
    const done = v => {
      modal.hidden = true;
      askVictoryOpen = false;
      yes.removeEventListener("click", onYes);
      no.removeEventListener("click", onNo);
      resolve(v);
    };
    const onYes = () => done(true);
    const onNo = () => done(false);
    yes.addEventListener("click", onYes);
    no.addEventListener("click", onNo);
    modal.hidden = false;
    // Focus "아니오" so a stray Enter never counts as a win.
    try { no.focus(); } catch {}
  });
}

async function askVictoryThen(send) {
  if (askVictoryOpen) return;
  if (!(await askVictory())) {
    toast(t("ask_victory_no"));
    return;
  }
  await send();
}

// --- victory code (T193, the server side is T192) ---
// A mission or match with needsVictoryCode shows a 4-digit box by its result button; the code is sent as
// victoryCode. Without it (the last mission, older missions) the button asks "승리하였습니까?" as before.
let victoryCodeMissionKey = "";
// War debug mode: "해당 게임 승리" recorded a win, so the next update is sent with debugWin=true (no code needed).
let debugWinRecorded = false;

function currentResultMission() {
  const sc = getScenario();
  if (!sc) return null;
  if (isTournamentScenario(sc)) {
    const cm = getTournament(sc.id)?.progress?.currentMatch;
    if (!cm || !cm.mission) return null;
    return { mission: cm.mission, key: `${sc.id}|${cm.id || ""}|${cm.mission.fileName || ""}|${cm.mission.generatedAtUtc || ""}` };
  }
  const m = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
  if (!m) return null;
  return { mission: m, key: `${sc.id}|${m.id || ""}|${m.fileName || m.file || ""}|${m.generatedAtUtc || ""}` };
}

function victoryCodeNeeded() {
  const cur = currentResultMission();
  return !!(cur && cur.mission.needsVictoryCode === true);
}

function readVictoryCode() {
  const el = document.getElementById("inputVictoryCode");
  return el ? String(el.value || "").replace(/\D/g, "").slice(0, 4) : "";
}

// What a result request carries: the 4 digits when this mission asks for a code, otherwise nothing.
function victoryCodeForSend() {
  if (!victoryCodeNeeded()) return null;
  const code = readVictoryCode();
  return code.length === 4 ? code : null;
}

function clearVictoryCode() {
  const el = document.getElementById("inputVictoryCode");
  if (el) el.value = "";
}

function focusVictoryCode(selectAll = false) {
  const el = document.getElementById("inputVictoryCode");
  if (!el) return;
  try { el.focus(); if (selectAll) el.select(); } catch {}
}

function syncVictoryCodeUi() {
  const wrap = document.getElementById("victoryCodeWrap");
  const input = document.getElementById("inputVictoryCode");
  if (!wrap || !input) return;
  const sc = getScenario();
  const cur = currentResultMission();
  const key = cur ? cur.key : "";
  // A new mission or match starts with an empty box.
  if (key !== victoryCodeMissionKey) {
    victoryCodeMissionKey = key;
    clearVictoryCode();
    debugWinRecorded = false;
  }
  const tournament = !!(sc && isTournamentScenario(sc));
  let show = victoryCodeNeeded();
  if (show) {
    show = tournament
      ? !document.getElementById("btnTournamentReport").hidden
      : liveCampaignPhase === "ready_to_play" && !isConquestComplete(sc);
  }
  wrap.hidden = !show;
  input.placeholder = t("vc_placeholder");
  input.setAttribute("aria-label", t("vc_aria"));
  const help = document.getElementById("victoryCodeHelp");
  if (help) help.setAttribute("aria-label", t("vc_help_label"));
  if (!tournament && liveCampaignPhase === "ready_to_play") {
    // First line (T197): "{mission} 미션이 생성되었습니다. 플레이 방법을 참고해주세요." The folder and file are only in the "?".
    const title = document.getElementById("missionBannerTitle");
    if (title) title.textContent = warMissionBannerTitle(cur && cur.mission);
    const banner = document.getElementById("missionBannerText");
    if (banner) {
      const text = String(banner.textContent || "").trim();
      const plain = [t("mission_banner_created"), t("mission_banner_default")];
      if (show && plain.includes(text)) banner.textContent = t("mission_banner_code");
      else if (!show && text === t("mission_banner_code")) banner.textContent = t("mission_banner_created");
    }
  }
  refreshHowToPlayTooltip();
}

function warMissionBannerTitle(mission) {
  const name = mission ? String(mission.title || mission.nodeName || "").trim() : "";
  return name ? t("mission_banner_title_named", { name }) : t("mission_banner_title");
}

// The result button that is showing now: the tournament's report, or the war's update.
function pressVisibleResultButton() {
  const sc = getScenario();
  const btn = document.getElementById(sc && isTournamentScenario(sc) ? "btnTournamentReport" : "btnUpdateBattlefield");
  if (btn && !btn.hidden && !btn.disabled) btn.click();
}

// --- quick code check in the browser (T197, the server side is T196) ---
// victoryCodeCheck = { salt, iterations, hash }: PBKDF2-HMAC-SHA256 of the 4 digits (ASCII), 32 bytes, base64.
// It only tells a wrong code early; the server still checks every code it gets.
const VICTORY_CHECK_MAX_ITERATIONS = 5000000;

function base64ToBytes(b64) {
  if (typeof b64 !== "string" || !b64) return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// true: the code is right, false: it is wrong, null: there is nothing to check with or this browser cannot check.
async function victoryCodeMatchesCheck(code, check) {
  if (!check || typeof check !== "object") return null;
  const salt = base64ToBytes(check.salt);
  const hash = base64ToBytes(check.hash);
  const iterations = Number(check.iterations);
  if (!salt || !salt.length || !hash || hash.length !== 32) return null;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > VICTORY_CHECK_MAX_ITERATIONS) return null;
  const subtle = typeof crypto !== "undefined" && crypto && crypto.subtle;
  if (!subtle) return null;
  try {
    const key = await subtle.importKey("raw", new TextEncoder().encode(String(code)), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
    if (bits.length !== hash.length) return null;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ hash[i];
    return diff === 0;
  } catch {
    return null;
  }
}

// One result press at a time, the code check included: a second press while it runs does nothing.
let resultPressBusy = false;
// The code the check here last called wrong, with its mission. The check may be an older mission's (progress made in
// another tab, or an answer that never came back): the same code pressed again right after goes to the server, which
// knows the mission. Another code or another mission starts over.
let victoryCheckRejected = null;
// Set while a code the check here called wrong is on its way: a refusal then reads the server's state again.
let victoryCheckBypassed = false;

async function onResultPressed(send) {
  if (!victoryCodeNeeded()) {
    await askVictoryThen(send);
    return;
  }
  if (resultPressBusy) return;
  // Debug mode may go without a code where debugWin is sent (T192): a tournament report always, a war update after
  // "해당 게임 승리". Otherwise all 4 digits come first.
  const sc = getScenario();
  const debugNoCode = isDebugMode && (isTournamentScenario(sc) || debugWinRecorded);
  const code = readVictoryCode();
  if (code.length !== 4 && !debugNoCode) {
    toast(t("vc_need"));
    focusVictoryCode();
    return;
  }
  resultPressBusy = true;
  try {
    // A wrong code is told here at once (T197): nothing is sent and no busy screen shows. Where debugWin is sent
    // the server does not look at the code, so neither does this.
    victoryCheckBypassed = false;
    if (!debugNoCode) {
      const cur = currentResultMission();
      const key = cur ? cur.key : "";
      const again = !!(victoryCheckRejected && victoryCheckRejected.key === key && victoryCheckRejected.code === code);
      if (again) {
        // the second press of the same code: the server decides (T197, review of T196)
        victoryCheckRejected = null;
        victoryCheckBypassed = true;
      } else {
        const ok = await victoryCodeMatchesCheck(code, cur && cur.mission.victoryCodeCheck);
        if (ok === false) {
          victoryCheckRejected = { key, code };
          toast(t("vc_bad"));
          focusVictoryCode(true);
          return;
        }
        victoryCheckRejected = null;
      }
    }
    await send();
  } finally {
    resultPressBusy = false;
    victoryCheckBypassed = false;
  }
}

// After the server refused a code the check here had called wrong too, the page may hold an older mission: read the
// server's state again and draw it, so the mission, its file and its check are the server's.
async function refreshResultStateAfterRefusal() {
  const sc = getScenario();
  if (!sc) return;
  if (isTournamentScenario(sc)) {
    const got = await fetchTournamentState(sc.id);
    if (!got || activeScenarioId !== sc.id || activeScreen !== "warroom") return;
  } else {
    const applied = await fetchServerScenarioState(sc.id);
    if (!applied || activeScenarioId !== sc.id || activeScreen !== "warroom") return;
    const m = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
    if (m && (m.fileName || m.file)) updateHowToPlayTooltip(getScenarioDeployFolder(sc), m.fileName || m.file);
  }
  renderWarRoom(sc);
}

// A refused code (400 bad_victory_code / victory_code_required): one line, the box focused, nothing else changes.
function handleVictoryCodeReply(data) {
  const code = data && data.code;
  if (code !== "bad_victory_code" && code !== "victory_code_required") return false;
  if (code === "victory_code_required") {
    // The server knows this mission needs a code even if the state here was older: show the box.
    const cur = currentResultMission();
    if (cur) cur.mission.needsVictoryCode = true;
    syncVictoryCodeUi();
  }
  toast(t(code === "bad_victory_code" ? "vc_bad" : "vc_need"));
  focusVictoryCode(code === "bad_victory_code");
  if (code === "bad_victory_code" && victoryCheckBypassed) {
    victoryCheckBypassed = false;
    refreshResultStateAfterRefusal().catch(() => {});
  }
  return true;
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
    const replayBase64 = window.LocalFolderBridge.bytesToBase64(new Uint8Array(buf));
    // A tournament asked for the file after its win was reported without one (T153, T185).
    if (isTournamentScenario(getScenario())) {
      if (takePendingTournamentReport()) await onTournamentReport({ replayBase64, replayFileName: file.name });
      return;
    }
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

// One war request at a time (T195), as the tournament's tournamentRequestBusy: a second press or Enter while the
// update, the next mission, a new campaign or a race change is on its way (replay reading included) does nothing.
// It is free again when the request ends, also when it failed or the replay picker was opened (the retry with the
// picked file starts after that and goes through).
let warRequestBusy = false;

async function runWarRequest(fn) {
  if (warRequestBusy) return false;
  warRequestBusy = true;
  try { await fn(); } finally { warRequestBusy = false; }
  return true;
}

function onUpdateBattlefield(uploadedReplay = null) {
  return runWarRequest(() => updateBattlefieldNow(uploadedReplay));
}

async function updateBattlefieldNow(uploadedReplay) {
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
    if (isDebugMode && debugWinRecorded) qs.set("debugWin", "true");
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
    const victoryCode = victoryCodeForSend();
    if (victoryCode) reqPayload.victoryCode = victoryCode;
    const res = await fetch(`/api/complete-mission?${qs.toString()}`, {
      method: "POST",
      headers: getAiApiJsonHeaders(),
      body: JSON.stringify(reqPayload)
    });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (isLoginRequiredReply(res, data)) {
      openLoginRequiredModal();
      return;
    }
    if (data && data.serverAi) applyServerAiQuota(data.serverAi);
    if (!res.ok || !data.ok) {
      if (handleVictoryCodeReply(data)) return;
      // Seamless online fallback: if server cannot find local LastReplay.rep (HTTP 404) and no replay was uploaded yet,
      // open the .rep file picker directly from '전장 상황 업데이트' so no separate upload button is needed!
      if (res.status === 404 && !hasUpload && !isDebugMode) {
        toast("리플레이 파일(LastReplay.rep)을 선택해 주세요. (환경 설정에서 Maps 폴더를 연결하면 자동으로 읽어옵니다)");
        document.getElementById("inputUploadReplay")?.click();
        return;
      }
      toast(serverReplyErrorText(res, data, t("toast_analyze_fail")));
      return;
    }

    clearVictoryCode();
    debugWinRecorded = false;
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

function onNextMission() {
  return runWarRequest(() => nextMissionNow());
}

async function nextMissionNow() {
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
  // Online: signed in, and told before the mission is made without AI once today's AI missions are used up (T164).
  if (!ensureSignedInForOnlinePlay()) return;
  if (!(await confirmAiForNextMission())) return;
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
      headers: getAiApiJsonHeaders(),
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
    if (isLoginRequiredReply(res, data)) {
      openLoginRequiredModal();
      return;
    }
    if (!res.ok || !data.ok) {
      if (data && data.serverAi) applyServerAiQuota(data.serverAi);
      // Generating the next mission reads no replay, so a 404 here is not a missing LastReplay.rep:
      // the server only answers 404 when it cannot find this scenario's definition.
      if (res.status === 404) {
        toast(t("toast_next_scenario_missing", { id: sc.id }));
        return;
      }
      toast(serverReplyErrorText(res, data, t("toast_analyze_fail")));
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
    announceMissionAiResult(sc.id, data);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    updateActionButtonsUi();
  }
}
