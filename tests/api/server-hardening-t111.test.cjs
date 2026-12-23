// T111: the server's own guards around the player's key.
//   - online, checking a key needs an account (401 login_required for guests); locally it does not
//   - no site may frame the page: Content-Security-Policy frame-ancestors 'none' and X-Frame-Options DENY
//   - CORS: online no other origin is allowed; locally only pages on this PC (localhost, 127.0.0.1), never "*"
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { baseUrl, call, newGuestId, login } = require("../helpers/api.cjs");

const ONLINE = baseUrl("SCI_ONLINE_BASE");
const LOCAL = baseUrl("SCI_LOCAL_BASE");
const KEY_HEADERS = { "X-AI-Provider": "openai", "X-AI-Key": "sk-test-T111-not-a-real-key", "X-AI-Quality": "low" };

async function head(base, p, init = {}) {
  const res = await fetch(base + p, init);
  await res.arrayBuffer();
  return res;
}

test("online, a guest checking a key gets 401 login_required and no provider is called", async () => {
  const r = await call(ONLINE, "POST", "/api/ai/check-key", { headers: { "X-Guest-Id": newGuestId(), ...KEY_HEADERS }, body: {} });
  assert.equal(r.status, 401, r.text);
  assert.equal(r.json.error, "login_required");
  assert.equal(r.json.result, "login_required");
  assert.ok(!r.text.includes("sk-test-T111"));
});

test("online, an account gets past the login check (no key sent: missing_key)", async () => {
  const u = await login(ONLINE);
  const r = await call(ONLINE, "POST", "/api/ai/check-key", { headers: u.headers, body: {} });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.result, "missing_key");
});

test("locally a key check needs no login", async () => {
  const r = await call(LOCAL, "POST", "/api/ai/check-key", { body: {} });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.result, "missing_key");
});

for (const [name, base] of [["online", ONLINE], ["local", LOCAL]]) {
  test(`${name}: the page, its files and API answers forbid framing`, async () => {
    for (const p of ["/", "/index.html", "/health", "/api/state", "/no-such-file.js"]) {
      const res = await head(base, p);
      assert.match(res.headers.get("content-security-policy") || "", /^frame-ancestors 'none'(;|$)/, p);
      assert.equal(res.headers.get("x-frame-options"), "DENY", p);
    }
  });
}

test("online: no CORS for any other origin, not even for a preflight with X-AI-Key", async () => {
  const pre = await head(ONLINE, "/api/ai/check-key", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-ai-key" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), null);
  assert.equal(pre.headers.get("access-control-allow-headers"), null);
  for (const origin of ["https://evil.example", "http://localhost:5173"]) {
    const res = await head(ONLINE, "/api/state", { headers: { Origin: origin } });
    assert.equal(res.headers.get("access-control-allow-origin"), null, origin);
  }
  const res = await head(ONLINE, "/health");
  assert.equal(res.headers.get("access-control-allow-origin"), null, "an answer without Origin");
});

test("local: CORS only for pages on this PC, with their own origin and never *", async () => {
  for (const origin of ["http://localhost:5173", "http://127.0.0.1:8080"]) {
    const pre = await head(LOCAL, "/api/state", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST" } });
    assert.equal(pre.headers.get("access-control-allow-origin"), origin);
    assert.match(pre.headers.get("access-control-allow-headers") || "", /X-AI-Key/);
    const res = await head(LOCAL, "/api/state", { headers: { Origin: origin } });
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    assert.match(res.headers.get("vary") || "", /Origin/);
  }
  for (const origin of ["https://evil.example", "http://localhost.evil.example", "null"]) {
    const pre = await head(LOCAL, "/api/state", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST" } });
    assert.equal(pre.headers.get("access-control-allow-origin"), null, origin);
    assert.equal(pre.headers.get("access-control-allow-headers"), null, origin);
    const res = await head(LOCAL, "/api/state", { headers: { Origin: origin } });
    assert.equal(res.headers.get("access-control-allow-origin"), null, origin);
  }
});
