// T118: each map's main-base resources against the standard (8 fields × 1,500 and a 5,000 geyser), and the
// verdict: normal, border (for the user to look at) or clear (near endless). Our own maps, painted with other
// amounts, stand in for the pool maps.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");

function rows(csv) {
  const lines = fs.readFileSync(csv, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = lines[0].split(",");
  return Object.fromEntries(lines.slice(1).map(l => {
    const cells = l.match(/("[^"]*"|[^,]*)(?:,|$)/g).map(c => c.replace(/,$/, "").replace(/^"|"$/g, ""));
    const r = Object.fromEntries(head.map((k, i) => [k, cells[i]]));
    return [r.file, r];
  }));
}

test("resource-stats measures the mains and sorts maps into normal, border and clear (T118)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "resource-t118");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const paint = (name, ...steps) =>
    execFileSync("dotnet", [SCXTOOL, "paint-terrain", path.join(REPO_MAPS, "(4)Original_Jungle.scx"), path.join(dir, name), ...steps], { stdio: "pipe" });
  paint("normal.scx", "minerals:1500");                  // 9 fields of 1,500 and a 5,000 geyser: the standard
  paint("gas.scx", "minerals:1500", "gas:15000");         // three times the gas: border
  paint("rich.scx", "minerals:4500");                     // 40,500 in a main: clear
  const csv = path.join(dir, "stats.csv");
  execFileSync("dotnet", [SCXTOOL, "resource-stats", dir, csv], { stdio: "pipe" });
  const r = rows(csv);

  assert.equal(+r["normal.scx"].mainFields, 9);
  assert.equal(+r["normal.scx"].mainMinerals, 13500);
  assert.equal(+r["normal.scx"].mainGas, 5000);
  assert.equal(r["normal.scx"].verdict, "normal");

  assert.equal(r["gas.scx"].verdict, "border");
  assert.match(r["gas.scx"].reason, /본진 배율 2\.06|본진 가스 15,000/);

  assert.equal(r["rich.scx"].verdict, "clear");
  assert.equal(+r["rich.scx"].maxStartMinerals, 40500);
  assert.match(r["rich.scx"].reason, /본진 배율|한 시작 위치 본진 미네랄 40,500/);

  // some of our own maps as committed (2,500 a field in the main): a border case, noted apart from the pool maps
  fs.copyFileSync(path.join(REPO_MAPS, "(4)Original_Jungle_Corners128.scx"), path.join(dir, "repo.scx"));
  execFileSync("dotnet", [SCXTOOL, "resource-stats", dir, csv], { stdio: "pipe" });
  assert.equal(rows(csv)["repo.scx"].verdict, "border");
});

test("resource-sheet puts the listed maps' resource minimaps on one page (T118)", { skip: !enabled }, () => {
  const dir = path.join(LOCAL_WS, "..", "resource-t118");
  const list = path.join(dir, "list.txt");
  fs.writeFileSync(list, "# 경계\nrepo.scx\n# 정상\nnormal.scx\n");
  const out = path.join(dir, "sheet.html");
  execFileSync("dotnet", [SCXTOOL, "resource-sheet", dir, list, out], { stdio: "pipe" });
  const html = fs.readFileSync(out, "utf8");
  assert.equal((html.match(/data:image\/png;base64,/g) || []).length, 2);
  assert.match(html, /<h2>경계<\/h2>/);
  assert.match(html, /본진 미네랄 13,500/);
  assert.doesNotMatch(html, /<script/i);
});
