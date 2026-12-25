// T155: a server started earlier held port 5050 and the new one died without a word (the console just closed).
//   - a second server on a taken port ends with one line, exit code 3, and the reason in SCX_START_ERROR_FILE
//   - /health says it is ours (app) and how many requests are open (activeRequests)
//   - /api/shutdown waits for an open request to finish, so a mission being saved is not cut off
//   - Ctrl+C waits at most a few seconds (HostOptions.ShutdownTimeout), not .NET's 30
//   - the launcher frees the port before it rebuilds the server, never kills another program, and opens the
//     browser only once the server answers; StarCraftInfinity.exe is built from this source
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { baseUrl, call } = require("../helpers/api.cjs");

const ROOT = path.resolve(__dirname, "..", "..");
const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const LAUNCHER = fs.readFileSync(path.join(ROOT, "tools", "Launcher", "Program.cs"), "utf8");
const SERVER_SRC = fs.readFileSync(path.join(ROOT, "tools", "ScxTool", "CampaignServer.cs"), "utf8");

let WS;
const procs = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

function serverEnv(extra) {
  const env = { ...process.env, ...extra };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  return env;
}

function startServer(port, extraEnv = {}) {
  let out = "";
  const proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env: serverEnv(extraEnv), windowsHide: true });
  proc.stdout.on("data", d => out += d);
  proc.stderr.on("data", d => out += d);
  procs.push(proc);
  const exited = new Promise(r => proc.once("exit", code => r(code)));
  return { proc, exited, output: () => out };
}

async function waitHealthy(port) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T155 test server did not start");
}

// A POST whose JSON body trickles in for `secs` seconds (300 bytes a second, above Kestrel's minimum rate). It goes to
// /api/settings, which reads the whole body before it answers (T167: /api/analyze-replay, used before, is gone).
function slowRequest(port, secs) {
  return new Promise(resolve => {
    const s = net.connect(port, "127.0.0.1", () => {
      s.write(`POST /api/settings HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: ${secs * 300}\r\n\r\n`);
      let i = 0;
      const t = setInterval(() => { s.write("x".repeat(300)); if (++i >= secs) clearInterval(t); }, 1000);
    });
    let first = "";
    s.on("data", d => { if (!first) first = String(d).split("\r\n")[0]; });
    s.on("close", () => resolve({ status: first, at: Date.now() }));
    s.on("error", () => { /* reported through close */ });
  });
}

test.before(() => {
  if (!enabled) return;
  WS = path.join(LOCAL_WS, "..", "ws-t155");
  fs.rmSync(WS, { recursive: true, force: true });
  fs.cpSync(path.join(LOCAL_WS, "client"), path.join(WS, "client"), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(WS, "campaign", "settings.json"), JSON.stringify({ aiProvider: "none" }, null, 2));
});

test.after(() => {
  for (const p of procs) if (p.exitCode === null) p.kill();
});

test("health says the server is ours and counts open requests", async () => {
  const r = await call(baseUrl("SCI_LOCAL_BASE"), "GET", "/health");
  assert.equal(r.status, 200);
  assert.equal(r.json.app, "StarCraftInfinity");
  assert.equal(typeof r.json.activeRequests, "number");
  assert.equal(r.json.status, "healthy");
  assert.ok("serverManagedAi" in r.json, "the launcher also knows older servers by status and serverManagedAi");
});

test("a second server on a taken port ends with one line, exit code 3 and the reason in the start-error file", { skip: !enabled }, async () => {
  const port = await freePort();
  const first = startServer(port);
  await waitHealthy(port);
  const errFile = path.join(WS, "..", "ws-t155-start-error.txt");
  fs.rmSync(errFile, { force: true });
  const second = startServer(port, { SCX_START_ERROR_FILE: errFile });
  const code = await Promise.race([second.exited, new Promise(r => setTimeout(() => r("timeout"), 30000))]);
  assert.equal(code, 3, second.output());
  assert.match(fs.readFileSync(errFile, "utf8"), new RegExp(`포트 ${port}.*이미 다른 프로그램이 쓰고 있어`));
  assert.equal(first.proc.exitCode, null, "the first server keeps running");
  first.proc.kill();
  await first.exited;
});

test("/api/shutdown waits for an open request to finish before the server ends", { skip: !enabled }, async () => {
  const port = await freePort();
  const srv = startServer(port);
  let exitAt = 0;
  srv.proc.once("exit", () => { exitAt = Date.now(); });
  await waitHealthy(port);
  const slow = slowRequest(port, 6);
  await new Promise(r => setTimeout(r, 800));
  const h = await call(`http://127.0.0.1:${port}`, "GET", "/health");
  assert.equal(h.json.activeRequests, 1);
  const r = await call(`http://127.0.0.1:${port}`, "POST", "/api/shutdown");
  assert.equal(r.status, 200, r.text);
  const done = await slow;
  assert.match(done.status, /^HTTP\/1\.1 \d{3}/, "the open request got its answer");
  const code = await Promise.race([srv.exited, new Promise(res => setTimeout(() => res("timeout"), 20000))]);
  assert.notEqual(code, "timeout", "the server ended after the request");
  assert.ok(exitAt >= done.at - 200, "the server did not end before the open request was answered");
});

test("Ctrl+C waits only a few seconds for open requests on the local server; online keeps the default", () => {
  assert.match(SERVER_SRC, /ConsoleStopWait = TimeSpan\.FromSeconds\(3\)/);
  assert.match(SERVER_SRC, /if \(!IsOnlineCloudMode\)\s*builder\.Services\.Configure<HostOptions>\(o => o\.ShutdownTimeout = ConsoleStopWait\)/);
});

test("the launcher frees the port before rebuilding, never kills a process, and waits for the server before the browser", () => {
  const free = LAUNCHER.indexOf("if (!FreePort(port)) return;");
  const stale = LAUNCHER.indexOf("IsServerBuildStale(root, serverExe))");
  assert.ok(free > 0 && stale > 0 && free < stale, "FreePort runs before the rebuild check");
  assert.ok(!/\.Kill\(/.test(LAUNCHER), "the launcher never kills a process");
  assert.match(LAUNCHER, /"\/api\/shutdown"/);
  const wait = LAUNCHER.indexOf("string failure = WaitForServer(");
  const browser = LAUNCHER.indexOf("FileName = \"http://localhost:\" + port");
  assert.ok(wait > 0 && browser > wait, "the browser opens only after WaitForServer");
  assert.ok(!/Thread\.Sleep\(500\);\s*Process\.Start/.test(LAUNCHER), "no fixed half-second guess any more");
});

test("StarCraftInfinity.exe is built from this launcher source", () => {
  const exe = fs.readFileSync(path.join(ROOT, "StarCraftInfinity.exe"));
  // .NET keeps string literals as UTF-16 in the user-string heap.
  for (const s of ["SCX_START_ERROR_FILE", "SCI_LAUNCHER_NO_BROWSER", "/api/shutdown"])
    assert.ok(exe.includes(Buffer.from(s, "utf16le")), "the exe lacks " + s + ": rebuild it with csc");
});
