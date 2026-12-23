#!/usr/bin/env node
// T057: compares our terrain layers v2 (a .layers file from "ScxTool layers") cell by cell with an independent
// experiment's PNG layers of the same map (build.png, walk.png, height.png, detail.png, ramp.png, map.json).
// The experiment folder is only read; nothing of it is copied. Usage:
//   node tools/layers-compare.cjs <map.layers> <experimentDir> [--json]
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// ---------------------------------------------------------------- PNG (gray or palette, 1/2/4/8 bits, no interlace)
function readPng(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file}: not a PNG`);
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, palette = null;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString("ascii", p + 4, p + 8), data = b.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === "PLTE") palette = data;
    else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (interlace) throw new Error(`${file}: interlaced PNG`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const bpp = Math.max(1, (channels * depth) >> 3), stride = (w * channels * depth + 7) >> 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const rows = Buffer.alloc(stride * h);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = rows.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = src[i];
      if (f === 1) v += a; else if (f === 2) v += up; else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) { const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  // One value a pixel: the gray level, the palette index, or the first channel.
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (depth === 8) px[y * w + x] = rows[y * stride + x * channels];
      else { const bit = x * depth, byte = rows[y * stride + (bit >> 3)]; px[y * w + x] = (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1); }
    }
  return { w, h, depth, ctype, palette, px };
}

// ---------------------------------------------------------------- our layers file (docs/TERRAIN_LAYERS_V2.md)
// Filter 1: each cell minus its left neighbour in the row; 2: as 1, ushort low bytes then high bytes.
function unfilter(f, cellBytes, rowCells, filter) {
  const o = Buffer.alloc(f.length), n = f.length / cellBytes;
  for (let i = 0; i < n; i++) {
    const first = i % rowCells === 0;
    if (cellBytes === 1) o[i] = (f[i] + (first ? 0 : o[i - 1])) & 255;
    else {
      const d = filter === 2 ? f[i] | f[n + i] << 8 : f[i * 2] | f[i * 2 + 1] << 8;
      const v = ((first ? 0 : o.readUInt16LE(i * 2 - 2)) + d) & 0xffff;
      o.writeUInt16LE(v, i * 2);
    }
  }
  return o;
}
function readLayers(file) {
  const b = fs.readFileSync(file);
  if (b.toString("ascii", 0, 4) !== "SCIL") throw new Error(`${file}: not a layers file`);
  const version = b.readUInt16LE(4), w = b.readUInt16LE(6), h = b.readUInt16LE(8), sha = b.subarray(10, 42).toString("hex");
  const count = b.readUInt16LE(42);
  let p = 44;
  const layers = {};
  for (let i = 0; i < count; i++) {
    const n = b[p]; const name = b.toString("ascii", p + 1, p + 1 + n); p += 1 + n;
    const cellBytes = b[p], scale = b[p + 1], filter = b[p + 2], raw = b.readUInt32LE(p + 3), stored = b.readUInt32LE(p + 7); p += 11;
    let data = zlib.inflateRawSync(b.subarray(p, p + stored)); p += stored;
    if (data.length !== raw) throw new Error(`${name}: length`);
    if (filter) data = unfilter(data, cellBytes, w * scale, filter);
    layers[name] = { cellBytes, scale, data: cellBytes === 0 ? JSON.parse(data.toString("utf8")) : cellBytes === 2 ? new Uint16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)) : new Uint8Array(data) };
  }
  return { version, w, h, sha, layers };
}

// ---------------------------------------------------------------- compare
function compareBinary(name, ours, theirs, w, h, explain) {
  let both = 0, onlyOurs = 0, onlyTheirs = 0;
  const diffTiles = new Map();
  const scale = w / explain.tilesW;
  for (let i = 0; i < ours.length; i++) {
    const a = !!ours[i], b = !!theirs[i];
    if (a && b) both++;
    else if (a !== b) {
      if (a) onlyOurs++; else onlyTheirs++;
      const t = Math.floor(Math.floor(i / w) / scale) * explain.tilesW + Math.floor((i % w) / scale);
      diffTiles.set(t, (diffTiles.get(t) || 0) + 1);
    }
  }
  const diff = onlyOurs + onlyTheirs;
  // Reasons: a tile ours blocks whole while theirs is open there (DD2 doodad / THG2 sprite rule of v1).
  let wholeTileBlocked = 0;
  if (explain.walk8 && name !== "ramp") {
    for (const [t, n] of diffTiles) {
      const tx = t % explain.tilesW, ty = Math.floor(t / explain.tilesW);
      let walk = 0;
      for (let m = 0; m < 16; m++) walk += explain.walk8[(ty * 4 + (m >> 2)) * explain.tilesW * 4 + tx * 4 + (m & 3)];
      if (walk === 0) wholeTileBlocked += n;
    }
  }
  return { layer: name, cells: ours.length, agree: ours.length - diff, diff, diffPct: +(100 * diff / ours.length).toFixed(3), onlyOurs, onlyTheirs, diffTiles: diffTiles.size, inTilesWeBlockWhole: wholeTileBlocked };
}

function confusion(name, ours, theirs) {
  const table = {};
  let diff = 0;
  for (let i = 0; i < ours.length; i++) {
    const k = `${ours[i]}->${theirs[i]}`;
    table[k] = (table[k] || 0) + 1;
  }
  // Best one-to-one reading of their values as ours (palette indexes need not be our numbers).
  const best = {};
  for (const [k, n] of Object.entries(table)) { const [a, b] = k.split("->"); if (!best[a] || best[a].n < n) best[a] = { b, n }; }
  for (const [k, n] of Object.entries(table)) { const [a, b] = k.split("->"); if (best[a].b !== b) diff += n; }
  return { layer: name, cells: ours.length, mapping: Object.fromEntries(Object.entries(best).map(([a, v]) => [a, +v.b])), diff, diffPct: +(100 * diff / ours.length).toFixed(3), table };
}

function main() {
  const [layersFile, expDir] = process.argv.slice(2).filter(a => !a.startsWith("--"));
  if (!layersFile || !expDir) { console.error("usage: node tools/layers-compare.cjs <map.layers> <experimentDir> [--json]"); process.exit(2); }
  const L = readLayers(layersFile);
  const meta = JSON.parse(fs.readFileSync(path.join(expDir, "map.json"), "utf8"));
  const W = L.w, H = L.h, MW = W * 4, MH = H * 4;
  const out = { map: path.basename(layersFile), experiment: meta.key, sameFile: L.sha === meta.sha256, results: [] };
  const explain = { tilesW: W, walk8: L.layers.walk8.data };
  const png = n => { const f = path.join(expDir, n + ".png"); return fs.existsSync(f) ? readPng(f) : null; };

  const walk = png("walk");
  if (walk && walk.w === MW && walk.h === MH) out.results.push(compareBinary("walk8", L.layers.walk8.data, Array.from(walk.px, v => v > 127 ? 1 : 0), MW, MH, explain));
  const build = png("build");
  if (build && build.w === W && build.h === H) out.results.push(compareBinary("build", L.layers.build.data, Array.from(build.px, v => v > 127 ? 1 : 0), W, H, explain));
  const ramp = png("ramp");
  if (ramp && ramp.w === MW && ramp.h === MH) out.results.push(compareBinary("ramp", L.layers.ramp.data, Array.from(ramp.px, v => v > 127 ? 1 : 0), MW, MH, explain));
  const detail = png("detail");
  if (detail && detail.w === MW && detail.h === MH) out.results.push(confusion("height (mini-tile) vs detail.png", L.layers.height.data, detail.px));
  const height = png("height");
  if (height && height.w === W && height.h === H) {
    // Ours per tile: the highest mini-tile height of the tile, and the most common one.
    const hi = new Uint8Array(W * H), most = new Uint8Array(W * H);
    for (let ty = 0; ty < H; ty++)
      for (let tx = 0; tx < W; tx++) {
        const c = [0, 0, 0];
        for (let m = 0; m < 16; m++) c[L.layers.height.data[(ty * 4 + (m >> 2)) * MW + tx * 4 + (m & 3)]]++;
        hi[ty * W + tx] = c[2] ? 2 : c[1] ? 1 : 0;
        most[ty * W + tx] = c.indexOf(Math.max(...c));
      }
    out.results.push(confusion("height (tile, highest) vs height.png", hi, height.px));
    out.results.push(confusion("height (tile, most) vs height.png", most, height.px));
  }
  const terrain = png("terrain");
  if (terrain && terrain.w === W && terrain.h === H) out.results.push(confusion("terrain vs terrain.png", Array.from(L.layers.terrain.data), terrain.px));

  // Summary numbers and starts.
  const info = L.layers.info.data;
  out.numbers = { walkPct: [info.walkPct, meta.walk], buildPct: [info.buildPct, meta.build], partialTiles: [info.partialTiles, meta.partial], mixedTiles: [info.mixedTiles, meta.mixed] };
  const theirStarts = (meta.units || []).filter(u => u.role === "start").map(u => `${u.owner}:${u.x},${u.y}`).sort();
  const ourStarts = info.starts.map(s => `${s.slot}:${s.xPx},${s.yPx}`).sort();
  out.starts = { same: JSON.stringify(theirStarts) === JSON.stringify(ourStarts), ours: ourStarts, theirs: theirStarts };

  if (process.argv.includes("--json")) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`${out.map} vs ${out.experiment} (same map file: ${out.sameFile})`);
  for (const r of out.results) {
    if (r.table) console.log(`  ${r.layer}: ${r.diff} of ${r.cells} differ (${r.diffPct}%), their values as ours ${JSON.stringify(r.mapping)}, pairs ${JSON.stringify(r.table)}`);
    else console.log(`  ${r.layer}: ${r.diff} of ${r.cells} differ (${r.diffPct}%), only ours ${r.onlyOurs}, only theirs ${r.onlyTheirs}, in ${r.diffTiles} tiles, ${r.inTilesWeBlockWhole} in tiles we block whole`);
  }
  console.log(`  numbers (ours, theirs): ${JSON.stringify(out.numbers)}`);
  console.log(`  starts same: ${out.starts.same}`);
}

main();
