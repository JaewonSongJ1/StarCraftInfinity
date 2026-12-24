// Tiny HTTP helper for API tests (Node's built-in fetch).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function baseUrl(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set: run the API tests through "node tests/run.cjs"`);
  return v;
}

async function call(base, method, urlPath, { headers = {}, body, raw = false } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, init);
  if (raw) return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON body */ }
  return { status: res.status, json, text };
}

// T138: the node of an offer a debug force can shape: no allied computer player (an ally rescue, or an offer that keeps
// its allied partner keeps its old form by the T121 rule, so debugComposition does not apply to it). The selected
// node when it is one; which offers have an ally depends on the start layout, drawn anew each campaign since T133.
function forceableNode(world) {
  const offers = (world.currentTurnPlan && world.currentTurnPlan.missionOffers) || [];
  const ok = o => o.missionType !== "ally_rescue_defense" && !o.alliedCpuRace;
  const pick = offers.find(o => o.nodeId === world.selectedNodeId && ok(o)) || offers.find(ok);
  if (!pick) throw new Error("no offer without an allied computer player: " + JSON.stringify(offers.map(o => [o.nodeId, o.missionType, o.alliedCpuRace])));
  return pick.nodeId;
}

function newGuestId() {
  return crypto.randomBytes(16).toString("hex");
}

// T106: online only accounts make missions. The test login (dev-login, on when Supabase Auth is not set up)
// gives a Bearer token; each name is its own account. Returns { headers, userId }.
let loginSeq = 0;
async function login(base, name) {
  const displayName = name || `tester-${process.pid}-${Date.now()}-${++loginSeq}`;
  const r = await call(base, "POST", "/api/auth/dev-login", { body: { displayName } });
  if (r.status !== 200) throw new Error("dev-login failed: " + r.text);
  return { headers: { Authorization: "Bearer " + r.json.token }, userId: r.json.user.userId };
}

function clientVersion() {
  const src = fs.readFileSync(path.resolve(__dirname, "..", "..", "client", "version.js"), "utf8");
  return /SCI_VERSION\s*=\s*"([^"]+)"/.exec(src)[1];
}

// .scx files are MPQ archives; the archive header starts with "MPQ\x1A".
function looksLikeScx(bytes) {
  return bytes.indexOf(Buffer.from([0x4d, 0x50, 0x51, 0x1a])) >= 0;
}

module.exports = { baseUrl, call, newGuestId, login, clientVersion, looksLikeScx, forceableNode };
