// In-memory stand-in for the parts of Supabase the server uses: PostgREST tables (campaign rows),
// PostgREST functions (rpc) and Storage (buckets and objects). Lets tests run the online server in
// Supabase mode without a real project. Not a test file itself (no ".test." in the name).
"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const { scriptFor } = require("../helpers/conference-script.cjs");

// T181: latencyMs delays every answer of the database, functions and Storage (a round trip to a far region, such as
// Seoul to Ireland, about 280 ms); aiLatencyMs delays the stand-in AI's answers. Both 0 unless set.
function startFakeSupabase({ key = "sb_secret_test", latencyMs = 0, aiLatencyMs = 0 } = {}) {
  const tables = new Map();   // table -> array of rows
  const buckets = new Map();  // bucket id -> { public, objects: Map(path -> Buffer) }
  const rpc = new Map();      // function name -> (args) => result
  const state = { storageDown: false, dbDown: false, calls: [], aiCalls: 0, aiMissions: false, missionCalls: 0, failRpc: new Set(), chatCalls: 0, failSavesAfterScript: false, scripted: false, usageReadBarrier: 0, holdBackReads: 0, latencyMs, aiLatencyMs, inFlight: 0, maxInFlight: 0, connections: 0, gather: null };
  // T181: with gather = { n, match, maxMs }, the answers to requests matching "METHOD /path" are held until n of them
  // wait at once (or maxMs, 3 s by default), then all go: calls a request sends together are then seen together however busy the computer is.
  // One shot: it goes back to null once released.
  let gathered = [];
  let gatherTimer = null;
  const releaseGathered = () => {
    state.gather = null;
    clearTimeout(gatherTimer);
    const all = gathered; gathered = [];
    all.forEach(f => f());
  };
  // T113: with usageReadBarrier = n, answers to get_ai_usage wait until n of them are asked (or 5 s), so n requests
  // all read the counts before any adds its +1: the overlap a check-then-add cap must survive.
  let waitingReads = [];
  // T167: with holdBackReads = n, the first n reads that include a "mission_back:" count (T181: also the account's
  // whole count read, which a mission claim now takes its given-back count from) wait until a give-back is added
  // (or 3 s), and are answered with the count of that moment: a read that comes after its own +1 then sees a later
  // request's give-back, the overlap the order in TryClaimMission must survive.
  let heldBackReads = [];
  const releaseBackReads = () => { const all = heldBackReads; heldBackReads = []; all.forEach(f => f()); };

  const rows = t => { if (!tables.has(t)) tables.set(t, []); return tables.get(t); };

  // Same behavior as the SQL functions in docs/supabase_schema.sql.
  rpc.set("increment_ai_usage", ({ p_day, p_keys }) => [...new Set(p_keys)].map(k => {
    const list = rows("ai_usage");
    let r = list.find(x => x.day === p_day && x.usage_key === k);
    if (!r) { r = { day: p_day, usage_key: k, count: 0 }; list.push(r); }
    r.count += 1;
    return { usage_key: k, count: r.count };
  }));
  rpc.set("get_ai_usage", ({ p_day, p_keys }) => rows("ai_usage")
    .filter(x => x.day === p_day && p_keys.includes(x.usage_key))
    .map(x => ({ usage_key: x.usage_key, count: x.count })));

  function filtersFrom(url) {
    const f = [];
    for (const [k, v] of url.searchParams) {
      if (["select", "limit", "order", "on_conflict"].includes(k)) continue;
      if (v.startsWith("eq.")) f.push([k, v.slice(3)]);
    }
    return f;
  }
  const match = (row, f) => f.every(([k, v]) => String(row[k]) === v);

  function send(res, status, body, type = "application/json") {
    const toAi = res.req && res.req.url.startsWith("/ai/");
    const g = state.gather;
    if (!toAi && g && g.match.test(`${res.req.method} ${decodeURIComponent(res.req.url.split("?")[0])}`)) {
      gathered.push(() => sendLater(res, status, body, type, false));
      if (gathered.length >= g.n) releaseGathered();
      else if (gathered.length === 1) { clearTimeout(gatherTimer); gatherTimer = setTimeout(releaseGathered, g.maxMs ?? 3000); }
      return;
    }
    sendLater(res, status, body, type, toAi);
  }
  function sendLater(res, status, body, type, toAi) {
    const delay = toAi ? state.aiLatencyMs : state.latencyMs;
    if (delay > 0) return setTimeout(() => sendNow(res, status, body, type), delay);
    sendNow(res, status, body, type);
  }
  function sendNow(res, status, body, type) {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    res.writeHead(status, { "Content-Type": type, "Content-Length": buf.length });
    res.end(buf);
  }

  const server = http.createServer((req, res) => {
    // T181 review: how many requests the fake is answering at once (calls sent together arrive together only when
    // each has its own connection: HTTP/1.1 sends one request at a time on a connection)
    if (!req.url.startsWith("/ai/")) {
      state.inFlight += 1;
      state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
      res.on("close", () => { state.inFlight -= 1; });
    }
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, "http://fake");
      const p = decodeURIComponent(url.pathname);
      state.calls.push(`${req.method} ${p}`);
      const json = () => (body.length ? JSON.parse(body.toString("utf8")) : null);

      // ---------------- stand-in AI (Ollama /api/chat): answers region previews only, refuses the rest
      // T106: a player's own Gemini key (SCI_GEMINI_BASE_URL points here) always fails, so no test reaches Google.
      if (p.startsWith("/gemini/")) return send(res, 503, { error: { message: "fake Gemini: unavailable" } });
      if (p === "/ai/api/chat") {
        state.chatCalls += 1;   // every call to the server's AI, answered or not (T106 review: turn plans)
        const body = json() || {};
        const prompt = JSON.stringify(body);
        // T106: with state.aiMissions the fake writes the mission briefing too (a script that keeps every rule).
        if (state.aiMissions && /VIDEO CONFERENCE/.test(prompt)) {
          state.missionCalls += 1;
          state.scripted = true;
          const user = (body.messages || []).filter(m => m.role === "user").map(m => m.content).join("\n");
          const s = scriptFor(user);
          return send(res, 200, { message: { role: "assistant", content: JSON.stringify({ title: s.title, scene: s.scene, events: s.events }) } });
        }
        if (!/mission overview/i.test(prompt)) return send(res, 503, { error: "fake AI: previews only" });
        state.aiCalls += 1;
        const content = JSON.stringify({ archetypeLabel: "시험 작전", overview: "시험용 AI 전황 분석입니다. 적 방어선이 얇습니다." });
        return send(res, 200, { message: { role: "assistant", content } });
      }

      if (req.headers.apikey !== key) return send(res, 401, { message: "bad key" });

      // ---------------- PostgREST
      if (p.startsWith("/rest/v1/")) {
        if (state.dbDown) return send(res, 503, { message: "db down" });
        const name = p.slice("/rest/v1/".length);
        if (name.startsWith("rpc/")) {
          const fn = rpc.get(name.slice(4));
          if (state.failRpc.has(name.slice(4))) return send(res, 503, { message: "function down" });
          if (!fn) return send(res, 404, { message: "no function" });
          const args = json() || {};
          if (name === "rpc/get_ai_usage" && state.holdBackReads > 0 && (args.p_keys || []).some(k => k.startsWith("mission_back:"))) {
            state.holdBackReads -= 1;
            heldBackReads.push(() => send(res, 200, fn(args)));
            setTimeout(releaseBackReads, 3000);
            return;
          }
          if (name === "rpc/increment_ai_usage" && (args.p_keys || []).some(k => k.startsWith("mission_back:")) && heldBackReads.length) {
            const answer = fn(args);
            send(res, 200, answer);
            releaseBackReads();
            return;
          }
          if (name === "rpc/get_ai_usage" && state.usageReadBarrier > 0) {
            const answer = fn(json() || {});
            waitingReads.push(() => send(res, 200, answer));
            const release = () => { const all = waitingReads; waitingReads = []; state.usageReadBarrier = 0; all.forEach(f => f()); };
            if (waitingReads.length >= state.usageReadBarrier) release();
            else setTimeout(() => { if (waitingReads.length) release(); }, 5000);
            return;
          }
          // T163: a function a test replaced may throw: answered as the database being down
          try { return send(res, 200, fn(json() || {})); } catch { return send(res, 503, { message: "function failed" }); }
        }
        const f = filtersFrom(url);
        if (req.method === "GET") {
          let out = rows(name).filter(r => match(r, f));
          const sel = url.searchParams.get("select");
          if (sel && sel !== "*") out = out.map(r => Object.fromEntries(sel.split(",").map(c => [c, r[c]])));
          const lim = Number(url.searchParams.get("limit") || 0);
          if (lim) out = out.slice(0, lim);
          return send(res, 200, out);
        }
        if (req.method === "POST") {
          // T106 review 3: saving fails once the AI has written a mission script (the mission is never saved).
          if (state.failSavesAfterScript && state.scripted) return send(res, 503, { message: "table down" });
          const list = rows(name);
          for (const row of [].concat(json())) {
            const i = list.findIndex(r => r.user_id === row.user_id && r.scenario_id === row.scenario_id);
            if (i >= 0) list[i] = { ...list[i], ...row }; else list.push(row);
          }
          return send(res, 201, "");
        }
        if (req.method === "DELETE") {
          tables.set(name, rows(name).filter(r => !match(r, f)));
          return send(res, 204, "");
        }
      }

      // ---------------- Storage
      if (p.startsWith("/storage/v1/")) {
        if (state.storageDown) return send(res, 503, { message: "storage down" });
        const rest = p.slice("/storage/v1/".length);
        if (rest.startsWith("bucket")) {
          const id = rest.split("/")[1];
          if (req.method === "GET" && id) return buckets.has(id) ? send(res, 200, { id, public: buckets.get(id).public }) : send(res, 404, { error: "Bucket not found" });
          if (req.method === "POST") {
            const b = json();
            if (buckets.has(b.id)) return send(res, 409, { error: "Duplicate", message: "The resource already exists" });
            buckets.set(b.id, { public: !!b.public, objects: new Map() });
            return send(res, 200, { name: b.id });
          }
        }
        if (rest.startsWith("object/list/")) {
          const b = buckets.get(rest.slice("object/list/".length));
          if (!b) return send(res, 400, { error: "Bucket not found" });
          const q = json() || {};
          const prefix = (q.prefix || "").replace(/\/$/, "");
          const names = new Set();
          for (const k of b.objects.keys()) {
            if (!k.startsWith(prefix + "/")) continue;
            const tail = k.slice(prefix.length + 1);
            names.add(tail.includes("/") ? "dir:" + tail.split("/")[0] : tail);
          }
          // T175: sorted by name, one page (offset, limit), files with the size and the MD5 eTag Storage gives
          const all = [...names].sort((x, y) => (x.replace(/^dir:/, "") < y.replace(/^dir:/, "") ? -1 : 1));
          const offset = Number(q.offset) || 0, limit = Number(q.limit) || 100;
          state.listPages = (state.listPages || 0) + 1;
          return send(res, 200, all.slice(offset, offset + limit).map(n => {
            if (n.startsWith("dir:")) return { name: n.slice(4), id: null };
            const buf = b.objects.get(prefix + "/" + n);
            return { name: n, id: "obj-" + n, metadata: { size: buf.length, eTag: `"${crypto.createHash("md5").update(buf).digest("hex")}"` } };
          }));
        }
        if (rest.startsWith("object/")) {
          const [bucketId, ...parts] = rest.slice("object/".length).split("/");
          const b = buckets.get(bucketId);
          if (!b) return send(res, 400, { error: "Bucket not found" });
          if (req.method === "DELETE" && parts.length === 0) {
            for (const pre of json().prefixes || []) b.objects.delete(pre);
            return send(res, 200, []);
          }
          const objPath = parts.join("/");
          if (req.method === "POST") {
            // T175: uploads of these object paths fail, as a connection that drops in the middle of a run
            if (state.failObjectKeys && state.failObjectKeys.has(objPath)) return send(res, 503, { message: "fake: upload failed" });
            if (b.objects.has(objPath) && req.headers["x-upsert"] !== "true") return send(res, 400, { error: "Duplicate" });
            b.objects.set(objPath, body);
            return send(res, 200, { Key: `${bucketId}/${objPath}` });
          }
          if (req.method === "GET") {
            return b.objects.has(objPath) ? send(res, 200, b.objects.get(objPath), "application/octet-stream") : send(res, 400, { error: "not_found", message: "Object not found" });
          }
        }
      }
      send(res, 404, { message: "fake supabase: unhandled " + req.method + " " + p });
    });
  });

  server.on("connection", () => { state.connections += 1; });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      resolve({ url, key, tables, buckets, rpc, state, close: () => new Promise(r => server.close(r)) });
    });
  });
}

module.exports = { startFakeSupabase };
