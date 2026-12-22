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
  constructor(name) { this.kind = "file"; this.name = name; this.data = null; }
  async createWritable() {
    return { write: async buf => { this.data = buf; }, close: async () => {} };
  }
}

class FakeDir {
  constructor(name) { this.kind = "directory"; this.name = name; this.children = new Map(); }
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
  async removeEntry(name) {
    checkName(name);
    if (!this.children.has(name)) throw named("NotFoundError");
    this.children.delete(name);
  }
  async queryPermission() { return "granted"; }
  async requestPermission() { return "granted"; }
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
  }
}

// A fresh bridge connected to a fresh in-memory "Maps" folder.
async function connectedBridge() {
  const maps = new FakeDir("Maps");
  const sandbox = {
    console,
    location: { protocol: "http:" },
    showDirectoryPicker: async () => maps,
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(BRIDGE_JS, "utf8"), sandbox, { filename: BRIDGE_JS });
  const bridge = sandbox.LocalFolderBridge;
  const res = await bridge.connect();
  assert.equal(res.ok, true);
  return { bridge, maps };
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
  // app.js leaves such records alone (T019 safety).
  const { bridge } = await connectedBridge();
  const res = await bridge.writeMissionScx("/dl/a", "SCInfinity_TarosIV", "EP01_Zerg_Assassination.scx");
  assert.equal(res.rootKey, "");
  const match = await bridge.matchRootKeys([""]);
  assert.equal(match[""], false);
});
