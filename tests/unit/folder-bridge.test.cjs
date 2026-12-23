// Maps folder bridge (client/folder-bridge.js): the scenario folder name rule and which files it
// writes and deletes. Runs the browser script in a sandbox with an in-memory folder, so no real
// disk folder is ever touched.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..", "..");
const BRIDGE_JS = path.join(ROOT, "client", "folder-bridge.js");

function named(name) {
  const err = new Error(name);
  err.name = name;
  return err;
}

// Names the real File System Access API refuses (it never resolves "." / ".." or path separators).
function checkName(name) {
  if (!name || name === "." || name === ".." || /[\\/]/.test(name)) throw new TypeError(`bad name ${name}`);
}

class FakeFile {
  constructor(name) { this.kind = "file"; this.name = name; this.data = null; this.locked = false; }
  async createWritable() {
    return { write: async buf => { this.data = buf; }, close: async () => {} };
  }
}

class FakeDir {
  constructor(name) { this.kind = "directory"; this.name = name; this.children = new Map(); this.perm = "granted"; }
  async *values() {
    yield* [...this.children.values()];
    // Test hook: something lands in the folder right after it was looked at (the player, or a server).
    const after = this.afterList;
    this.afterList = null;
    if (after) after(this);
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    checkName(name);
    let c = this.children.get(name);
    if (!c) {
      if (!create) throw named("NotFoundError");
      c = new FakeDir(name);
      this.children.set(name, c);
    }
    if (c.kind !== "directory") throw named("TypeMismatchError");
    return c;
  }
  async getFileHandle(name, { create = false } = {}) {
    checkName(name);
    let c = this.children.get(name);
    if (!c) {
      if (!create) throw named("NotFoundError");
      c = new FakeFile(name);
      this.children.set(name, c);
    }
    if (c.kind !== "file") throw named("TypeMismatchError");
    return c;
  }
  // Like the real API without { recursive: true }: a folder that is not empty cannot be removed,
  // and a file in use (locked here) cannot be removed either.
  async removeEntry(name, { recursive = false } = {}) {
    checkName(name);
    const c = this.children.get(name);
    if (!c) throw named("NotFoundError");
    if (c.kind === "directory" && c.children.size && !recursive) throw named("InvalidModificationError");
    if (c.kind === "file" && c.locked) throw named("NoModificationAllowedError");
    this.children.delete(name);
  }
  async queryPermission() { return this.perm; }
  async requestPermission() { return this.perm; }
  async isSameEntry(other) { return other === this; }
  // Test helper: every file as "folder/file".
  list(prefix = "") {
    const out = [];
    for (const [n, c] of this.children) {
      if (c.kind === "file") out.push(prefix + n);
      else out.push(...c.list(prefix + n + "/"));
    }
    return out.sort();
  }
  put(relPath) {
    const parts = relPath.split("/");
    let d = this;
    for (const p of parts.slice(0, -1)) {
      if (!d.children.has(p)) d.children.set(p, new FakeDir(p));
      d = d.children.get(p);
    }
    const f = new FakeFile(parts.at(-1));
    f.data = "user";
    d.children.set(f.name, f);
    return f;
  }
  // Test helper: the folder names directly inside.
  dirs() {
    return [...this.children.values()].filter(c => c.kind === "directory").map(c => c.name).sort();
  }
}

// Just enough IndexedDB for the bridge: one store, values kept as they are (handles included),
// every request answered on a later tick like the real one.
function fakeIndexedDB() {
  const data = new Map();
  const later = fn => setTimeout(fn, 0);
  return {
    open() {
      const req = {};
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore() {},
        transaction() {
          const tx = {};
          let pending = 0;
          const settle = () => later(() => { if (pending === 0 && tx.oncomplete) tx.oncomplete(); });
          const run = fn => { pending++; later(() => { fn(); pending--; settle(); }); };
          tx.objectStore = () => ({
            get(k) { const r = {}; run(() => { r.result = data.get(k); if (r.onsuccess) r.onsuccess(); }); return r; },
            put(v, k) { run(() => data.set(k, v)); return {}; },
            delete(k) { run(() => data.delete(k)); return {}; }
          });
          return tx;
        }
      };
      later(() => { req.result = db; if (req.onsuccess) req.onsuccess(); });
      return req;
    }
  };
}

// A fresh bridge connected to a fresh in-memory "Maps" folder. `idb` gives it an IndexedDB, so it can
// keep folder handles; `pick(folder)` sets what the next connect() picks.
async function connectedBridge({ idb = false } = {}) {
  const maps = new FakeDir("Maps");
  let next = maps;
  const sandbox = {
    console,
    setTimeout,
    location: { protocol: "http:" },
    showDirectoryPicker: async () => next,
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  };
  if (idb) sandbox.indexedDB = fakeIndexedDB();
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(BRIDGE_JS, "utf8"), sandbox, { filename: BRIDGE_JS });
  const bridge = sandbox.LocalFolderBridge;
  const res = await bridge.connect();
  assert.equal(res.ok, true);
  return { bridge, maps, pick: folder => { next = folder; } };
}

test("scenario folder names follow the server rule (T030)", async () => {
  const { bridge } = await connectedBridge();
  const f = bridge.scenarioDeployFolder;
  assert.equal(f("taros_iv"), "SCInfinity_TarosIV");
  assert.equal(f("earth_invasion"), "SCInfinity_EarthInvasion");
  assert.equal(f("valkarion_sector"), "SCInfinity_ValkarionSector");
  assert.equal(f("three_kingdoms"), "SCInfinity_ThreeKingdoms");
  assert.equal(f("chapter_xii"), "SCInfinity_ChapterXII");
  assert.equal(f("civil_war"), "SCInfinity_CivilWar"); // "civil" is not a Roman numeral
  assert.equal(f("TAROS-IV"), "SCInfinity_TarosIV");
  assert.equal(f(""), "SCInfinity_Campaign");
  // The scenario's own deployFolder wins, but only as one safe folder name.
  assert.equal(f("taros_iv", "My Campaign"), "My Campaign");
  assert.equal(f("taros_iv", ".."), "SCInfinity_TarosIV");
  assert.equal(f("taros_iv", "  ..\\..\\Windows "), "Windows");
  assert.equal(f("taros_iv", "a/../b"), "a..b");
  assert.equal(f("taros_iv", "C:\\x"), "Cx");
});

test("every scenario on disk gets its own safe folder", async () => {
  const { bridge } = await connectedBridge();
  const ids = fs.readdirSync(path.join(ROOT, "scenarios"), { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(ROOT, "scenarios", d.name, "scenario.json")))
    .map(d => d.name);
  assert.ok(ids.length >= 2, "at least two scenarios");
  const folders = ids.map(id => bridge.scenarioDeployFolder(id));
  for (const name of folders) assert.match(name, /^SCInfinity_[A-Za-z0-9]+$/);
  assert.equal(new Set(folders.map(n => n.toLowerCase())).size, folders.length, "no two scenarios share a folder");
});

test("missions go into the scenario's folder under the exact server file name", async () => {
  const { bridge, maps } = await connectedBridge();
  const a = await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  const b = await bridge.writeMissionScx("/dl/b", "SCInfinity_EarthInvasion", "EP01_Terran_Annihilation.scx");
  assert.equal(a.ok, true);
  assert.equal(a.folder, "SCInfinity_TarosIV");
  assert.equal(a.file, "EP01_Zerg_Assassination.scx");
  assert.equal(a.savedPath, "Maps/SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  assert.equal(b.folder, "SCInfinity_EarthInvasion");
  assert.deepEqual(maps.list(), [
    "SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx",
    "SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"
  ]);
});

test("no folder name: nothing is written and no shared folder is guessed", async () => {
  const { bridge, maps } = await connectedBridge();
  for (const bad of ["", "  ", "..", "/", null, undefined]) {
    const res = await bridge.writeMissionScx("/dl/a", bad, "EP01_Zerg_Assassination.scx");
    assert.equal(res.ok, false, `folder ${JSON.stringify(bad)}`);
  }
  assert.deepEqual(maps.list(), []);
  assert.equal(maps.children.has("TarosIV_Campaign"), false);
});

test("a folder name with path parts stays one folder inside Maps", async () => {
  const { bridge, maps } = await connectedBridge();
  const res = await bridge.writeMissionScx("/dl/a", "..\\..\\Windows", "EP01_Zerg_Assassination.scx");
  assert.equal(res.ok, true);
  assert.deepEqual(maps.list(), ["Windows" + "/EP01_Zerg_Assassination.scx"]);
});

test("delete removes only the listed files, in new and old folders", async () => {
  const { bridge, maps } = await connectedBridge();
  await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  await bridge.writeMissionScx("/dl/b", "SCInfinity_EarthInvasion", "EP01_Zerg_Assassination.scx");
  maps.put("SCInfinity_TarosIV/my_own_map.scx");
  maps.put("TarosIV_Campaign/EP01_M01_Terran_Landing.scx"); // written before T031
  maps.put("TarosIV_Campaign/someone_else.scx");
  maps.put("loose.scx");
  const res = await bridge.deleteMissionFiles([
    { folder: "SCInfinity_TarosIV", file: "EP01_Zerg_Assassination.scx" },
    { folder: "TarosIV_Campaign", file: "EP01_M01_Terran_Landing.scx" },
    { folder: "SCInfinity_TarosIV", file: "already_gone.scx" }
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.removed.length, 3);
  assert.deepEqual(maps.list(), [
    "SCInfinity_EarthInvasion/EP01_Zerg_Assassination.scx",
    "SCInfinity_TarosIV/my_own_map.scx",
    "TarosIV_Campaign/someone_else.scx",
    "loose.scx"
  ].sort());
});

test("without a saved folder handle a written file has no folder key (so it is never deleted)", async () => {
  // No IndexedDB in this sandbox: the bridge cannot keep the folder handle, so rootKey is empty and
  // The app code leaves such records alone (T019 safety).
  const { bridge } = await connectedBridge();
  const res = await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  assert.equal(res.rootKey, "");
  const match = await bridge.matchRootKeys([""]);
  assert.equal(match[""], false);
});

// ---- Scenario folder removed on reset (T041, the server's T036 rule) ----

test("a scenario folder with only EP##_*.scx files goes, files first; other folders stay", async () => {
  const { bridge, maps } = await connectedBridge();
  maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  maps.put("SCInfinity_TarosIV/ep03_terran_defense.SCX"); // not recorded, from an older build
  maps.put("SCInfinity_TarosIV/EP12_Protoss_TimedRaid.scx");
  maps.put("SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx");
  maps.put("my_map.scx");
  const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
  assert.equal(res.removed, true);
  assert.equal(res.files, 3);
  assert.deepEqual(maps.dirs(), ["SCInfinity_EarthInvasion"]);
  assert.deepEqual(maps.list(), ["SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx", "my_map.scx"]);
});

test("an empty scenario folder goes too", async () => {
  const { bridge, maps } = await connectedBridge();
  await maps.getDirectoryHandle("SCInfinity_TarosIV", { create: true });
  const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
  assert.equal(res.removed, true);
  assert.deepEqual(maps.dirs(), []);
});

test("any other file or a sub-folder keeps the folder and everything in it", async () => {
  const others = [
    "notes.txt", "desktop.ini", "my_map.scx", "EP1_Zerg_Short.scx", "EP01_Zerg_Map.scm",
    "EP01Zerg.scx", "XEP01_Zerg.scx", "EP01_Zerg.scx.bak", "sub/EP01_Zerg_Assassination.scx"
  ];
  for (const other of others) {
    const { bridge, maps } = await connectedBridge();
    maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
    maps.put("SCInfinity_TarosIV/" + other);
    const before = maps.list();
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
    assert.equal(res.removed, false, other);
    assert.equal(res.files, 0, other);
    assert.deepEqual(maps.list(), before, other);
  }
});

test("the shared folder from before T030 and unsafe names are never removed", async () => {
  const { bridge, maps } = await connectedBridge();
  maps.put("TarosIV_Campaign/EP01_M01_Terran_Landing.scx");
  maps.put("tarosiv_campaign2/EP01_Zerg_Assassination.scx");
  // Names that would become these folders once cleaned must not reach them either.
  maps.put("ab/EP01_Zerg_Assassination.scx");
  maps.put("Maps/EP01_Zerg_Assassination.scx");
  maps.put("x/EP01_Zerg_Assassination.scx");
  const before = maps.list();
  for (const bad of ["TarosIV_Campaign", "tarosiv_campaign", "", "  ", "..", ".", "a/b", "..\\Maps", " x ", "x.", null, undefined]) {
    const res = await bridge.removeScenarioFolder(bad);
    assert.equal(res.removed, false, String(bad));
  }
  assert.deepEqual(maps.list(), before);
  assert.deepEqual(maps.dirs(), ["Maps", "TarosIV_Campaign", "ab", "tarosiv_campaign2", "x"]);
});

test("without permission, a missing folder, or a file in use: quiet, and only our files are touched", async () => {
  {
    const { bridge, maps } = await connectedBridge();
    maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
    maps.perm = "prompt";
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
    assert.deepEqual([res.removed, res.files, res.reason], [false, 0, "no_permission"]);
    assert.deepEqual(maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
  }
  {
    const { bridge } = await connectedBridge();
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
    assert.deepEqual([res.removed, res.reason], [false, "missing"]);
  }
  {
    const { bridge, maps } = await connectedBridge();
    maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
    maps.put("SCInfinity_TarosIV/EP02_Zerg_Defense.scx").locked = true;
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
    assert.equal(res.removed, false);
    assert.equal(res.reason, "failed");
    assert.deepEqual(maps.dirs(), ["SCInfinity_TarosIV"]);
    assert.deepEqual(maps.list(), ["SCInfinity_TarosIV/EP02_Zerg_Defense.scx"]);
  }
});

test("folder keys follow the folder itself, not its name (T019)", async () => {
  const { bridge, maps, pick } = await connectedBridge({ idb: true });
  const a = await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  assert.ok(a.rootKey, "a key for the connected folder");
  const a2 = await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP02_Zerg_Defense.scx");
  assert.equal(a2.rootKey, a.rootKey, "same folder, same key");
  assert.equal((await bridge.matchRootKeys([a.rootKey]))[a.rootKey], true);

  // Another folder with the same name "Maps".
  const other = new FakeDir("Maps");
  pick(other);
  assert.equal((await bridge.connect()).ok, true);
  assert.equal((await bridge.matchRootKeys([a.rootKey]))[a.rootKey], false, "same name is not the same folder");
  const b = await bridge.writeMissionScx("/dl/b", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  assert.ok(b.rootKey && b.rootKey !== a.rootKey, "a new key for the other folder");

  // The first folder again.
  pick(maps);
  assert.equal((await bridge.connect()).ok, true);
  const m = await bridge.matchRootKeys([a.rootKey, b.rootKey, "", "unknown"]);
  assert.deepEqual([m[a.rootKey], m[b.rootKey], m[""], m.unknown], [true, false, false, false]);
});

test("folder removal is never recursive: a file that lands after the check keeps the folder", async () => {
  {
    const { bridge, maps } = await connectedBridge();
    maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
    const sub = await maps.getDirectoryHandle("SCInfinity_TarosIV");
    sub.afterList = d => d.children.set("my_notes.txt", new FakeFile("my_notes.txt"));
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV");
    assert.equal(res.removed, false);
    assert.deepEqual(maps.dirs(), ["SCInfinity_TarosIV"]);
    assert.deepEqual(maps.list(), ["SCInfinity_TarosIV/my_notes.txt"]);
  }
  {
    const { bridge, maps } = await connectedBridge();
    const sub = await maps.getDirectoryHandle("SCInfinity_TarosIV", { create: true });
    sub.afterList = d => d.children.set("EP09_Terran_Siege.scx", new FakeFile("EP09_Terran_Siege.scx"));
    const res = await bridge.removeScenarioFolder("SCInfinity_TarosIV", { emptyOnly: true });
    assert.equal(res.removed, false);
    assert.deepEqual(maps.list(), ["SCInfinity_TarosIV/EP09_Terran_Siege.scx"]);
  }
});

test("emptyOnly: a folder with any mission file left stays untouched; an empty one goes", async () => {
  const { bridge, maps } = await connectedBridge();
  maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  await maps.getDirectoryHandle("SCInfinity_EarthInvasion", { create: true });
  const kept = await bridge.removeScenarioFolder("SCInfinity_TarosIV", { emptyOnly: true });
  assert.deepEqual([kept.removed, kept.files, kept.reason], [false, 0, "mission_files_left"]);
  const gone = await bridge.removeScenarioFolder("SCInfinity_EarthInvasion", { emptyOnly: true });
  assert.equal(gone.removed, true);
  assert.deepEqual(maps.dirs(), ["SCInfinity_TarosIV"]);
  assert.deepEqual(maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
});

// ---- The reset in the app code (js/maps-folder.js, deleteScenarioBridgeFiles) with the folder step ----

const CLIENT = path.join(ROOT, "client");
// The page scripts in index.html order (app code included), so a split of the app code needs no edit here.
const APP_SCRIPTS = require("./client-scripts.cjs").clientScripts();

// Catch-all fake DOM node: reads give stubs, calls return stubs, sets are kept.
function stub() {
  const kept = {};
  return new Proxy(function () {}, {
    get(t, k) {
      if (k in kept) return kept[k];
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return function* () {};
      if (k === "then" || typeof k === "symbol") return undefined;
      if (k === "length") return 0;
      return stub();
    },
    set(t, k, v) { kept[k] = v; return true; },
    apply() { return stub(); }
  });
}

// The app code in a sandbox, using a real bridge (from connectedBridge) on an in-memory Maps folder.
// This sandbox has no IndexedDB, so folder keys are given by `sameKeys`: a record's key counts as
// the connected folder only if it is listed there.
async function appWithBridge({ sameKeys = ["rk1"], written = {} } = {}) {
  const { bridge, maps } = await connectedBridge();
  const fakeBridge = Object.assign({}, bridge, {
    matchRootKeys: async keys => Object.fromEntries((keys || []).map(k => [k, sameKeys.includes(k)]))
  });
  const elements = new Map();
  const docBase = stub();
  const document = new Proxy({}, {
    get(t, k) {
      if (k === "getElementById") return id => { if (!elements.has(id)) elements.set(id, stub()); return elements.get(id); };
      if (k === "querySelectorAll") return () => [];
      return docBase[k];
    }
  });
  const store = new Map([["sc_infinity_bridge_written_v1", JSON.stringify(written)]]);
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, document,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear()
    },
    location: { protocol: "file:", hostname: "localhost", search: "", href: "file:///index.html" },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => stub(),
    Image: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const rel of APP_SCRIPTS) {
    const file = path.join(CLIENT, rel);
    vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  }
  sandbox.LocalFolderBridge = fakeBridge;
  const run = code => vm.runInContext(code, sandbox);
  const writtenNow = () => JSON.parse(store.get("sc_infinity_bridge_written_v1") || "{}");
  return { run, maps, bridge: fakeBridge, written: writtenNow };
}

const rec = (folder, file, rootKey = "rk1") => ({ root: "Maps", rootKey, folder, file });

test("reset: recorded files, then the scenario folder; the other scenario's folder stays", async () => {
  const app = await appWithBridge({ written: {
    taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx"), rec("SCInfinity_TarosIV", "EP02_Zerg_Defense.scx")],
    earth_invasion: [rec("SCInfinity_EarthInvasion", "EP01_Terran_Annihilation.scx")]
  } });
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  app.maps.put("SCInfinity_TarosIV/EP02_Zerg_Defense.scx");
  app.maps.put("SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res.status, "done");
  assert.equal(res.removed, 2);
  assert.equal(res.folderRemoved, "SCInfinity_TarosIV");
  assert.deepEqual(app.maps.dirs(), ["SCInfinity_EarthInvasion"]);
  assert.deepEqual(app.maps.list(), ["SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx"]);
  assert.deepEqual(Object.keys(app.written()), ["earth_invasion"]);
  assert.match(app.run(`t("toast_reset_bridge_removed_folder", { n: 3, folder: "SCInfinity_TarosIV" })`), /SCInfinity_TarosIV 폴더/);
});

test("reset: a user file in the scenario folder keeps the folder and that file; our missions go", async () => {
  const app = await appWithBridge({ written: { taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")] } });
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  app.maps.put("SCInfinity_TarosIV/EP04_Zerg_Raid.scx"); // not recorded: kept, since the folder stays
  app.maps.put("SCInfinity_TarosIV/my_notes.txt");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res.status, "done");
  assert.equal(res.removed, 1);
  assert.equal(res.folderRemoved, "");
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP04_Zerg_Raid.scx", "SCInfinity_TarosIV/my_notes.txt"]);
});

test("reset: a folder that another scenario's record points into is kept", async () => {
  for (const key of ["rk1", ""]) { // the same connected folder, or a record that cannot say which
    const app = await appWithBridge({ written: {
      taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")],
      earth_invasion: [rec("SCInfinity_TarosIV", "EP09_Terran_Siege.scx", key)]
    } });
    app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
    app.maps.put("SCInfinity_TarosIV/EP09_Terran_Siege.scx");
    const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
    assert.equal(res.folderRemoved, "", `key ${JSON.stringify(key)}`);
    assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP09_Terran_Siege.scx"]);
  }
  // A record of another scenario in a different connected folder does not hold this one.
  const app = await appWithBridge({ written: {
    taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")],
    earth_invasion: [rec("SCInfinity_TarosIV", "EP09_Terran_Siege.scx", "rk2")]
  } });
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res.folderRemoved, "SCInfinity_TarosIV");
  assert.deepEqual(app.maps.dirs(), []);
});

test("reset: a folder name another scenario also uses is kept", async () => {
  const app = await appWithBridge({ written: { taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")] } });
  app.run(`rememberDeployFolder("earth_invasion", "scinfinity_tarosiv")`);
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  app.maps.put("SCInfinity_TarosIV/EP02_Terran_Defense.scx");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res.folderRemoved, "");
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP02_Terran_Defense.scx"]);
});

test("reset: mission files this browser did not record stay, and so does their folder (T042)", async () => {
  // A local server using the same Maps folder may have copied another account's missions there.
  const app = await appWithBridge({ written: { taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")] } });
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  app.maps.put("SCInfinity_TarosIV/EP05_Terran_Escort.scx");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.deepEqual([res.status, res.removed, res.folderRemoved], ["done", 1, ""]);
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP05_Terran_Escort.scx"]);
  // Nothing recorded at all: the same.
  const app2 = await appWithBridge();
  app2.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  const res2 = await app2.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.deepEqual([res2.status, res2.removed, res2.folderRemoved], ["none", 0, ""]);
  assert.deepEqual(app2.maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
});

test("reset: an empty scenario folder goes quietly", async () => {
  const app = await appWithBridge();
  await app.maps.getDirectoryHandle("SCInfinity_TarosIV", { create: true });
  app.maps.put("SCInfinity_EarthInvasion/EP01_Terran_Annihilation.scx");
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.deepEqual([res.status, res.removed, res.folderRemoved], ["none", 0, "SCInfinity_TarosIV"]);
  assert.deepEqual(app.maps.dirs(), ["SCInfinity_EarthInvasion"]);
});

test("reset: only records confirmed to be in the connected folder are deleted (T019 handle check)", async () => {
  const app = await appWithBridge({ written: { taros_iv: [
    rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx"),       // this folder
    rec("SCInfinity_TarosIV", "EP02_Zerg_Defense.scx", "rk2"),      // another folder also called Maps
    rec("SCInfinity_TarosIV", "EP03_Zerg_Escort.scx", "")           // folder unknown
  ] } });
  for (const f of ["EP01_Zerg_Assassination.scx", "EP02_Zerg_Defense.scx", "EP03_Zerg_Escort.scx"]) app.maps.put("SCInfinity_TarosIV/" + f);
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.deepEqual([res.status, res.removed, res.left, res.folderRemoved], ["other_folder", 1, 2, ""]);
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP02_Zerg_Defense.scx", "SCInfinity_TarosIV/EP03_Zerg_Escort.scx"]);
  assert.deepEqual(app.written().taros_iv.map(e => e.file), ["EP02_Zerg_Defense.scx", "EP03_Zerg_Escort.scx"]);
  // None of them here: nothing is deleted and every record stays.
  const app2 = await appWithBridge({ sameKeys: [], written: { taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")] } });
  app2.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  const res2 = await app2.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.deepEqual([res2.status, res2.removed, res2.left], ["other_folder", 0, 1]);
  assert.deepEqual(app2.maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
  assert.equal(app2.written().taros_iv.length, 1);
});

test("reset: without permission or a connected folder nothing is touched and nothing throws", async () => {
  const app = await appWithBridge({ written: { taros_iv: [rec("SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx")] } });
  app.maps.put("SCInfinity_TarosIV/EP01_Zerg_Assassination.scx");
  app.maps.perm = "prompt";
  await app.bridge.writeMissionScx("/dl/x", "SCInfinity_Other", "EP01_Zerg_X.scx"); // makes the bridge see the lost permission
  const res = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res.status, "needs_reauth");
  assert.equal(res.folderRemoved, "");
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
  await app.bridge.disconnect();
  const res2 = await app.run(`deleteScenarioBridgeFiles("taros_iv")`);
  assert.equal(res2.status, "not_connected");
  assert.deepEqual(app.maps.list(), ["SCInfinity_TarosIV/EP01_Zerg_Assassination.scx"]);
});
