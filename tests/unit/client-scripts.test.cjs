// The script list in client/index.html (T066): every listed file exists, none is listed twice,
// the data and helper scripts come before the app code, and no app file declares a top-level
// name that another app file also declares (that would stop the page with a redeclaration error).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

const isAppFile = f => f === "app.js" || f.startsWith("js/");

test("every script in index.html exists and is listed once", () => {
  const list = clientScripts();
  assert.equal(new Set(list).size, list.length, `duplicates in ${list.join(", ")}`);
  for (const f of list) assert.ok(fs.existsSync(path.join(CLIENT_DIR, f)), `missing ${f}`);
  assert.ok(list.some(isAppFile), "the app code is listed");
});

test("data and helper scripts load before the app code", () => {
  const list = clientScripts();
  const firstApp = list.findIndex(isAppFile);
  for (const f of ["data/scenarios.js", "territory-engine.js", "folder-bridge.js", "auth-client.js", "version.js"]) {
    const at = list.indexOf(f);
    assert.ok(at >= 0 && at < firstApp, `${f} before the app code`);
  }
  assert.ok(list.slice(firstApp).every(isAppFile), "nothing else after the app code starts");
});

// A plain scan of top-level declarations (lines that start with function/let/const/class at column 0).
test("no top-level name is declared in two app files", () => {
  const owner = new Map();
  const dupes = [];
  for (const f of clientScripts().filter(isAppFile)) {
    const text = fs.readFileSync(path.join(CLIENT_DIR, f), "utf8");
    for (const m of text.matchAll(/^(?:async\s+)?(?:function\*?|let|const|var|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (owner.has(m[1]) && owner.get(m[1]) !== f) dupes.push(`${m[1]} (${owner.get(m[1])}, ${f})`);
      else owner.set(m[1], f);
    }
  }
  assert.deepEqual(dupes, []);
});
