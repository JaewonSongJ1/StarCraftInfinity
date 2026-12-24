// T077: POST /api/settings changes only the fields the body has. Before, one "ai…" field (aiThinkingLevel alone)
// replaced the whole AI block and wiped the saved API key; a body without the folders reset them.
//   - aiQuality alone (T102; aiThinkingLevel before) keeps the key, provider, model, base URL and map-image switch,
//     and the old aiThinkingLevel of the file is not written again
//   - the folders alone (the settings screen) keep every AI field
//   - aiModel alone keeps the key
//   - the key is cleared only on purpose ("aiApiKey": "")
//   - a body that is not a JSON object is refused and changes nothing
//   - the key never comes back in an answer (GET or POST; aiKeySaved says whether one is saved) nor in the log
// The test runs its own server on its own workspace, so it can read campaign/settings.json.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { call } = require("../helpers/api.cjs");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const KEY = "fake-key-T077-keep-me";

let WS, B, proc, LOG, SETTINGS, MAPS;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}
const saved = () => JSON.parse(fs.readFileSync(SETTINGS, "utf8").replace(/^\uFEFF/, ""));
// Property names as the server writes them, whatever their case.
const field = (o, name) => o[Object.keys(o).find(k => k.toLowerCase() === name.toLowerCase())];

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-t077");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  MAPS = path.join(WS, "profile", "Maps");
  fs.mkdirSync(MAPS, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  SETTINGS = path.join(WS, "campaign", "settings.json");
  fs.writeFileSync(SETTINGS, JSON.stringify({
    installDir: path.join(WS, "profile"), mapsDir: MAPS, replaysDir: path.join(MAPS, "Replays"), deployFolderName: "Keep",
    aiProvider: "gemini", aiApiKey: KEY, aiModel: "gemini-4-helium", aiBaseUrl: "", aiSendMapImage: false, aiThinkingLevel: "high"
  }, null, 2));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC|SCI_GEMINI)/i.test(k)) delete env[k];
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-t077.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port), "-debug=true"], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T077 test server did not start");
});

test.after(() => {
  if (proc && proc.exitCode === null) proc.kill();
});

async function post(body) {
  const r = await call(B, "POST", "/api/settings", { body });
  assert.ok(!r.text.includes(KEY), "the key is in the answer");
  return r;
}

test("aiQuality alone keeps the key, provider, model and the other fields; the old aiThinkingLevel goes", { skip: !enabled }, async () => {
  const r = await post({ aiQuality: "none" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.settings.aiApiKey, "");
  assert.equal(r.json.aiKeySaved, true);
  const s = saved();
  assert.equal(field(s, "aiApiKey"), KEY);
  assert.equal(field(s, "aiProvider"), "gemini");
  assert.equal(field(s, "aiModel"), "gemini-4-helium");
  assert.equal(field(s, "aiSendMapImage"), false);
  assert.equal(field(s, "aiQuality"), "none");
  assert.equal(field(s, "aiThinkingLevel"), undefined);
  assert.equal(field(s, "mapsDir"), MAPS);
  assert.equal(field(s, "deployFolderName"), "Keep");
});

test("the folders alone (the settings screen) keep every AI field", { skip: !enabled }, async () => {
  const other = path.join(WS, "profile", "Maps2");
  const r = await post({ installDir: path.join(WS, "profile"), mapsDir: other, replaysDir: path.join(other, "Replays") });
  assert.equal(r.status, 200, r.text);
  const s = saved();
  assert.equal(field(s, "mapsDir"), other);
  assert.equal(field(s, "aiApiKey"), KEY);
  assert.equal(field(s, "aiProvider"), "gemini");
  assert.equal(field(s, "aiModel"), "gemini-4-helium");
  assert.equal(field(s, "aiQuality"), "none");
  assert.equal(field(s, "aiSendMapImage"), false);
});

test("aiModel alone changes the model and keeps the key", { skip: !enabled }, async () => {
  const r = await post({ AIMODEL: "gemini-3.5-flash-lite" });   // names match without regard to case
  assert.equal(r.status, 200, r.text);
  const s = saved();
  assert.equal(field(s, "aiModel"), "gemini-3.5-flash-lite");
  assert.equal(field(s, "aiApiKey"), KEY);
  assert.equal(field(s, "aiProvider"), "gemini");
});

test("GET /api/settings hides the key and says one is saved", { skip: !enabled }, async () => {
  const r = await call(B, "GET", "/api/settings");
  assert.equal(r.status, 200, r.text);
  assert.ok(!r.text.includes(KEY), "the key is in the answer");
  assert.equal(r.json.settings.aiApiKey, "");
  assert.equal(r.json.aiKeySaved, true);
  assert.equal(r.json.settings.aiModel, "gemini-3.5-flash-lite");
});

test("a body that is not a JSON object is refused and changes nothing", { skip: !enabled }, async () => {
  const before = fs.readFileSync(SETTINGS, "utf8");
  for (const raw of ["[1,2]", "not json", "\"text\"", "{\"aiSendMapImage\":\"yes\"}"]) {
    const res = await fetch(B + "/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: raw });
    const text = await res.text();
    assert.equal(res.status, 400, `${raw}: ${text}`);
    assert.ok(!text.includes(KEY));
  }
  assert.equal(fs.readFileSync(SETTINGS, "utf8"), before);
});

test("the key is cleared only on purpose, with an empty aiApiKey", { skip: !enabled }, async () => {
  const r = await post({ aiApiKey: "" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.aiKeySaved, false);
  const s = saved();
  assert.equal(field(s, "aiApiKey"), "");
  assert.equal(field(s, "aiModel"), "gemini-3.5-flash-lite");
  await new Promise(res => setTimeout(res, 300));
  assert.ok(!fs.readFileSync(LOG, "utf8").includes(KEY), "the key is in the server log");
});
