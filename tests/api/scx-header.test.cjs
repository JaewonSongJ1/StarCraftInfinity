// Map header check (T017): StarCraft refuses a map whose VCOD section does not verify, and showed
// "이 시나리오는 스타크래프트 확장팩에서 사용 가능합니다" for every generated mission. Every committed base
// map and every mission the server builds must carry the Brood War type/version sections and the
// standard VCOD table that official maps carry, and resource fields StarCraft reads as non-zero (T023:
// without the "resource amount is valid" bit 0x10 every mineral field held 0).
// Uses its own local test account (X-User-Id), so it can run alongside the other local tests.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
// our own uncompressed maps (T125: the base maps are now community maps, which the builder repairs instead)
const FIXTURE_MAPS = path.resolve(__dirname, "..", "fixtures", "maps");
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

// Every mineral field (176-178) and geyser (188) has an amount and marks it valid.
function assertResources(scx, label, { requireSome }) {
  const unit = chkSections(scx, label).get("UNIT");
  assert.ok(unit, `${label}: no UNIT`);
  let count = 0;
  for (let i = 0; i + 36 <= unit.length; i += 36) {
    const id = unit.readUInt16LE(i + 8);
    if (![176, 177, 178, 188].includes(id)) continue;
    count++;
    const amount = unit.readUInt32LE(i + 20), valid = unit.readUInt16LE(i + 14);
    assert.ok(amount > 0, `${label}: resource unit ${id} at #${i / 36} has amount 0`);
    assert.ok(valid & 0x10, `${label}: resource unit ${id} at #${i / 36} does not mark its amount valid (0x${valid.toString(16)})`);
  }
  if (requireSome) assert.ok(count > 0, `${label}: no resources`);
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
    assertResources(dl.bytes, `mission ${r.json.baseMap}`, { requireSome: true });
  } finally {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SCENARIO } });
  }
});
