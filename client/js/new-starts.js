// T183: "시작 위치 바꾸기" in the mission panel of a war scenario and of a tournament.
// The server (T182, POST /api/mission/new-starts) makes the current mission again with the player's and the
// enemies' start positions moved: same map, task, briefing and enemies, no AI call, today's count untouched,
// the record and the defeats unchanged. A new file is then taken the way every mission file is taken
// (the connected Maps folder, else a download online; the local server copies into its Maps folder itself).
// When the server cannot move them it answers newMission: false with a plain reason, and the file stays.
// All page scripts share one global scope.

let newStartsBusy = false;

// The mission whose starts can be moved now, or null: none while the next mission is to be made,
// once the campaign or the tournament is won, or when the current match has no file.
function getNewStartsMission(sc) {
  if (!sc) return null;
  if (isTournamentScenario(sc)) {
    const tour = getTournament(sc.id);
    const p = tour && tour.progress;
    if (!p || p.phase === "champion" || p.phase === "needs_mission") return null;
    const m = p.currentMatch && p.currentMatch.mission;
    return m && m.fileName ? m : null;
  }
  if (liveCampaignPhase !== "ready_to_play" || isConquestComplete(sc) || isScenarioCompleted(sc)) return null;
  const bundle = getServerScenarioBundle(sc.id);
  const m = bundle && bundle.worldState && bundle.worldState.currentMission;
  return m && m.fileName ? m : null;
}

function canOfferNewStarts(sc) {
  if (location.protocol === "file:" || isOnlineGuest()) return false;
  return !!getNewStartsMission(sc);
}

// Shown next to the result button only when there is a mission to make again; not pressable while it is made.
function syncNewStartsButton(sc = getScenario()) {
  const btn = document.getElementById("btnNewStarts");
  if (!btn) return;
  const show = canOfferNewStarts(sc);
  btn.hidden = !show;
  btn.disabled = !show || newStartsBusy;
  btn.textContent = t("ns_btn");
  btn.title = t("ns_hint");
}

function askNewStartsConfirm() {
  return new Promise(resolve => {
    const modal = document.getElementById("modalNewStarts");
    if (!modal) { resolve(true); return; }
    const yes = document.getElementById("btnNewStartsYes");
    const no = document.getElementById("btnNewStartsNo");
    const done = v => {
      modal.hidden = true;
      yes.removeEventListener("click", onYes);
      no.removeEventListener("click", onNo);
      resolve(v);
    };
    const onYes = () => done(true);
    const onNo = () => done(false);
    yes.addEventListener("click", onYes);
    no.addEventListener("click", onNo);
    modal.hidden = false;
  });
}

// Takes the new file of a war mission the way a newly made mission is taken (battle-flow.js).
async function takeNewWarMissionFile(sc, data) {
  const ws = data.worldState || (getServerScenarioBundle(sc.id) || {}).worldState;
  const m = (ws && ws.currentMission) || {};
  const downloadUrl = data.downloadUrl || m.downloadUrl;
  const fileName = data.fileName || m.fileName;
  if (!downloadUrl || !fileName) return;
  rememberDeployFolder(sc.id, data.deployFolder);
  updateHowToPlayTooltip(getScenarioDeployFolder(sc), fileName);
  await tryAutoDeployMissionToLocalFolder({
    downloadUrl,
    fileName,
    deployFolder: data.deployFolder || getScenarioDeployFolder(sc),
    deployWarning: data.deployWarning,
    mapsDirMissing: data.mapsDirMissing
  }, sc.id);
}

async function onNewStarts() {
  const sc = getScenario();
  if (newStartsBusy || !canOfferNewStarts(sc)) return;
  const tournament = isTournamentScenario(sc);
  // A tournament report or rebuild still waiting for its answer would race this one.
  if (tournament && tournamentRequestBusy) return;
  if (!ensureSignedInForOnlinePlay()) return;
  if (!(await askNewStartsConfirm())) return;
  const btn = document.getElementById("btnNewStarts");
  newStartsBusy = true;
  if (tournament) tournamentRequestBusy = true;
  syncNewStartsButton(sc);
  try {
    await refreshTournamentSignIn();
    if (!(await ensureMissionFolderReady(btn))) return;
    showBusyOverlay(t("ns_busy_title"), t("ns_busy_text"));
    try {
      const res = await fetch("/api/mission/new-starts", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ scenarioId: sc.id })
      });
      let data = null;
      try { data = await res.json(); } catch {}
      if (isLoginRequiredReply(res, data)) {
        openLoginRequiredModal();
        return;
      }
      if (data && data.tournament && tournament) rememberTournament(sc.id, data.tournament);
      if (data && data.worldState && !tournament) applyServerScenarioState(sc, data);
      if (!res.ok || !data || !data.ok) {
        showInfo(t("ns_fail_title"), `${serverReplyErrorText(res, data, t("toast_server_fail"))}\n(HTTP ${res.status})`);
        return;
      }
      if (!data.newMission) {
        // The server's reason already says to play the file there is (T182); the page's own words only when it sends none.
        showInfo(t("ns_fail_title"), data.message || `${t("ns_fail_text")}\n${t("ns_keep_file")}`);
        return;
      }
      if (tournament) {
        const p = data.tournament && data.tournament.progress;
        await deployTournamentMission(sc, p && p.currentMatch ? p.currentMatch.mission : null);
      } else {
        await takeNewWarMissionFile(sc, data);
      }
      toast(t("ns_done"));
    } catch {
      showInfo(t("ns_fail_title"), t("toast_server_fail"));
    } finally {
      hideBusyOverlay();
    }
  } finally {
    newStartsBusy = false;
    if (tournament) tournamentRequestBusy = false;
    if (activeScreen === "warroom" && activeScenarioId === sc.id) {
      if (tournament) renderTournamentRoom(sc);
      else { renderWarRoom(sc); updateActionButtonsUi(); }
    }
    syncNewStartsButton(sc);
  }
}

document.getElementById("btnNewStarts")?.addEventListener("click", () => { onNewStarts(); });
