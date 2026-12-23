// The page's scripts in the order client/index.html loads them, as paths relative to client/.
// Tests that run the whole client (app code included) in a sandbox take the list from here, so a
// script added to or moved in index.html is picked up without editing every test (T066).
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const CLIENT_DIR = path.resolve(__dirname, "..", "..", "client");

function clientScripts() {
  const html = fs.readFileSync(path.join(CLIENT_DIR, "index.html"), "utf8");
  const list = [...html.matchAll(/<script\s+src="([^"?#]+)"[^>]*><\/script>/g)].map(m => m[1]);
  if (!list.length) throw new Error("no <script src> tags found in client/index.html");
  return list;
}

module.exports = { CLIENT_DIR, clientScripts };
