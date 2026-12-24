// Map header check (T017): StarCraft refuses a map whose VCOD section does not verify, and showed
// "이 시나리오는 스타크래프트 확장팩에서 사용 가능합니다" for every generated mission. Every committed base
// map and every mission the server builds must carry the Brood War type/version sections and the
// standard VCOD table that official maps carry, and resource fields StarCraft reads as non-zero (T023:
// without the "resource amount is valid" bit 0x10 every mineral field held 0). A mineral the base map itself
// holds at 0 in the same spot is the map maker's wall (T141: Avalon has 56 at its edges) and stays 0.
// Uses its own local test account (X-User-Id), so it can run alongside the other local tests.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
// our own uncompressed maps (T125: the base maps are now community maps, which the builder repairs instead)
const FIXTURE_MAPS = path.resolve(__dirname, "..", "fixtures", "maps");
const BASE_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "scx-header") : "";
const WALL_MAP = "(4)Avalon0.92_4002b1d9c8.scx";
const USER = { "X-User-Id": "scxheader" };
const SCENARIO = "earth_invasion";

// SHA-256 of the 1040-byte VCOD section found in official StarCraft maps.
const STANDARD_VCOD_SHA256 = "c13ca25290b5d075eae9705d68a7b8c30af498c36c10e138627f8b49b795392f";

// Our maps are written uncompressed, so scenario.chk starts right after the 32-byte MPQ header.
function chkSections(scx, label) {
  assert.equal(scx.toString("latin1", 0, 4), "MPQ\x1a", `${label}: not an MPQ archive`);
  // a mission keeps its base map's section order (T125: community maps start with VER, TYPE or others)
  assert.match(scx.toString("latin1", 32, 36), /^[A-Z][A-Za-z0-9 ]{3}$/, `${label}: scenario.chk is not stored uncompressed at offset 32`);
  const sections = new Map();
  let p = 32;
  while (p + 8 <= scx.length) {
    const name = scx.toString("latin1", p, p + 4);
    const len = scx.readInt32LE(p + 4);
    if (len < 0 || p + 8 + len > scx.length) break;
    // a protected map's junk sections (names like "??~{") are carried into the mission; StarCraft skips them too
    if (/^[A-Za-z0-9 ]{4}$/.test(name)) sections.set(name, scx.subarray(p + 8, p + 8 + len));
    if (name === "STRx") break; // our writer puts STRx last
    p += 8 + len;
  }
  return sections;
}

function assertBroodWarHeader(scx, label) {
  const s = chkSections(scx, label);
  assert.equal(s.get("TYPE")?.toString("latin1"), "RAWB", `${label}: TYPE`);
  assert.ok([205, 206].includes(s.get("VER ")?.readUInt16LE(0)), `${label}: VER`);
  assert.equal(s.get("IVE2")?.readUInt16LE(0), 11, `${label}: IVE2`);
  const vcod = s.get("VCOD");
  assert.ok(vcod, `${label}: no VCOD`);
  assert.equal(vcod.length, 1040, `${label}: VCOD length`);
  assert.equal(crypto.createHash("sha256").update(vcod).digest("hex"), STANDARD_VCOD_SHA256,
    `${label}: VCOD is not the standard table (StarCraft will refuse the map)`);
  assert.ok(s.has("STRx"), `${label}: section walk did not reach STRx`);
}

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
}

const RESOURCE_IDS = [176, 177, 178, 188];
const spotKey = (unit, i) => `${unit.readUInt16LE(i + 8)}@${unit.readUInt16LE(i + 4)},${unit.readUInt16LE(i + 6)}`;

// How many resources of each kind the base map holds at 0 in each spot ("177@3168,3856" -> 3). The base map
// is compressed, so ScxTool reads its scenario.chk.
function baseMapZeros(baseMap) {
  const zeros = new Map();
  const file = path.join(BASE_MAPS, baseMap || "");
  if (!baseMap || !SCXTOOL || !fs.existsSync(file)) return zeros;
  fs.mkdirSync(DIR, { recursive: true });
  const chk = path.join(DIR, `base-${process.hrtime.bigint()}.chk`);
  scxTool("dump-chk", file, chk);
  const b = fs.readFileSync(chk);
  fs.rmSync(chk);
  for (let p = 0; p + 8 <= b.length;) {
    const name = b.toString("latin1", p, p + 4), len = b.readInt32LE(p + 4);
    if (len < 0 || p + 8 + len > b.length) break;
    if (name === "UNIT") {
      const unit = b.subarray(p + 8, p + 8 + len);
      for (let i = 0; i + 36 <= unit.length; i += 36)
        if (RESOURCE_IDS.includes(unit.readUInt16LE(i + 8)) && unit.readUInt32LE(i + 20) === 0)
          zeros.set(spotKey(unit, i), (zeros.get(spotKey(unit, i)) || 0) + 1);
    }
    p += 8 + len;
  }
  return zeros;
}

// Every mineral field (176-178) and geyser (188) has an amount and marks it valid. The only 0 allowed is one
// the base map holds at 0 in the same spot (baseZeros from baseMapZeros); returns how many of those it met.
function assertResources(scx, label, { requireSome, baseZeros = new Map() }) {
  const unit = chkSections(scx, label).get("UNIT");
  assert.ok(unit, `${label}: no UNIT`);
  const left = new Map(baseZeros);
  let count = 0, walls = 0;
  for (let i = 0; i + 36 <= unit.length; i += 36) {
    const id = unit.readUInt16LE(i + 8);
    if (!RESOURCE_IDS.includes(id)) continue;
    count++;
    const amount = unit.readUInt32LE(i + 20), valid = unit.readUInt16LE(i + 14);
    if (amount === 0 && left.get(spotKey(unit, i)) > 0) { left.set(spotKey(unit, i), left.get(spotKey(unit, i)) - 1); walls++; }
    else assert.ok(amount > 0, `${label}: resource unit ${id} at #${i / 36} has amount 0`);
    assert.ok(valid & 0x10, `${label}: resource unit ${id} at #${i / 36} does not mark its amount valid (0x${valid.toString(16)})`);
  }
  if (requireSome) assert.ok(count > 0, `${label}: no resources`);
  return walls;
}

test("every fixture map of ours has minerals and gas StarCraft will read (T023)", () => {
  const files = fs.readdirSync(FIXTURE_MAPS).filter(f => f.toLowerCase().endsWith(".scx"));
  for (const f of files) assertResources(fs.readFileSync(path.join(FIXTURE_MAPS, f)), f, { requireSome: true });
});

test("every fixture map of ours carries the Brood War header and the standard VCOD", () => {
  const files = fs.readdirSync(FIXTURE_MAPS).filter(f => f.toLowerCase().endsWith(".scx"));
  assert.ok(files.length >= 6, `expected the fixture maps, found ${files.length}`);
  for (const f of files) assertBroodWarHeader(fs.readFileSync(path.join(FIXTURE_MAPS, f)), f);
});

test("a mission the server builds carries the Brood War header and the standard VCOD", async () => {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SCENARIO } });
  try {
    const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SCENARIO, race: "Zerg", missionLimit: 10 } });
    assert.equal(r.status, 200, r.text);
    assert.ok(r.json.downloadUrl, JSON.stringify(r.json));
    const dl = await call(B, "GET", r.json.downloadUrl, { headers: USER, raw: true });
    assert.equal(dl.status, 200);
    assertBroodWarHeader(dl.bytes, `mission ${r.json.baseMap}`);
    assertResources(dl.bytes, `mission ${r.json.baseMap}`, { requireSome: true, baseZeros: baseMapZeros(r.json.baseMap) });
  } finally {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SCENARIO } });
  }
});

// T141: the seed decides the start map, so the wall path is checked on Avalon every run. Its 56 mineral walls
// at the map edges stay 0, the fields players mine near the starts keep their amounts, and a 0 anywhere else
// (here: a mined field set to 0) still fails.
test("a mission on Avalon keeps the base map's 0-mineral walls and nothing else at 0 (T141)", { skip: !LOCAL_WS }, () => {
  const baseZeros = baseMapZeros(WALL_MAP);
  assert.equal([...baseZeros.values()].reduce((a, b) => a + b, 0), 56, `${WALL_MAP}: walls ${JSON.stringify([...baseZeros])}`);
  const spec = {
    missionId: "T141_M01", title: "벽 미네랄", description: "유형: 전면 섬멸전", outputFile: "T141_M01.scx",
    missionType: "annihilation", baseMap: WALL_MAP, objectives: ["[주 목표]", "- 적 기지 파괴"],
    forces: [{ name: "아군", allied: true }, { name: "적" }],
    players: [
      { slot: 0, type: "Human", race: "Terran", force: 0, corner: "Random", units: [{ unitId: 106 }, { unitId: 7, count: 4 }] },
      { slot: 1, type: "Computer", race: "Zerg", force: 1, corner: "Random", aiScript: "ZMCx", units: [{ unitId: 131 }] }
    ],
    typeConfig: { victoryDestroyOwners: [1] }
  };
  fs.mkdirSync(DIR, { recursive: true });
  const specFile = path.join(DIR, "t141-spec.json");
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
  scxTool("build-spec", specFile, BASE_MAPS, DIR);
  const scx = fs.readFileSync(path.join(DIR, "T141_M01.scx"));
  assertBroodWarHeader(scx, `mission ${WALL_MAP}`);
  assert.equal(assertResources(scx, `mission ${WALL_MAP}`, { requireSome: true, baseZeros }), 56, "the walls did not all stay");

  // the fields players mine are not walls: every start has minerals with amounts within 12 tiles
  const unit = chkSections(scx, "mission").get("UNIT");
  const fields = [], hqs = [];
  for (let i = 0; i + 36 <= unit.length; i += 36) {
    const id = unit.readUInt16LE(i + 8), x = unit.readUInt16LE(i + 4), y = unit.readUInt16LE(i + 6);
    if ([176, 177, 178].includes(id) && unit.readUInt32LE(i + 20) > 64) fields.push([x, y]);
    if (id === 106 || id === 131) hqs.push([x, y]);
  }
  assert.equal(hqs.length, 2, "the mission has no command center and hatchery");
  for (const [x, y] of hqs)
    assert.ok(fields.filter(([fx, fy]) => Math.hypot(fx - x, fy - y) <= 12 * 32).length >= 6, `no minerals to mine near ${x},${y}`);

  // a field we leave at 0 outside the walls still fails
  const broken = Buffer.from(scx);
  const at = unit.byteOffset - scx.byteOffset;
  for (let i = 0; i + 36 <= unit.length; i += 36)
    if ([176, 177, 178].includes(unit.readUInt16LE(i + 8)) && unit.readUInt32LE(i + 20) > 64) { broken.writeUInt32LE(0, at + i + 20); break; }
  assert.throws(() => assertResources(broken, "broken", { requireSome: true, baseZeros }), /has amount 0/);
});
