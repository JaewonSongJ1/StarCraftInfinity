// T181 review: the server's Supabase calls are synchronous (HttpClient.Send) on one shared connection pool. .NET refuses
// a synchronous send over HTTP/2 before it even connects, so a pool that asked for HTTP/2 on https broke every Supabase
// call on the web while every test passed: the fake Supabase is plain http. This test points the online server at a
// local https server and checks that its synchronous calls reach the network (a TLS connection that offers only
// http/1.1), and that the server starts while its warm-up connection fails.
//
// The certificate in tests/fixtures/tls is a throwaway self-signed one for localhost, made for this test only (its key
// is no secret). The server never turns certificate checks off: on Windows the certificate is not trusted, so each call
// ends at the TLS check, which is far enough (the old fault came before connecting). On Linux and macOS the test trusts
// it for the server process alone (SSL_CERT_FILE), so the calls go all the way and the HTTP/1.1 requests are checked too.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const https = require("node:https");
const { spawn } = require("node:child_process");
const { call, newGuestId } = require("../helpers/api.cjs");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);
const TLS = path.resolve(__dirname, "..", "fixtures", "tls");
const TRUSTED = process.platform !== "win32";   // SSL_CERT_FILE is read on Linux and macOS only

let tlsServer, proc, B, LOG;
const seen = { tcp: 0, tls: 0, tlsErrors: 0, alpn: [], requests: [] };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

test.before(async () => {
  if (!enabled) return;
  tlsServer = https.createServer({
    key: fs.readFileSync(path.join(TLS, "test-localhost.key")),
    cert: fs.readFileSync(path.join(TLS, "test-localhost.crt")),
    ALPNCallback: ({ protocols }) => { seen.alpn.push(protocols); return protocols.includes("http/1.1") ? "http/1.1" : undefined; }
  }, (req, res) => {
    seen.requests.push(`${req.method} ${req.url.split("?")[0]} HTTP/${req.httpVersion}`);
    req.resume();
    req.on("end", () => {
      const body = req.url.startsWith("/rest/v1/rpc/") ? "[]" : req.url.startsWith("/rest/v1/") ? "[]" : "{}";
      res.writeHead(req.url === "/rest/v1/" ? 401 : 200, { "Content-Type": "application/json" });
      res.end(body);
    });
  });
  tlsServer.on("connection", () => { seen.tcp += 1; });
  tlsServer.on("secureConnection", () => { seen.tls += 1; });
  tlsServer.on("tlsClientError", () => { seen.tlsErrors += 1; });
  await new Promise(r => tlsServer.listen(0, "127.0.0.1", r));
  const supabaseUrl = `https://localhost:${tlsServer.address().port}`;

  const WS = path.join(ONLINE_WS, "..", "ws-https");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(ONLINE_WS, dir), path.join(WS, dir), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.copyFileSync(path.join(ONLINE_WS, "campaign", "settings.json"), path.join(WS, "campaign", "settings.json"));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC|SSL_CERT_)/i.test(k)) delete env[k];
  Object.assign(env, { SCX_ONLINE_MODE: "true", SUPABASE_URL: supabaseUrl, SUPABASE_SECRET_KEY: "sb_secret_test", DOTNET_CLI_TELEMETRY_OPTOUT: "1" });
  if (TRUSTED) env.SSL_CERT_FILE = path.join(TLS, "test-localhost.crt");
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-https.log");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env, stdio: ["ignore", fs.openSync(LOG, "w"), fs.openSync(LOG, "a")], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("https test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) proc.kill();
  if (tlsServer) { tlsServer.closeAllConnections?.(); await new Promise(r => tlsServer.close(r)); }
});

const until = async (ok, ms = 5000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 50)); return ok(); };
const log = () => fs.readFileSync(LOG, "utf8");

test("the server starts and opens its Supabase connection over https while starting", { skip: !enabled }, async () => {
  assert.ok((await fetch(B + "/health")).ok);
  assert.ok(await until(() => seen.tcp >= 1), "the warm-up never reached the https address");
  if (TRUSTED) assert.ok(await until(() => seen.requests.includes("GET /rest/v1/ HTTP/1.1")), "warm-up request: " + seen.requests.join(", "));
});

test("synchronous Supabase calls on the shared pool go out over https, as HTTP/1.1 (no NotSupportedException)", { skip: !enabled }, async () => {
  const tcpBefore = seen.tcp, reqBefore = seen.requests.length;
  const r = await call(B, "GET", "/api/scenarios?full=true", { headers: { "X-Guest-Id": newGuestId() } });
  assert.equal(r.status, 200, r.text);
  // the scenario list reads the account's progress with HttpClient.Send: it must reach the socket
  assert.ok(await until(() => seen.tcp > tcpBefore || seen.requests.length > reqBefore), "the list's synchronous read never connected");
  assert.doesNotMatch(log(), /synchronous method is not supported|NotSupportedException/i);
  assert.ok(seen.alpn.every(p => !p.includes("h2")), "the pool offered HTTP/2: " + JSON.stringify(seen.alpn));
  if (TRUSTED) {
    assert.ok(await until(() => seen.requests.slice(reqBefore).some(x => x.startsWith("GET /rest/v1/campaign_states") && x.endsWith("HTTP/1.1"))),
      "the read did not arrive as HTTP/1.1: " + seen.requests.slice(reqBefore).join(", "));
  } else {
    assert.ok(await until(() => seen.tlsErrors + seen.tls > 0), "no TLS handshake from the server");
  }
});
