// T114: a login that cannot be checked is not a logout.
//   - Supabase Auth refusing the token (4xx) → guest, as before; Supabase not reached (5xx, 429, connection
//     dropped) → 503 auth_unavailable on the API, so the page keeps the session and the key and tries again
//   - a token Supabase accepted shortly before still counts during an outage (grace); a refused one does not
//   - T116: the grace never outlives the token's exp, and a token without a readable exp gets none; the cache
//     keeps at most SCX_AUTH_CACHE_MAX tokens (the ones checked longest ago go first)
//   - the CSP header lets the page connect only to this server and our own Supabase project
//   - locally, another site cannot reach an /api GET either (Sec-Fetch-Site: cross-site), and an Origin such
//     as localhost.evil.example is not this PC
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const http = require("node:http");
const { spawn } = require("node:child_process");

const ONLINE_WS = process.env.SCI_ONLINE_WS;
const LOCAL = process.env.SCI_LOCAL_BASE;
const SCXTOOL = ONLINE_WS ? path.join(ONLINE_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!ONLINE_WS && fs.existsSync(SCXTOOL);

let proc, B, LOG, auth;
// mode: "ok" (tokens starting good- are users, others 401) | a status for every call | "drop"
const state = { mode: "ok", calls: 0 };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

// Test tokens are shaped like Supabase's JWTs (header.payload.signature) so the server can read exp; the fake
// accepts any whose sub starts with "good-" (a plain "good-…" string too, a token without exp).
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub, exp) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64(exp === undefined ? { sub } : { sub, exp })}.c2lnbmF0dXJl`;
function subOf(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return token;
  try { return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")).sub || ""; } catch { return ""; }
}

function startAuth() {
  const srv = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (!req.url.startsWith("/auth/v1/user")) { res.writeHead(404); res.end(); return; }
      state.calls += 1;
      if (state.mode === "drop") { req.socket.destroy(); return; }
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
      const sub = subOf(token);
      let status = state.mode === "ok" ? (sub.startsWith("good-") ? 200 : 401) : Number(state.mode);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(status === 200 ? { id: "user-" + sub.slice(5), email: sub.slice(5) + "@test.example", user_metadata: { full_name: "T114" } } : { msg: "fake auth " + status }));
    });
  });
  return new Promise(r => srv.listen(0, "127.0.0.1", () => r(srv)));
}

test.before(async () => {
  if (!enabled) return;
  auth = await startAuth();
  const WS = path.join(ONLINE_WS, "..", "ws-t114");
  fs.rmSync(WS, { recursive: true, force: true });
  for (const dir of ["client", "scenarios", "base_maps"]) fs.cpSync(path.join(ONLINE_WS, dir), path.join(WS, dir), { recursive: true });
  fs.mkdirSync(path.join(WS, "campaign"), { recursive: true });
  fs.copyFileSync(path.join(ONLINE_WS, "campaign", "settings.json"), path.join(WS, "campaign", "settings.json"));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(SERVER_AI_|SUPABASE_|SCX_|GEMINI|OPENAI|ANTHROPIC)/i.test(k)) delete env[k];
  Object.assign(env, {
    SCX_ONLINE_MODE: "true", SUPABASE_URL: `http://127.0.0.1:${auth.address().port}`, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SCX_AUTH_CACHE_SECONDS: "1", SCX_AUTH_CACHE_MAX: "4", DOTNET_CLI_TELEMETRY_OPTOUT: "1"
  });
  const port = await freePort();
  LOG = path.join(WS, "..", "ws-t114.log");
  const log = fs.openSync(LOG, "w");
  proc = spawn("dotnet", [SCXTOOL, "serve", WS, String(port)], { cwd: WS, env, stdio: ["ignore", log, log], windowsHide: true });
  B = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    try { if ((await fetch(B + "/health")).ok) return; } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error("T114 test server did not start");
});

test.after(async () => {
  if (proc && proc.exitCode === null) {
    const done = new Promise(r => proc.once("exit", r));
    proc.kill();
    await done;
  }
  if (auth) auth.close();
});

let seq = 0;
const nowSec = () => Math.floor(Date.now() / 1000);
const token = (expIn = 3600) => jwt(`good-t114u${++seq}`, nowSec() + expIn);
const as = t => ({ Authorization: "Bearer " + t });
async function get(p, headers = {}) {
  const r = await fetch(B + p, { headers });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text, headers: r.headers };
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a token Supabase accepts is its account; one it refuses (401) is a guest, as before", { skip: !enabled }, async () => {
  state.mode = "ok";
  const t = token();
  const me = await get("/api/auth/me", as(t));
  assert.equal(me.status, 200);
  assert.equal(me.json.authenticated, true);
  assert.equal(me.json.user.userId, "user-" + subOf(t).slice(5));
  const bad = await get("/api/auth/me", as("refused-token"));
  assert.equal(bad.status, 200);
  assert.equal(bad.json.authenticated, false);
});

for (const mode of ["503", "500", "429", "drop"]) {
  test(`Supabase Auth answering ${mode}: 503 auth_unavailable on the API, not a guest`, { skip: !enabled }, async () => {
    state.mode = mode;
    try {
      const t = token();   // never checked before: no grace
      const me = await get("/api/auth/me", as(t));
      assert.equal(me.status, 503, me.text);
      assert.equal(me.json.error, "auth_unavailable");
      assert.equal((await get("/api/state", as(t))).status, 503);
      const post = await fetch(B + "/api/start-campaign", { method: "POST", headers: { ...as(t), "Content-Type": "application/json" }, body: JSON.stringify({ scenarioId: "taros_iv", race: "Terran" }) });
      assert.equal(post.status, 503);
      assert.equal((await get("/api/auth/config")).status, 200, "the login settings need no login");
      assert.equal((await get("/api/auth/me", { "X-Guest-Id": "a".repeat(32) })).status, 200, "a guest without a token is not affected");
      assert.equal((await get("/", as(t))).status, 200, "the page itself still loads");
      assert.ok(!fs.readFileSync(LOG, "latin1").includes(t), "the token is in the log");
    } finally {
      state.mode = "ok";
    }
  });
}

test("a token checked shortly before still counts through an outage; a refused one does not", { skip: !enabled }, async () => {
  state.mode = "ok";
  const t = token();
  assert.equal((await get("/api/auth/me", as(t))).json.authenticated, true);
  await wait(1300);   // the 1-second cache (SCX_AUTH_CACHE_SECONDS) has run out: the next request asks Supabase
  state.mode = "503";
  try {
    const calls = state.calls;
    const me = await get("/api/auth/me", as(t));
    assert.equal(state.calls, calls + 1, "Supabase was not asked again");
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.authenticated, true);
    // the same token refused once: no grace afterwards
    state.mode = "401";
    assert.equal((await get("/api/auth/me", as(t))).json.authenticated, false);
    state.mode = "503";
    assert.equal((await get("/api/auth/me", as(t))).status, 503);
  } finally {
    state.mode = "ok";
  }
});

test("T116: the grace ends at the token's exp", { skip: !enabled }, async () => {
  state.mode = "ok";
  const t = token(2);   // expires in 2 seconds
  assert.equal((await get("/api/auth/me", as(t))).json.authenticated, true);
  await wait(2600);
  state.mode = "503";
  try {
    const me = await get("/api/auth/me", as(t));
    assert.equal(me.status, 503, "an expired token was let in during the outage: " + me.text);
  } finally {
    state.mode = "ok";
  }
});

test("T116: a token whose exp cannot be read gets no grace", { skip: !enabled }, async () => {
  state.mode = "ok";
  for (const t of [`good-plain-${++seq}`, jwt(`good-noexp-${++seq}`)]) {
    assert.equal((await get("/api/auth/me", as(t))).json.authenticated, true, "the fake accepts it");
    await wait(1300);
    state.mode = "503";
    try {
      assert.equal((await get("/api/auth/me", as(t))).status, 503);
    } finally {
      state.mode = "ok";
    }
  }
});

test("T116: the token cache keeps at most SCX_AUTH_CACHE_MAX (4); the oldest checked loses its grace first", { skip: !enabled }, async () => {
  state.mode = "ok";
  const first = token();
  assert.equal((await get("/api/auth/me", as(first))).json.authenticated, true);
  const later = [];
  for (let i = 0; i < 5; i++) {
    later.push(token());
    assert.equal((await get("/api/auth/me", as(later[i]))).json.authenticated, true);
    await wait(20);
  }
  await wait(1300);
  state.mode = "503";
  try {
    assert.equal((await get("/api/auth/me", as(first))).status, 503, "the oldest token was not dropped");
    const last = await get("/api/auth/me", as(later[4]));
    assert.equal(last.status, 200, last.text);
    assert.equal(last.json.authenticated, true);
  } finally {
    state.mode = "ok";
  }
});

test("online, the CSP header allows connections only to this server and our Supabase project", { skip: !enabled }, async () => {
  const csp = (await get("/")).headers.get("content-security-policy");
  assert.equal(csp, `frame-ancestors 'none'; connect-src 'self' http://127.0.0.1:${auth.address().port}`);
  assert.ok(!csp.includes("*"));
});

test("locally (no Supabase), the CSP header allows connections only to this server", async () => {
  const r = await fetch(LOCAL + "/");
  await r.arrayBuffer();
  assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'none'; connect-src 'self'");
});

test("locally, another site cannot reach an /api GET (an <img> to /api/scenario-state); the page and its files still load", async () => {
  const cross = { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image" };
  for (const p of ["/api/scenario-state?scenarioId=taros_iv", "/api/state", "/api/settings"]) {
    const r = await fetch(LOCAL + p, { headers: cross });
    assert.equal(r.status, 403, p);
    await r.arrayBuffer();
  }
  for (const site of ["same-origin", "none"]) {
    const r = await fetch(LOCAL + "/api/state", { headers: { "Sec-Fetch-Site": site } });
    assert.equal(r.status, 200, site);
    await r.arrayBuffer();
  }
  // a link from another site to the page itself is a normal visit
  const page = await fetch(LOCAL + "/", { headers: { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate" } });
  assert.equal(page.status, 200);
  await page.arrayBuffer();
});

test("locally, an Origin that only starts with localhost is not this PC", async () => {
  for (const origin of ["http://localhost.evil.example", "http://localhost.evil.example:5050", "http://127.0.0.1.evil.example"]) {
    const r = await fetch(LOCAL + "/api/scenario-settings", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ enableVoice: false }) });
    assert.equal(r.status, 403, origin);
    await r.arrayBuffer();
  }
});
