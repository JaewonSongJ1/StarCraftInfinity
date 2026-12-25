// StarCraft Infinity — Section 3: Local StarCraft Maps Folder Bridge
// Uses Chrome/Edge File System Access API (showDirectoryPicker + IndexedDB handle persistence)
// to write generated .scx files directly into Documents/StarCraft/Maps/<deployFolder>/
// and automatically read Replays/LastReplay.rep without needing a desktop EXE installer.
// Automatically degrades to manual download / drag-and-drop upload on unsupported browsers.

(function () {
  const DB_NAME = "sc_infinity_folder_bridge_v1";
  const STORE_NAME = "handles";
  const HANDLE_KEY = "starcraft_maps_dir";

  const supported =
    typeof window !== "undefined" &&
    typeof window.showDirectoryPicker === "function" &&
    window.location.protocol !== "file:";

  let dirHandle = null;
  let permissionState = "none"; // "none" | "prompt" | "granted"
  const listeners = new Set();

  function notify() {
    const snap = getStatus();
    listeners.forEach(fn => {
      try { fn(snap); } catch {}
    });
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveHandle(handle) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {}
  }

  async function loadSavedHandle() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function clearSavedHandle() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {}
  }

  // Every folder this browser has written missions into, kept as handles so a later reset can tell
  // whether the folder connected now is really the same folder (two folders can share the name "Maps").
  const ROOTS_KEY = "written_roots";

  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(key, value) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function sameFolder(a, b) {
    try { return !!(a && b && typeof a.isSameEntry === "function" && await a.isSameEntry(b)); } catch { return false; }
  }

  // Key of the connected folder in the saved list, adding it if new. "" if it cannot be saved:
  // files recorded without a key are never deleted.
  async function currentRootKey() {
    if (!dirHandle) return "";
    try {
      const list = (await idbGet(ROOTS_KEY)) || [];
      for (const r of list) {
        if (await sameFolder(r.handle, dirHandle)) return r.key;
      }
      const key = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      list.push({ key, handle: dirHandle });
      await idbPut(ROOTS_KEY, list);
      return key;
    } catch {
      return "";
    }
  }

  // For each key: true only if its saved folder is the connected folder; false if not or unknown.
  async function matchRootKeys(keys) {
    const out = {};
    let list = [];
    try { list = (await idbGet(ROOTS_KEY)) || []; } catch {}
    for (const key of keys || []) {
      const r = key ? list.find(x => x.key === key) : null;
      out[key] = !!(r && dirHandle && await sameFolder(r.handle, dirHandle));
    }
    return out;
  }

  async function refreshPermission() {
    if (!dirHandle) {
      permissionState = "none";
      return permissionState;
    }
    try {
      const perm = await dirHandle.queryPermission({ mode: "readwrite" });
      permissionState = perm === "granted" ? "granted" : "prompt";
    } catch {
      permissionState = "prompt";
    }
    return permissionState;
  }

  async function init() {
    if (!supported) {
      notify();
      return getStatus();
    }
    const saved = await loadSavedHandle();
    if (saved) {
      dirHandle = saved;
      await refreshPermission();
    }
    notify();
    return getStatus();
  }

  async function connect() {
    if (!supported) {
      return { ok: false, error: "현재 브라우저는 로컬 폴더 직접 연동을 지원하지 않습니다. Chrome 또는 Edge를 사용하거나 수동 다운로드/업로드를 이용해 주세요." };
    }
    try {
      const picked = await window.showDirectoryPicker({
        id: "starcraft_maps_folder",
        mode: "readwrite",
        startIn: "documents"
      });
      const perm = await picked.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        return { ok: false, error: "폴더 읽기/쓰기 권한이 허용되지 않았습니다." };
      }
      dirHandle = picked;
      permissionState = "granted";
      await saveHandle(picked);
      notify();
      return { ok: true, folderName: picked.name };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { ok: false, cancelled: true };
      }
      return { ok: false, error: err?.message || "폴더 연결 중 오류가 발생했습니다." };
    }
  }

  async function reauthorize() {
    if (!dirHandle) return connect();
    try {
      const perm = await dirHandle.requestPermission({ mode: "readwrite" });
      permissionState = perm === "granted" ? "granted" : "prompt";
      notify();
      if (permissionState === "granted") {
        return { ok: true, folderName: dirHandle.name };
      }
      return { ok: false, error: "폴더 접근 권한이 거부되었습니다." };
    } catch (err) {
      return { ok: false, error: err?.message || "권한 재승인에 실패했습니다." };
    }
  }

  async function disconnect() {
    dirHandle = null;
    permissionState = "none";
    await clearSavedHandle();
    notify();
    return { ok: true };
  }

  function getStatus() {
    return {
      supported,
      connected: !!dirHandle && permissionState === "granted",
      needsReauth: !!dirHandle && permissionState === "prompt",
      folderName: dirHandle ? dirHandle.name : "",
      permissionState
    };
  }

  // Folder names: the same rule as the server's ScenarioDeployFolder (T030), so the browser writes into the
  // folder the local server would use and the screen names the folder the player will find in StarCraft.
  const DEPLOY_FOLDER_PREFIX = "SCInfinity_";
  const ROMAN_NUMERAL = /^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/i;

  // One path segment that Windows accepts: characters Windows forbids are dropped, and leading or
  // trailing dots and spaces trimmed, so "..", "a/../b" or "C:\x" can never leave the Maps folder.
  function safeFolderName(name) {
    return String(name || "")
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .replace(/^[.\s]+|[.\s]+$/g, "");
  }

  // taros_iv → SCInfinity_TarosIV, earth_invasion → SCInfinity_EarthInvasion; a scenario's own
  // deployFolder wins when it has one.
  function scenarioDeployFolder(scenarioId, ownFolder) {
    const own = safeFolderName(ownFolder);
    if (own) return own;
    let out = DEPLOY_FOLDER_PREFIX;
    for (const part of String(scenarioId || "").split(/[_\- ]+/)) {
      const clean = part.replace(/[^\p{L}\p{Nd}]/gu, "");
      if (!clean) continue;
      out += ROMAN_NUMERAL.test(clean) ? clean.toUpperCase() : clean[0].toUpperCase() + clean.slice(1).toLowerCase();
    }
    return out === DEPLOY_FOLDER_PREFIX ? DEPLOY_FOLDER_PREFIX + "Campaign" : out;
  }

  async function writeMissionScx(downloadUrl, deployFolderName, fileName) {
    if (!dirHandle || !downloadUrl || !fileName) {
      return { ok: false, skipped: true };
    }
    // One Maps sub-folder per scenario (T031); never guess a shared folder when none is given.
    const safeSub = safeFolderName(deployFolderName);
    const safeFile = String(fileName).replace(/[\\/:*?"<>|]/g, "_");
    if (!safeSub) return { ok: false, error: "미션 폴더 이름이 없어 Maps 폴더에 저장하지 않았습니다." };
    await refreshPermission();
    if (permissionState !== "granted") {
      notify();
      return { ok: false, needsReauth: true };
    }
    try {
      const authHeaders = window.AuthClient ? window.AuthClient.getAuthHeaders() : {};
      const res = await fetch(downloadUrl, { headers: authHeaders });
      if (!res.ok) return { ok: false, error: `미션 파일 다운로드 실패 (HTTP ${res.status})` };
      const buf = await res.arrayBuffer();

      const subDir = await dirHandle.getDirectoryHandle(safeSub, { create: true });
      const fileHandle = await subDir.getFileHandle(safeFile, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(buf);
      await writable.close();

      return {
        ok: true,
        savedPath: `${dirHandle.name}/${safeSub}/${safeFile}`,
        sizeBytes: buf.byteLength,
        // Exact names written, so the caller can record them and delete only these on reset.
        rootName: dirHandle.name,
        rootKey: await currentRootKey(),
        folder: safeSub,
        file: safeFile
      };
    } catch (err) {
      return { ok: false, error: err?.message || "로컬 폴더에 .scx 저장 실패" };
    }
  }

  // Deletes exactly the listed files ({ folder, file } under the connected folder), nothing else.
  // A file that is already gone counts as removed. Returns { ok, removed: [...], failed: [...] },
  // or { ok: false, needsReauth: true } / { ok: false, notConnected: true } without touching anything.
  async function deleteMissionFiles(entries) {
    if (!dirHandle) return { ok: false, notConnected: true, removed: [], failed: entries || [] };
    await refreshPermission();
    if (permissionState !== "granted") {
      notify();
      return { ok: false, needsReauth: true, removed: [], failed: entries || [] };
    }
    const removed = [];
    const failed = [];
    for (const entry of entries || []) {
      try {
        const subDir = await dirHandle.getDirectoryHandle(entry.folder, { create: false });
        await subDir.removeEntry(entry.file);
        removed.push(entry);
      } catch (err) {
        if (err && err.name === "NotFoundError") removed.push(entry); // already gone
        else failed.push(entry);
      }
    }
    return { ok: failed.length === 0, removed, failed };
  }

  // The rule the local server uses on reset (T036): a scenario's folder goes only when nothing but our
  // mission files is in it. The folder every scenario shared before T030 is never removed.
  const LEGACY_DEPLOY_FOLDER = "TarosIV_Campaign";
  const MISSION_FILE_NAME = /^EP\d{2,}_[^\\/]*\.scx$/i;

  // After a reset (T041): removes the folder <connected>/<folder> when it holds only EP##_*.scx files
  // and no sub-folder: those files first, then the empty folder. A folder with any other file is left
  // exactly as it is. Never asks for permission and never throws; returns
  // { removed: true|false, files: n deleted, reason } so the caller can stay quiet when it cannot.
  // With { emptyOnly: true } it removes the folder only when nothing at all is left in it, so mission
  // files this browser did not record (another account's, from a local server on the same Maps) stay.
  async function removeScenarioFolder(folder, { emptyOnly = false } = {}) {
    const name = safeFolderName(folder);
    if (!dirHandle || !name || name !== folder) return { removed: false, files: 0, reason: "invalid" };
    if (name.toLowerCase() === LEGACY_DEPLOY_FOLDER.toLowerCase()) return { removed: false, files: 0, reason: "legacy" };
    await refreshPermission();
    if (permissionState !== "granted") return { removed: false, files: 0, reason: "no_permission" };
    let sub;
    try {
      sub = await dirHandle.getDirectoryHandle(name, { create: false });
    } catch {
      return { removed: false, files: 0, reason: "missing" };
    }
    const files = [];
    try {
      if (typeof sub.values !== "function") return { removed: false, files: 0, reason: "unsupported" };
      for await (const h of sub.values()) {
        if (h.kind !== "file" || !MISSION_FILE_NAME.test(h.name)) return { removed: false, files: 0, reason: "other_files" };
        files.push(h.name);
      }
      if (emptyOnly && files.length) return { removed: false, files: 0, reason: "mission_files_left" };
    } catch {
      return { removed: false, files: 0, reason: "unreadable" };
    }
    let deleted = 0;
    try {
      for (const f of files) {
        try {
          await sub.removeEntry(f);
          deleted++;
        } catch (err) {
          if (!(err && err.name === "NotFoundError")) throw err;
        }
      }
      // Not recursive: if anything appeared in the folder meanwhile, this fails and the folder stays.
      await dirHandle.removeEntry(name);
      return { removed: true, files: deleted, reason: "" };
    } catch {
      return { removed: false, files: deleted, reason: "failed" };
    }
  }

  function bytesToBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function readLastReplay() {
    if (!dirHandle) return { ok: false, notConnected: true };
    await refreshPermission();
    if (permissionState !== "granted") {
      notify();
      return { ok: false, needsReauth: true };
    }

    const candidates = [
      ["Replays", "LastReplay.rep"],
      ["replays", "LastReplay.rep"],
      ["LastReplay.rep"]
    ];

    for (const pathParts of candidates) {
      try {
        let cur = dirHandle;
        for (let i = 0; i < pathParts.length - 1; i++) {
          cur = await cur.getDirectoryHandle(pathParts[i], { create: false });
        }
        const fh = await cur.getFileHandle(pathParts[pathParts.length - 1], { create: false });
        const file = await fh.getFile();
        if (file.size < 16 || file.size > 10 * 1024 * 1024) {
          return { ok: false, error: "LastReplay.rep 파일 크기가 유효하지 않습니다." };
        }
        const buf = await file.arrayBuffer();
        return {
          ok: true,
          fileName: file.name,
          lastModified: file.lastModified,
          sizeBytes: file.size,
          replayBase64: bytesToBase64(new Uint8Array(buf))
        };
      } catch {
        // Try next candidate path
      }
    }

    return {
      ok: false,
      notFound: true,
      error: `연결된 '${dirHandle.name}' 폴더 안에서 Replays/LastReplay.rep 파일을 찾을 수 없습니다.`
    };
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  window.LocalFolderBridge = {
    init,
    connect,
    reauthorize,
    disconnect,
    getStatus,
    writeMissionScx,
    deleteMissionFiles,
    removeScenarioFolder,
    matchRootKeys,
    scenarioDeployFolder,
    safeFolderName,
    readLastReplay,
    bytesToBase64,
    onChange
  };
})();
