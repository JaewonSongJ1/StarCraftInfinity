// In-memory stand-in for the parts of Supabase the server uses: PostgREST tables (campaign rows),
// PostgREST functions (rpc) and Storage (buckets and objects). Lets tests run the online server in
// Supabase mode without a real project. Not a test file itself (no ".test." in the name).
"use strict";

const http = require("node:http");

function startFakeSupabase({ key = "sb_secret_test" } = {}) {
  const tables = new Map();   // table -> array of rows
  const buckets = new Map();  // bucket id -> { public, objects: Map(path -> Buffer) }
  const rpc = new Map();      // function name -> (args) => result
  const state = { storageDown: false, dbDown: false, calls: [], aiCalls: 0 };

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
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
    res.writeHead(status, { "Content-Type": type, "Content-Length": buf.length });
    res.end(buf);
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url, "http://fake");
      const p = decodeURIComponent(url.pathname);
      state.calls.push(`${req.method} ${p}`);
      const json = () => (body.length ? JSON.parse(body.toString("utf8")) : null);

      // ---------------- stand-in AI (Ollama /api/chat): answers region previews only, refuses the rest
      if (p === "/ai/api/chat") {
        const prompt = JSON.stringify(json());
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
          if (!fn) return send(res, 404, { message: "no function" });
          return send(res, 200, fn(json() || {}));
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
          const prefix = (json().prefix || "").replace(/\/$/, "");
          const names = new Set();
          for (const k of b.objects.keys()) {
            if (!k.startsWith(prefix + "/")) continue;
            const tail = k.slice(prefix.length + 1);
            names.add(tail.includes("/") ? "dir:" + tail.split("/")[0] : tail);
          }
          return send(res, 200, [...names].map(n => n.startsWith("dir:") ? { name: n.slice(4), id: null } : { name: n, id: "obj-" + n }));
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

  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      resolve({ url, key, tables, buckets, rpc, state, close: () => new Promise(r => server.close(r)) });
    });
  });
}

module.exports = { startFakeSupabase };
