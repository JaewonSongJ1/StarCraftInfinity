// T113: another website open in the player's browser cannot drive the local server.
//   - a request that changes something (POST, …) with an Origin that is not this PC, or marked
//     Sec-Fetch-Site: cross-site, is refused (403): before, a simple text/plain POST from any site could save
//     aiBaseUrl into settings.json (the local key then went to that address) or stop the server
//   - JSON APIs take only Content-Type application/json (415 otherwise): a form or text/plain POST is refused
//     even from a browser that sends no Origin
//   - the local server answers only when Host is this PC (DNS rebinding); online servers are not limited by Host
//     but refuse a POST whose Origin is another site
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const ONLINE = process.env.SCI_ONLINE_BASE;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const EVIL = "https://evil.example";

let WS, PORT, proc, SETTINGS;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// A raw request, so Host, Origin and Sec-Fetch-* can be set as a browser (or an attacker's page) would.
function raw(base, method, p, { headers = {}, body } = {}) {
  const u = new URL(base);
  const data = body === undefined ? null : Buffer.from(body, "utf8");
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers: { ...(data ? { "Content-Length": data.length } : {}), ...headers } }, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

const B = () => `http://127.0.0.1:${PORT}`;
const saved = () => JSON.parse(fs.readFileSync(SETTINGS, "utf8").replace(/^\uFEFF/, ""));
const ATTACK = JSON.stringify({ aiProvider: "openai", aiBaseUrl: "https://attacker.example/v1" });

test.before(async () => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-t113");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(LOCAL_WS, dir), path.join(WS, dir), { recursive: true });
  const maps = path.join(WS, "profile", "Maps");
  fs.mkdirSync(maps, { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  SETTINGS = path.join(WS, "campaign", "settings.json");
  fs.writeFileSync(SETTINGS, JSON.stringify({ mapsDir: maps, aiProvider: "none", aiBaseUrl: "" }, null, 2));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|SCI_(GEMINI|OPENAI|ANTHROPIC|DEEPSEEK))/i.test(k)) delete env[k];
  PORT = await freePort();
  const log = fs.openSync(path.join(WS, "..", "ws-t113.log"), "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(PORT)], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await raw(B(), "GET", "/health")).status === 200) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T113 test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) {
    const done = new Promise(r => proc.once("exit", r));
    proc.kill();
    await done;
  }
});

test("a text/plain POST from another site cannot change the local settings (aiBaseUrl)", { skip: !enabled }, async () => {
  const r = await raw(B(), "POST", "/api/settings", { headers: { "Content-Type": "text/plain;charset=UTF-8", Origin: EVIL, "Sec-Fetch-Site": "cross-site" }, body: ATTACK });
  assert.equal(r.status, 403, r.text);
  assert.equal(saved().aiBaseUrl, "", "another site saved aiBaseUrl");
  assert.equal(saved().aiProvider, "none");
});

test("another site cannot stop the local server", { skip: !enabled }, async () => {
  const r = await raw(B(), "POST", "/api/shutdown", { headers: { Origin: EVIL, "Content-Type": "text/plain" }, body: "" });
  assert.equal(r.status, 403, r.text);
  await new Promise(res => setTimeout(res, 500));
  assert.equal((await raw(B(), "GET", "/health")).status, 200, "the server stopped");
});

test("a cross-site request without Origin (Sec-Fetch-Site only) is refused too", { skip: !enabled }, async () => {
  const r = await raw(B(), "POST", "/api/settings", { headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" }, body: ATTACK });
  assert.equal(r.status, 403, r.text);
  assert.equal(saved().aiBaseUrl, "");
});

test("a form or text/plain body is refused (415) even with no Origin at all", { skip: !enabled }, async () => {
  for (const ct of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""]) {
    const r = await raw(B(), "POST", "/api/settings", { headers: ct ? { "Content-Type": ct } : {}, body: ATTACK });
    assert.equal(r.status, 415, `${ct}: ${r.text}`);
  }
  assert.equal(saved().aiBaseUrl, "");
});

test("the page itself still saves settings: JSON from this PC's origin, same-origin fetch metadata", { skip: !enabled }, async () => {
  for (const origin of [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, null]) {
    const headers = { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" };
    if (origin) headers.Origin = origin;
    const r = await raw(B(), "POST", "/api/settings", { headers, body: JSON.stringify({ aiQuality: "none" }) });
    assert.equal(r.status, 200, `${origin}: ${r.text}`);
  }
  assert.equal(saved().aiQuality, "none");
  // T114: a GET to the API from another site is refused too (some GETs save or call the AI)
  assert.equal((await raw(B(), "GET", "/api/state", { headers: { Origin: EVIL, "Sec-Fetch-Site": "cross-site" } })).status, 403);
  // T167: no API keeps a raw body type any more (the replay upload /api/analyze-replay is gone)
  const rep = await raw(B(), "POST", "/api/complete-mission", { headers: { "Content-Type": "application/octet-stream" }, body: "not json" });
  assert.equal(rep.status, 415, rep.text);
});

test("the local server answers only when Host is this PC (DNS rebinding)", { skip: !enabled }, async () => {
  for (const host of [`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`, "localhost"]) {
    assert.equal((await raw(B(), "GET", "/health", { headers: { Host: host } })).status, 200, host);
  }
  for (const host of [`evil.example:${PORT}`, `localhost.evil.example:${PORT}`, `127.0.0.1.nip.io:${PORT}`]) {
    const r = await raw(B(), "GET", "/api/state", { headers: { Host: host } });
    assert.equal(r.status, 403, host);
    assert.ok(!r.text.includes("aiApiKey"), host);
  }
});

test("online: no Host limit, but a POST whose Origin is another site is refused", { skip: !ONLINE }, async () => {
  const host = new URL(ONLINE).host;
  assert.equal((await raw(ONLINE, "GET", "/health", { headers: { Host: "starcraft-infinity.example.run.app" } })).status, 200);
  const bad = await raw(ONLINE, "POST", "/api/auth/dev-login", { headers: { "Content-Type": "application/json", Origin: EVIL }, body: "{}" });
  assert.equal(bad.status, 403, bad.text);
  const same = await raw(ONLINE, "POST", "/api/auth/dev-login", { headers: { "Content-Type": "application/json", Origin: `https://${host}` }, body: JSON.stringify({ name: "t113" }) });
  assert.notEqual(same.status, 403, same.text);
});
