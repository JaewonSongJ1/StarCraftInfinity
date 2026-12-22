// Base map pool: the feature catalog (base_maps/original/catalog.json) and mission-aware map picking.
// Uses its own local test account (X-User-Id) and restores the catalog afterwards, so it can run
// alongside local.test.cjs against the same local server. Both play Terran: since T014 each mission is
// built in a folder of its own, so the same mission name at the same moment no longer collides.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl, call } = require("../helpers/api.cjs");

const B = baseUrl("SCI_LOCAL_BASE");
const WS = process.env.SCI_LOCAL_WS;
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const WS_CATALOG = path.join(WS, "base_maps", "original", "catalog.json");
const USER = { "X-User-Id": "maptest" };
const SCENARIO = "earth_invasion";

function readCatalog(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Rewrites the test workspace catalog for one test and always puts the original back.
async function withCatalog(mutate, fn) {
  const original = fs.readFileSync(WS_CATALOG, "utf8");
  const cat = JSON.parse(original);
  mutate(cat);
  fs.writeFileSync(WS_CATALOG, JSON.stringify(cat, null, 2));
  try {
    await fn(cat);
  } finally {
    fs.writeFileSync(WS_CATALOG, original);
  }
}

async function startCampaign() {
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: SCENARIO } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SCENARIO, race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

test("the committed catalog lists exactly the maps in base_maps/original", () => {
  const files = fs.readdirSync(REPO_MAPS).filter(f => f.toLowerCase().endsWith(".scx")).sort();
  const cat = readCatalog(path.join(REPO_MAPS, "catalog.json"));
  assert.deepEqual(cat.maps.map(m => m.file).sort(), files, "run: ScxTool catalog-base-maps base_maps/original");
  for (const m of cat.maps) {
    assert.ok(m.tileset, `${m.file}: tileset`);
    assert.ok(m.startLocations >= 3, `${m.file}: needs at least 3 start locations for 3-way missions`);
    assert.ok(Array.isArray(m.tags) && m.tags.includes(m.terrain), `${m.file}: tags`);
  }
});

test("mission responses report the chosen base map and why", async () => {
  const r = await startCampaign();
  assert.ok(r.baseMap && r.baseMap.endsWith(".scx"), JSON.stringify(r.baseMap));
  assert.ok(r.baseMapReason, "missing baseMapReason");
});

test("maps with too few start locations are not picked", async () => {
  await withCatalog(cat => {
    cat.maps.forEach((m, i) => { m.startLocations = i === 2 ? 4 : 2; });
  }, async cat => {
    const only = cat.maps[2].file;
    const r = await startCampaign();
    assert.equal(r.baseMap, only);
  });
});

test("tags matching the city win over plain maps", async () => {
  // earth_invasion's opening cities carry strategic tags; give one map every tag a city can match.
  await withCatalog(cat => {
    cat.maps.forEach((m, i) => {
      m.tileset = "Test";
      m.tags = i === 4 ? ["choke", "fortress", "rich", "island", "coastal", "open"] : ["open"];
    });
  }, async cat => {
    const tagged = cat.maps[4].file;
    const r = await startCampaign();
    const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: USER });
    const nodeId = st.json.worldState.selectedNodeId;
    const def = JSON.parse(fs.readFileSync(path.join(WS, "scenarios", SCENARIO, "scenario.json"), "utf8"));
    const node = def.nodes.find(n => n.id === nodeId);
    const cityHasTag = node && ((node.strategicTags || []).length > 0 || node.isIsland);
    if (cityHasTag) assert.equal(r.baseMap, tagged, `city ${nodeId} tags ${JSON.stringify(node.strategicTags)}: ${r.baseMapReason}`);
    else assert.ok(r.baseMap, "picked a map for an untagged city");
  });
});

test("the next mission avoids the map just played", async () => {
  await withCatalog(cat => {
    cat.maps.forEach((m, i) => {
      m.startLocations = i < 2 ? 4 : 2; // only two eligible maps, otherwise identical
      m.tileset = "Test";
      m.tags = ["open"];
    });
  }, async cat => {
    const eligible = cat.maps.slice(0, 2).map(m => m.file);
    const first = await startCampaign();
    assert.ok(eligible.includes(first.baseMap), first.baseMap);

    const qs = new URLSearchParams({ scenarioId: SCENARIO, debugWin: "true", missionLimit: "10" });
    const win = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SCENARIO, outcome: "victory", mode: "analyze", missionLimit: 10 } });
    assert.equal(win.status, 200, win.text);
    const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: USER });
    const target = st.json.worldState.selectedNodeId;
    const nq = new URLSearchParams({ scenarioId: SCENARIO, nodeId: target, missionLimit: "10", enableVoice: "false" });
    const next = await call(B, "POST", `/api/generate-next-mission?${nq}`, { headers: USER, body: { scenarioId: SCENARIO, nodeId: target, missionLimit: 10, enableVoice: false } });
    assert.equal(next.status, 200, next.text);
    assert.ok(eligible.includes(next.json.baseMap), next.json.baseMap);
    assert.notEqual(next.json.baseMap, first.baseMap, `repeated ${first.baseMap}: ${next.json.baseMapReason}`);
  });
});

test("a map is never played twice in a row over a long campaign", async () => {
  // Two eligible maps: from the third mission on, a reused map must count as "just played" again.
  await withCatalog(cat => {
    cat.maps.forEach((m, i) => {
      m.startLocations = i < 2 ? 4 : 2;
      m.tileset = "Test";
      m.tags = ["open"];
    });
  }, async () => {
    const played = [(await startCampaign()).baseMap];
    for (let n = 2; n <= 5; n++) {
      const qs = new URLSearchParams({ scenarioId: SCENARIO, debugWin: "true", missionLimit: "10" });
      const win = await call(B, "POST", `/api/complete-mission?${qs}`, { headers: USER, body: { scenarioId: SCENARIO, outcome: "victory", mode: "analyze", missionLimit: 10 } });
      assert.equal(win.status, 200, win.text);
      const st = await call(B, "GET", `/api/scenario-state?scenarioId=${SCENARIO}`, { headers: USER });
      if (st.json.worldState.endingReached) break;
      const target = st.json.worldState.selectedNodeId;
      const nq = new URLSearchParams({ scenarioId: SCENARIO, nodeId: target, missionLimit: "10", enableVoice: "false" });
      const next = await call(B, "POST", `/api/generate-next-mission?${nq}`, { headers: USER, body: { scenarioId: SCENARIO, nodeId: target, missionLimit: 10, enableVoice: false } });
      assert.equal(next.status, 200, next.text);
      played.push(next.json.baseMap);
    }
    assert.ok(played.length >= 4, `only ${played.length} missions: ${played}`);
    for (let i = 1; i < played.length; i++) assert.notEqual(played[i], played[i - 1], `mission ${i + 1} repeated: ${played.join(" > ")}`);
  });
});

test("without a catalog the server still picks a map the old way", async () => {
  const original = fs.readFileSync(WS_CATALOG, "utf8");
  fs.rmSync(WS_CATALOG);
  try {
    const r = await startCampaign();
    assert.ok(r.baseMap && r.baseMap.endsWith(".scx"));
    assert.match(r.baseMapReason, /맵 목록 없음/);
  } finally {
    fs.writeFileSync(WS_CATALOG, original);
  }
});

// ---------------------------------------------------------------- varied map pool (T007)

const LEGACY_MAPS = ["Twilight", "Badlands", "Ashworld", "Jungle", "Desert", "Ice"].map(t => `(4)Original_${t}.scx`);
// run.cjs builds the server into <tmp>/server next to the workspaces.
const SCXTOOL = path.join(WS, "..", "server", "ScxTool.dll");

function scxTool(...args) {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout;
}

// Start-location cells ("S") of `ScxTool preview-base-map`, one cell per 2x2 tiles.
function previewOf(file) {
  const lines = scxTool("preview-base-map", file).trimEnd().split(/\r?\n/);
  const [, w, h] = lines[0].match(/\((\d+)x(\d+),/);
  const starts = [];
  lines.slice(1).forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "S") starts.push(`${x},${y}`); }));
  return { width: Number(w), height: Number(h), starts };
}

test("the pool has varied maps and keeps the six original file names", () => {
  const cat = readCatalog(path.join(REPO_MAPS, "catalog.json"));
  const files = cat.maps.map(m => m.file);
  for (const f of LEGACY_MAPS) assert.ok(files.includes(f), `missing ${f} (running campaigns point at it)`);
  assert.ok(cat.maps.length - LEGACY_MAPS.length >= 30, `only ${cat.maps.length - LEGACY_MAPS.length} new maps`);

  const set = key => new Set(cat.maps.map(key));
  for (const size of [96, 128, 192]) assert.ok(set(m => m.width).has(size), `no ${size}x${size} map`);
  for (const n of [3, 4]) assert.ok(set(m => m.startLocations).has(n), `no ${n}-start map`);
  for (const t of ["open", "choke", "fortress"]) assert.ok(set(m => m.terrain).has(t), `no ${t} map`);
  for (const tag of ["rich", "scarce", "small", "large"]) assert.ok(cat.maps.some(m => m.tags.includes(tag)), `no map tagged ${tag}`);
  for (const ts of ["Badlands", "Ashworld", "Jungle", "Desert", "Ice", "Twilight"]) {
    assert.ok(cat.maps.filter(m => m.tileset === ts).length >= 6, `${ts}: fewer than 6 maps`);
  }
  // Walls are obstacles, not income: a choke/fortress map has walls, an open one has none.
  for (const m of cat.maps) {
    if (m.terrain === "open") assert.equal(m.neutralObstacles, 0, m.file);
    else assert.ok(m.neutralObstacles >= 8 || m.terrain === "fortress", m.file);
  }
});

for (const pick of [
  { why: "a 3-start small map", match: m => m.startLocations === 3 && m.width === 96 },
  { why: "a large map", match: m => m.width === 192 && m.startLocations === 4 },
  { why: "a fortress map", match: m => m.terrain === "fortress" && m.width === 128 }
]) {
  test(`missions build on ${pick.why} with one start per player, inside the map`, async () => {
    if (!fs.existsSync(SCXTOOL)) return; // only under tests/run.cjs
    let target;
    await withCatalog(cat => {
      target = cat.maps.find(pick.match);
      assert.ok(target, `no catalog map for ${pick.why}`);
      cat.maps.forEach(m => { if (m !== target) m.startLocations = 2; });
    }, async () => {
      const r = await startCampaign();
      assert.equal(r.baseMap, target.file);

      const dl = await call(B, "GET", r.downloadUrl, { headers: USER, raw: true });
      assert.equal(dl.status, 200);
      const out = path.join(WS, "varied-map-check.scx");
      fs.writeFileSync(out, dl.bytes);
      try {
        const players = (scxTool("verify", out).match(/Owner +[0-7]: .*id214x1/g) || []).length;
        assert.ok(players >= 3, `start locations for ${players} players`);

        const mission = previewOf(out);
        const base = previewOf(path.join(REPO_MAPS, target.file));
        assert.equal(mission.width, target.width, "mission keeps the base map size");
        assert.equal(new Set(mission.starts).size, players, `two players share a start: ${mission.starts}`);
        // Players with a base take the map's real start locations before any stand-in spot is used.
        const onReal = mission.starts.filter(s => base.starts.includes(s)).length;
        assert.equal(onReal, Math.min(players, base.starts.length), `real starts used: ${onReal}`);
      } finally {
        fs.rmSync(out, { force: true });
      }
    });
  });
}
