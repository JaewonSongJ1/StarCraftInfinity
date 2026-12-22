#!/usr/bin/env node
// StarCraft Infinity test runner — no npm/NuGet packages, only Node's built-in test runner.
//
//   node tests/run.cjs            unit + API tests (builds the server first)
//   node tests/run.cjs --unit     unit tests only (no .NET needed, ~seconds)
//   node tests/run.cjs --no-build reuse the last server build in the temp folder
//
// API tests run against two throwaway servers in a temp copy of the workspace:
//   - local mode  (like StarCraftInfinity.exe, debug mode on)
//   - online mode (SCX_ONLINE_MODE=true, like Cloud Run)
// Both run with every AI / Supabase variable removed, so tests never spend AI credits
// or touch the real database; missions come from the built-in templates.
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");

const ROOT = path.resolve(__dirname, "..");
const args = new Set(process.argv.slice(2));
const unitOnly = args.has("--unit");
const noBuild = args.has("--no-build");

// One temp folder per checkout, so test runs in different git worktrees never collide.
const ROOT_TAG = require("node:crypto").createHash("sha1").update(ROOT.toLowerCase()).digest("hex").slice(0, 8);
const TMP = path.join(os.tmpdir(), `sci-tests-${ROOT_TAG}`);
const SERVER_DIR = path.join(TMP, "server");

function log(msg) { process.stdout.write(`[tests] ${msg}\n`); }

function listTests(dir) {
  const full = path.join(__dirname, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter(f => f.endsWith(".test.cjs")).sort().map(f => path.join(full, f));
}

function runNodeTests(files, env) {
  if (!files.length) return 0;
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=spec", ...files], {
    stdio: "inherit",
    env: { ...process.env, ...env }
  });
  return r.status ?? 1;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function cleanEnv(extra) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  }
  return { ...env, DOTNET_CLI_TELEMETRY_OPTOUT: "1", ...extra };
}

function buildServer() {
  log("building server (dotnet build -c Release) ...");
  const r = spawnSync("dotnet", ["build", path.join(ROOT, "tools", "ScxTool"), "-c", "Release", "-o", SERVER_DIR, "-nologo", "-v", "q"], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8"
  });
  if (r.status !== 0) {
    process.stdout.write(r.stdout || "");
    process.stderr.write(r.stderr || "");
    throw new Error("server build failed");
  }
}

function makeWorkspace(name) {
  const ws = path.join(TMP, name);
  fs.rmSync(ws, { recursive: true, force: true });
  fs.mkdirSync(ws, { recursive: true });
  for (const dir of ["client", "scenarios", "base_maps"]) {
    fs.cpSync(path.join(ROOT, dir), path.join(ws, dir), { recursive: true });
  }
  // Fresh campaign folder with test settings: no AI key, and StarCraft folders inside the temp
  // workspace. Without this the server's defaults would write missions into the real
  // Documents\StarCraft\Maps folder and read the player's real LastReplay.rep.
  const sc = path.join(ws, "starcraft");
  for (const dir of ["Maps", "Maps/Replays"]) fs.mkdirSync(path.join(sc, dir), { recursive: true });
  fs.mkdirSync(path.join(ws, "campaign"), { recursive: true });
  fs.writeFileSync(path.join(ws, "campaign", "settings.json"), JSON.stringify({
    installDir: sc,
    mapsDir: path.join(sc, "Maps"),
    replaysDir: path.join(sc, "Maps", "Replays"),
    deployFolderName: "TestCampaign",
    aiProvider: "none"
  }, null, 2));
  return ws;
}

async function waitHealthy(base, proc, logFile) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) break;
    try {
      const res = await fetch(base + "/health");
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 300));
  }
  const tail = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").slice(-2000) : "";
  throw new Error(`server at ${base} did not start\n${tail}`);
}

async function startServer(name, { online }) {
  const ws = makeWorkspace(name);
  const port = await freePort();
  const logFile = path.join(TMP, `${name}.log`);
  const out = fs.openSync(logFile, "w");
  const serveArgs = [path.join(SERVER_DIR, "ScxTool.dll"), "serve", ws, String(port)];
  if (!online) serveArgs.push("-debug=true");
  const proc = spawn("dotnet", serveArgs, {
    cwd: ws,
    stdio: ["ignore", out, out],
    env: cleanEnv(online ? { SCX_ONLINE_MODE: "true" } : {}),
    windowsHide: true
  });
  const base = `http://127.0.0.1:${port}`;
  await waitHealthy(base, proc, logFile);
  log(`${name} server up at ${base} (log: ${logFile})`);
  return { base, ws, proc, logFile };
}

function stopServer(s) {
  if (!s || s.proc.exitCode !== null) return;
  s.proc.kill();
}

(async () => {
  let failed = 0;

  log("unit tests");
  failed += runNodeTests(listTests("unit"));
  if (unitOnly) process.exit(failed ? 1 : 0);

  let local = null, online = null;
  try {
    fs.mkdirSync(TMP, { recursive: true });
    if (!noBuild || !fs.existsSync(path.join(SERVER_DIR, "ScxTool.dll"))) buildServer();
    [local, online] = await Promise.all([
      startServer("ws-local", { online: false }),
      startServer("ws-online", { online: true })
    ]);
    log("API tests");
    failed += runNodeTests(listTests("api"), {
      SCI_LOCAL_BASE: local.base,
      SCI_LOCAL_WS: local.ws,
      SCI_ONLINE_BASE: online.base,
      SCI_ONLINE_WS: online.ws
    });
  } catch (e) {
    process.stderr.write(`[tests] ${e.message}\n`);
    failed += 1;
  } finally {
    stopServer(local);
    stopServer(online);
  }

  log(failed ? "FAILED" : "all passed");
  process.exit(failed ? 1 : 0);
})();
