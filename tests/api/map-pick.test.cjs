// Base map pool: the feature catalog (base_maps/original/catalog.json) and mission-aware map picking.
// Uses its own local test account (X-User-Id) and restores the catalog afterwards, so it can run
// alongside local.test.cjs against the same local server. It plays Protoss because missions are built
// into a shared output/ folder under "<mission>_<race>_<type>.scx"; local.test.cjs plays Terran.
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
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: SCENARIO, race: "Protoss", missionLimit: 10 } });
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
