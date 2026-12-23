// T074: the page and its code are revalidated on every load (Cache-Control: no-cache), so a page cached before
// a web update never asks for a script that is gone (client/app.js after the T066 split).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { baseUrl } = require("../helpers/api.cjs");

const CLIENT = path.resolve(__dirname, "..", "..", "client");

for (const [name, envName] of [["local", "SCI_LOCAL_BASE"], ["online", "SCI_ONLINE_BASE"]]) {
  test(`${name}: index.html, client/js/*.js and styles.css are served with Cache-Control: no-cache`, async () => {
    const B = baseUrl(envName);
    const paths = ["/", "/index.html", "/styles.css", "/version.js",
      ...fs.readdirSync(path.join(CLIENT, "js")).filter(f => f.endsWith(".js")).map(f => `/js/${f}`)];
    for (const p of paths) {
      const r = await fetch(B + p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get("cache-control"), "no-cache", p);
      await r.arrayBuffer();
    }
  });
}

test("a missing file is still 404 (no cache header needed)", async () => {
  const r = await fetch(baseUrl("SCI_LOCAL_BASE") + "/app.js");
  assert.equal(r.status, 404);
  await r.arrayBuffer();
});
