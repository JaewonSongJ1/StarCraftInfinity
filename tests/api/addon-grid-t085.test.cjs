// T085: pre-placed terran buildings took an add-on only after being lifted and landed: they stood off the tile grid
// (half a tile), most of all on maps without terrain layers, and units sometimes stood in the add-on spot.
//   - a spec whose buildings are asked off the grid gets every building on it (top-left corner on a 32px line), on a
//     map without layers, with the add-on spots of command centers, factories, starports and science facilities empty
//   - the check finds a building off the grid and a unit in an add-on spot
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "addon-t085") : "";
const POOL = path.resolve(__dirname, "..", "..", "base_maps", "original");
const BASE = "(4)Original_Jungle.scx";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", cwd: DIR, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8") };
}

function units(scx) {
  const chk = scx + ".chk";
  assert.equal(scxTool("dump-chk", scx, chk).status, 0);
  const b = fs.readFileSync(chk);
  let u;
  for (let p = 0; p + 8 <= b.length;) {
    const n = b.toString("latin1", p, p + 4), s = b.readInt32LE(p + 4);
    if (n === "UNIT") u = b.subarray(p + 8, p + 8 + s);
    p += 8 + s;
  }
  const out = [];
  for (let o = 0; o + 36 <= u.length; o += 36) out.push({ x: u.readUInt16LE(o + 4), y: u.readUInt16LE(o + 6), id: u.readUInt16LE(o + 8), own: u.readUInt8(o + 16) });
  return out;
}

const ADDON = [106, 113, 114, 116];   // 4 x 3 tiles each
let built;

test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const spec = {
    missionId: "T085_TEST", title: "T085", description: "", outputFile: "T085_test.scx", missionType: "annihilation", baseMap: BASE,
    objectives: ["-"], briefing: { steps: [] }, forces: [{ name: "a" }, { name: "b" }],
    players: [
      { slot: 0, type: "Human", race: "Terran", force: 0, corner: "SW", units: [
        { unitId: 106 }, { unitId: 7, count: 6, dx: 140, dy: 10 },   // SCVs asked right of the command center: its add-on spot
        { unitId: 113, dx: 250, dy: -200 }, { unitId: 114, dx: 250, dy: -380 }, { unitId: 116, dx: 250, dy: -560 },
        { unitId: 106, dx: 490, dy: -40 }, { unitId: 113, dx: 490, dy: -330 }, { unitId: 109, dx: 330, dy: -40 }
      ] },
      { slot: 3, type: "Computer", race: "Terran", force: 1, corner: "NE", aiScript: "", units: [{ unitId: 109 }] }
    ],
    typeConfig: { victoryDestroyOwners: [3] }
  };
  fs.writeFileSync(path.join(DIR, "spec.json"), JSON.stringify(spec));
  const r = scxTool("build-spec", path.join(DIR, "spec.json"), POOL, DIR);
  assert.equal(r.status, 0, r.out);
  built = path.join(DIR, "T085_test.scx");
});

test("buildings are put on the tile grid with their add-on spots empty, on a map without layers (T085)", { skip: !enabled }, () => {
  const all = units(built);
  const mine = all.filter(u => u.own === 0 && [...ADDON, 109].includes(u.id));
  assert.equal(mine.filter(u => ADDON.includes(u.id)).length, 6);
  for (const u of mine) {
    const [hw, hh] = u.id === 109 ? [48, 32] : [64, 48];
    assert.equal((u.x - hw) % 32, 0, `${u.id} at ${u.x},${u.y}: x off the grid`);
    assert.equal((u.y - hh) % 32, 0, `${u.id} at ${u.x},${u.y}: y off the grid`);
  }
  for (const u of mine.filter(u => ADDON.includes(u.id))) {
    const l = u.x + 64, t = u.y + 48 - 64;   // the add-on's 2 x 2 tiles: right of it, along its bottom edge
    const inSpot = all.filter(q => q !== u && q.id !== 214 && q.x + 16 > l && q.x - 16 < l + 64 && q.y + 16 > t && q.y - 16 < t + 64);
    assert.deepEqual(inSpot, [], `add-on spot of ${u.id} at ${u.x},${u.y}`);
  }
  const check = scxTool("check-mission", built, path.join(POOL, BASE));
  assert.match(check.out, /문제 없음/, check.out);
});

test("the check finds a building off the grid and a unit in an add-on spot (T085)", { skip: !enabled }, () => {
  const cc = units(built).find(u => u.own === 0 && u.id === 106);
  const out = path.join(DIR, "changed.scx");
  const r = scxTool("paint-terrain", built, out, "unit:113:0:2000:2000", `unit:7:0:${cc.x + 96}:${cc.y + 16}`);
  assert.equal(r.status, 0, r.out);
  const check = scxTool("check-mission", out, path.join(POOL, BASE)).out;
  assert.match(check, /P1 건물 113이 \(2000,2000\)에서 타일 격자 밖/, check);
  assert.match(check, new RegExp(`P1 건물 106\\(${cc.x},${cc.y}\\)의 애드온 자리에 P1 유닛 7`), check);
});
