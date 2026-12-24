// T148: the 2001 starleague's four maps live with their scenario (scenarios/starleague_2001/maps), each with its
// terrain layers. They are the original files (byte for byte), stay out of the ordinary missions' map pools, and go
// into the Docker image and the release with the scenarios folder.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const MAPS = path.join(ROOT, "scenarios", "starleague_2001", "maps");
const BASE = path.join(ROOT, "base_maps", "original");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const B = baseUrl("SCI_LOCAL_BASE");
const USER = { "X-User-Id": "starleaguemaps" };

// SHA-256 of the maps as they are in the official map archive (2001 folder; the .scm files are Brood War maps inside)
const ORIGINAL = {
  "ragnarok.scx": "4bc296339beccde4be5526f95cd30290307a7210040c80170469e133afe7f8a0",              // (4)The Ragnarok 1.0.scx
  "neo_legacy_of_char.scx": "6b703dd2fa15787fd7bbe91d8dfb523ce66a145f39a974f619f59d1d7d4fc144",    // (4)Neo Legacy Of Char 2.0.scm
  "neo_hall_of_valhalla.scx": "a5c100f38250c31e7f0430502616a401877d4e07cde151ca17e0717e7f0f8f50",  // (4)Neo Hall Of Valhalla 2.0.scm
  "neo_jungle_story.scx": "dc1d2178ee3b7403815b64eca1d68923b865402ae0505355a4a6f37164673b7e",      // (4)Neo Jungle Story 2.1.scm
};
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

test("the starleague maps are the original files, each with its terrain layers (T148)", () => {
  const files = fs.readdirSync(MAPS).sort();
  assert.deepEqual(files, Object.keys(ORIGINAL).flatMap(f => [f, f.replace(/\.scx$/, ".layers")]).sort());
  for (const [file, hash] of Object.entries(ORIGINAL)) {
    assert.match(file, /^[a-z0-9_]+\.scx$/);
    assert.equal(sha(path.join(MAPS, file)), hash, `${file} is not the original map`);
  }
});

test("each map's layers belong to it (T148)", { skip: !SCXTOOL || !fs.existsSync(SCXTOOL) }, () => {
  for (const file of Object.keys(ORIGINAL)) {
    const r = spawnSync("dotnet", [SCXTOOL, "layers-check", path.join(MAPS, file)], { encoding: "utf8" });
    assert.equal(r.stdout.trim(), "1", `${file}: its .layers is not for this map`);
  }
});

test("the starleague maps are not in the ordinary missions' map pool (T148)", async () => {
  const hashes = new Set(Object.values(ORIGINAL));
  for (const f of fs.readdirSync(BASE).filter(f => f.endsWith(".scx")))
    assert.ok(!hashes.has(sha(path.join(BASE, f))), `${f} in base_maps/original is a starleague map`);
  const catalog = fs.readFileSync(path.join(BASE, "catalog.json"), "utf8");
  for (const f of Object.keys(ORIGINAL)) assert.ok(!catalog.includes(f), `${f} in the catalog`);
  // missions the server makes take their maps from the pool only, though the workspace has the scenario's maps
  if (!LOCAL_WS) return;
  assert.ok(fs.existsSync(path.join(LOCAL_WS, "scenarios", "starleague_2001", "maps", "ragnarok.scx")), "the test workspace lacks the maps");
  for (const [scenarioId, race] of [["earth_invasion", "Zerg"], ["taros_iv", "Terran"], ["earth_invasion", "Protoss"]]) {
    await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
    try {
      const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId, race, missionLimit: 10 } });
      assert.equal(r.status, 200, r.text);
      assert.ok(!Object.keys(ORIGINAL).includes(r.json.baseMap) && fs.existsSync(path.join(BASE, r.json.baseMap)), `mission on ${r.json.baseMap}`);
    } finally {
      await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId } });
    }
  }
});

test("the Docker image and the release take the scenarios folder with its maps and layers (T148)", () => {
  assert.match(fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8"), /^COPY scenarios\/ /m);
  const ignore = fs.readFileSync(path.join(ROOT, ".dockerignore"), "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  for (const l of ignore) assert.ok(!/scenarios|\.scx|\.layers|maps/.test(l), `.dockerignore leaves out ${l}`);
  assert.match(fs.readFileSync(path.join(ROOT, "scripts", "build-release.ps1"), "utf8"), /Copy-Item -Recurse \(Join-Path \$Root "scenarios"\)/);
  const git = spawnSync("git", ["check-ignore", "-q", path.join(MAPS, "ragnarok.layers")], { cwd: ROOT });
  assert.equal(git.status, 1, "Git ignores the scenario's .layers");
});
