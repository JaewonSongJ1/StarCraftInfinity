// The page scripts load one by one in client/index.html order, like <script> tags in a browser: they
// share one global scope, but a function declared in a later file does not exist yet while an earlier
// file runs. So code that runs while a file loads (wiring buttons, start-up calls, initial values)
// must only use names from the same or earlier files (T066 split app.js into client/js/*.js).
// This test loads every script in order in one sandbox and fails on the first file that throws,
// and on a promise that start-up leaves rejected and unhandled.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { CLIENT_DIR, clientScripts } = require("./client-scripts.cjs");

// Any property read gives another stub and any call returns one, so DOM wiring runs without a browser.
function stub() {
  const kept = {};
  return new Proxy(function () {}, {
    get(t, k) {
      if (k in kept) return kept[k];
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return function* () {};
      if (k === "then" || typeof k === "symbol") return undefined;
      if (k === "length") return 0;
      return stub();
    },
    set(t, k, v) { kept[k] = v; return true; },
    apply() { return stub(); }
  });
}

function newSandbox(protocol) {
  const store = new Map();
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL,
    document: stub(),
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), clear: () => store.clear() },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { protocol, hostname: "localhost", search: "", href: `${protocol}//localhost/index.html`, origin: `${protocol}//localhost` },
    navigator: { language: "ko", userAgent: "node" },
    fetch: async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => "" }),
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => stub(), Image: function () { return stub(); }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

// Runs the scripts in order in one sandbox; returns the first file that threw, if any.
function loadInOrder(files, sandbox, sourceOf = f => fs.readFileSync(path.join(CLIENT_DIR, f), "utf8")) {
  for (const f of files) {
    try {
      vm.runInContext(sourceOf(f), sandbox, { filename: f });
    } catch (e) {
      return { file: f, error: `${e && e.name}: ${e && e.message}` };
    }
  }
  return null;
}

async function loadWithRejections(protocol) {
  const rejected = [];
  const onRejection = reason => rejected.push(String(reason && reason.stack || reason));
  process.on("unhandledRejection", onRejection);
  try {
    const failed = loadInOrder(clientScripts(), newSandbox(protocol));
    await new Promise(r => setTimeout(r, 200)); // start-up calls such as syncState settle
    return { failed, rejected };
  } finally {
    process.off("unhandledRejection", onRejection);
  }
}

test("every page script loads in index.html order without an error (page opened as a file)", async () => {
  const { failed, rejected } = await loadWithRejections("file:");
  assert.equal(failed, null, failed && `${failed.file} failed while loading: ${failed.error}`);
  assert.deepEqual(rejected, []);
});

test("every page script loads in index.html order without an error (page served over http)", async () => {
  const { failed, rejected } = await loadWithRejections("http:");
  assert.equal(failed, null, failed && `${failed.file} failed while loading: ${failed.error}`);
  assert.deepEqual(rejected, []);
});

// The check is not empty: a file that uses a later file's function while loading is reported,
// and so is a top-level name declared in two files.
test("the loader names the file that uses a later file's function while loading", () => {
  const files = ["a.js", "b.js"];
  const early = { "a.js": "laterFunction();", "b.js": "function laterFunction() {}" };
  const failed = loadInOrder(files, newSandbox("file:"), f => early[f]);
  assert.equal(failed && failed.file, "a.js");
  assert.match(failed.error, /ReferenceError: laterFunction is not defined/);

  const twice = { "a.js": "let shared = 1;", "b.js": "const shared = 2;" };
  const dup = loadInOrder(files, newSandbox("file:"), f => twice[f]);
  assert.equal(dup && dup.file, "b.js");
  assert.match(dup.error, /SyntaxError/);

  const fine = { "a.js": "function later() { return laterFunction(); }", "b.js": "function laterFunction() {} later();" };
  assert.equal(loadInOrder(files, newSandbox("file:"), f => fine[f]), null, "a call that runs after both files load is fine");
});

test("the app code is split into client/js files and loads after the data and helper scripts", () => {
  const list = clientScripts();
  const app = list.filter(f => f.startsWith("js/"));
  assert.ok(app.length >= 2, `app files: ${app.join(", ")}`);
  assert.equal(app[app.length - 1], "js/main.js", "main.js (button wiring and start-up) loads last");
  assert.ok(!list.includes("app.js"), "app.js is gone");
});
