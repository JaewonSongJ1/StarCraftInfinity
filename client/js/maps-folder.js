// StarCraft Maps folder: the folder bridge bar, the Maps folder gate and server mode, files this
// browser wrote (T019), saving a new mission into the folder.
// Part of the client split from app.js (T066); all page scripts share one global scope.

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
