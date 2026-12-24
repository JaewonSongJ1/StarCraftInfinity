// T017/T023 review: base maps made by the older generator had an all-zero VCOD (StarCraft refused the map)
// and resource amounts not marked valid (every mineral field held 0). The mission builder repairs both,
// so a mission built on such a map must come out playable. Runs its own local server whose base maps
// are turned back into the old form; the shared servers keep the current maps.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const USER = { "X-User-Id": "oldmaps" };
const STANDARD_VCOD_SHA256 = "c13ca25290b5d075eae9705d68a7b8c30af498c36c10e138627f8b49b795392f";

let proc, B, WS;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// Our maps keep scenario.chk uncompressed right after the 32-byte MPQ header, so sections can be
// edited in place when their length does not change.
function sections(buf) {
  const out = new Map();
  let p = 32;
  while (p + 8 <= buf.length) {
    const name = buf.toString("latin1", p, p + 4);
    const len = buf.readInt32LE(p + 4);
    if (!/^[A-Za-z0-9 ]{4}$/.test(name) || len < 0 || p + 8 + len > buf.length) break;
    out.set(name, { start: p + 8, len });
    if (name === "STRx") break;
    p += 8 + len;
  }
  return out;
}

// The old generator's output: VCOD all zero with 16 NOP opcodes, resources marked 0x08 (energy).
function makeOld(file) {
  const buf = fs.readFileSync(file);
  const s = sections(buf);
  const v = s.get("VCOD");
  buf.fill(0, v.start, v.start + 1024);
  buf.fill(0x08, v.start + 1024, v.start + 1040);
  const u = s.get("UNIT");
  for (let i = u.start; i + 36 <= u.start + u.len; i += 36) {
    if ([176, 177, 178, 188].includes(buf.readUInt16LE(i + 8))) {
      buf.writeUInt16LE(0, i + 12);
      buf.writeUInt16LE(0x08, i + 14);
    }
  }
  fs.writeFileSync(file, buf);
}

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-oldmaps");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  // our own uncompressed fixture maps as this server's pool: their sections can be edited in place (T125)
  const maps = path.join(WS, "base_maps", "original");
  fs.rmSync(maps, { recursive: true, force: true });
  fs.cpSync(path.resolve(__dirname, "..", "fixtures", "maps"), maps, { recursive: true });
  for (const f of fs.readdirSync(maps).filter(f => f.endsWith(".scx"))) makeOld(path.join(maps, f));
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({
    installDir: path.join(WS, "no-starcraft"), mapsDir: path.join(WS, "no-starcraft", "Maps"),
    replaysDir: path.join(WS, "no-starcraft", "Maps", "Replays"), deployFolderName: "TestCampaign", aiProvider: "none"
  }, null, 2));

  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  const port = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-oldmaps.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("old-base-maps test server did not start");
});

test.after(() => { if (proc && proc.exitCode === null) proc.kill(); });

test("a mission built on an old base map gets the standard VCOD and readable minerals", { skip: !enabled }, async () => {
  // The workspace maps really are the old form, or this test would prove nothing.
  const sample = fs.readFileSync(path.join(WS, "base_maps", "original", "(4)Original_Ashworld.scx"));
  const sv = sections(sample).get("VCOD");
  assert.notEqual(crypto.createHash("sha256").update(sample.subarray(sv.start, sv.start + sv.len)).digest("hex"), STANDARD_VCOD_SHA256);

  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
  const r = await call(B, "POST", "/api/start-campaign", { headers: USER, body: { scenarioId: "taros_iv", race: "Terran", missionLimit: 10 } });
  assert.equal(r.status, 200, r.text);
  const dl = await call(B, "GET", r.json.downloadUrl, { headers: USER, raw: true });
  assert.equal(dl.status, 200);

  const s = sections(dl.bytes);
  const v = s.get("VCOD");
  assert.equal(crypto.createHash("sha256").update(dl.bytes.subarray(v.start, v.start + v.len)).digest("hex"), STANDARD_VCOD_SHA256,
    `mission on ${r.json.baseMap}: VCOD was not replaced`);
  const u = s.get("UNIT");
  let resources = 0;
  for (let i = u.start; i + 36 <= u.start + u.len; i += 36) {
    if (![176, 177, 178, 188].includes(dl.bytes.readUInt16LE(i + 8))) continue;
    resources++;
    assert.ok(dl.bytes.readUInt16LE(i + 14) & 0x10, `mission on ${r.json.baseMap}: a resource amount is still not marked valid`);
  }
  assert.ok(resources > 0, "the mission has no resources");
  await call(B, "POST", "/api/reset-campaign", { headers: USER, body: { scenarioId: "taros_iv" } });
});
