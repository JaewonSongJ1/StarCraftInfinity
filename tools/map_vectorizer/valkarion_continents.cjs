// Builds one map per Valkarion continent (58 continents across 13 planets) into
// scenarios/valkarion_sector/continents/NN.json (T047, format in handoff/P013-per-continent-maps.md).
//
// - Continent 0 (여명 협곡 대륙) is copied from the live first-continent map (scenario.json + client/data/maps.js),
//   which tools/map_vectorizer/valkarion_continent.cjs makes. It is checked to be identical.
// - Continents 1..57 are generated: the continent's name picks the landform (archipelago, strait, canyon,
//   inner sea, supercontinent, plain), the planet picks the naming theme and tilesets, and a seed fixed per
//   continent makes the coast, cities, regions, routes and faction start areas. Nothing is traced from an image.
//
// Same seed -> same files. Run from the repo root:
//   node tools/map_vectorizer/valkarion_continents.cjs           (writes all 58 files, then checks them)
//   node tools/map_vectorizer/valkarion_continents.cjs --check   (only checks the files on disk)
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..", "..");
const SC_DIR = path.join(ROOT, "scenarios", "valkarion_sector");
const OUT_DIR = path.join(SC_DIR, "continents");
const CHECK_ONLY = process.argv.includes("--check");
const BASE_SEED = 47047;
const FACTIONS = ["valk_terran", "valk_zerg", "valk_protoss"];

// ---------- frame (same bounds as the scenario's mapBackdrop, for every continent) ----------
const B = { minLon: 2, maxLon: 96, minLat: 2, maxLat: 58 };
const RES = 0.25;
const W = Math.round((B.maxLon - B.minLon) / RES);
const H = Math.round((B.maxLat - B.minLat) / RES);
const cx = i => B.minLon + (i + 0.5) * RES;
const cy = j => B.minLat + (j + 0.5) * RES;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// ---------- seeded randomness ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(ix, iy, s) {
  let h = (ix * 374761393 + iy * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}
function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
}
function fbm(x, y, s, oct = 4) {
  let sum = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f, s + o * 101); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm - 0.5;
}

// ---------- geometry helpers ----------
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polysOf = g => (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]);
const pointInGeometry = (pt, g) => polysOf(g).some(p => pointInRing(pt, p[0]) && !p.slice(1).some(h => pointInRing(pt, h)));
const signedArea = r => { let a = 0; for (let q = 0; q < r.length - 1; q++) a += r[q][0] * r[q + 1][1] - r[q + 1][0] * r[q][1]; return a / 2; };

// Outline of a set of grid cells as GeoJSON polygons (outer rings counter-clockwise, holes clockwise).
function traceCells(cellTest) {
  const out = new Map();
  const add = (x0, y0, x1, y1) => { const k = `${x0},${y0}`; (out.get(k) || out.set(k, []).get(k)).push([x1, y1]); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!cellTest(j * W + i)) continue;
    const inR = (ni, nj) => ni >= 0 && nj >= 0 && ni < W && nj < H && cellTest(nj * W + ni);
    if (!inR(i, j - 1)) add(i, j, i + 1, j);
    if (!inR(i + 1, j)) add(i + 1, j, i + 1, j + 1);
    if (!inR(i, j + 1)) add(i + 1, j + 1, i, j + 1);
    if (!inR(i - 1, j)) add(i, j + 1, i, j);
  }
  const rings = [];
  while (out.size) {
    const startKey = out.keys().next().value;
    let [x, y] = startKey.split(",").map(Number);
    const ring = [[x, y]];
    let prev = null;
    for (;;) {
      const k = `${x},${y}`, cand = out.get(k);
      if (!cand) break;
      let pick = 0;
      if (cand.length > 1 && prev) {
        const dx = x - prev[0], dy = y - prev[1];
        pick = cand.findIndex(([nx, ny]) => (nx - x) === -dy && (ny - y) === dx);
        if (pick < 0) pick = 0;
      }
      const [nx, ny] = cand.splice(pick, 1)[0];
      if (!cand.length) out.delete(k);
      prev = [x, y]; x = nx; y = ny;
      ring.push([x, y]);
      if (`${x},${y}` === startKey) break;
    }
    const simp = [];
    for (let q = 0; q < ring.length - 1; q++) {
      const a = ring[(q - 1 + ring.length - 1) % (ring.length - 1)], b = ring[q], c = ring[q + 1];
      if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) simp.push(b);
    }
    const pts = simp.map(([gx, gy]) => [+(B.minLon + gx * RES).toFixed(2), +(B.minLat + gy * RES).toFixed(2)]);
    pts.push(pts[0]);
    rings.push(pts);
  }
  const polys = rings.filter(r => signedArea(r) > 0).map(o => [o]);
  for (const h of rings.filter(r => signedArea(r) < 0)) (polys.find(pl => pointInRing(h[0], pl[0])) || polys[0]).push(h);
  return polys;
}

// ---------- themes: planet -> names, descriptions, tilesets ----------
const THEMES = {
  dawn: { tiles: { Twilight: 3, Badlands: 2, Jungle: 1, Ice: 1 },
    adj: ["여명", "새벽", "금빛", "유리", "은빛", "안개", "햇살", "노을", "청람", "동틀녘", "이슬", "맑은", "옅은빛", "첫빛"],
    land: ["평원", "고원", "분지", "능선", "구릉", "계곡", "벌판", "대지"], res: ["광맥", "채굴장", "가스 간헐천", "수정 지대"],
    feel: ["새벽빛이 가장 먼저 닿는", "옅은 안개가 낮게 깔린", "바람이 잔잔하고 시야가 트인", "아침 이슬이 마르지 않는", "금빛 암반이 드러난"] },
  volcanic: { tiles: { Ashworld: 5, Badlands: 1 },
    adj: ["용암", "적열", "화염", "잿빛", "유황", "흑요", "현무", "불꽃", "홍염", "숯빛", "열풍", "흑철", "검붉은", "분화"],
    land: ["화구", "용암 평원", "잿벌판", "분석구", "능선", "고원", "열곡", "대지"], res: ["유황 광맥", "지열 간헐천", "흑요석 광산", "용암 광맥"],
    feel: ["식은 용암이 굳어 생긴", "유황 연기가 피어오르는", "화산재가 두껍게 쌓인", "지열로 땅이 달아오른", "검은 현무암이 갈라진"] },
  jungle: { tiles: { Jungle: 5, Twilight: 1 },
    adj: ["비취", "덩굴", "이끼", "포자", "운무", "태고", "녹음", "고사리", "독꽃", "넝쿨", "수림", "습윤", "초록", "뿌리"],
    land: ["밀림", "수림", "습지", "늪", "분지", "고원", "계곡", "구릉"], res: ["포자 군락지", "수액 샘", "균사 광맥", "생체 가스 늪"],
    feel: ["거대한 나무뿌리가 땅을 뒤덮은", "늘 안개가 끼어 축축한", "덩굴이 길을 가로막는", "독성 꽃가루가 떠다니는", "이끼가 두껍게 깔린"] },
  imperial: { tiles: { Installation: 2, Badlands: 3, "Space Platform": 1 },
    adj: ["황금", "철벽", "석조", "청동", "왕관", "대리석", "옛", "제국", "기념비", "성벽", "깃발", "왕도", "백석", "붉은 지붕"],
    land: ["성곽 도시", "산업 구역", "광장", "농경지", "고지", "평원", "구역", "교외"], res: ["정제소", "제련소", "광물 창고", "가스 정제 단지"],
    feel: ["옛 제국의 석조 건물이 남아 있는", "넓은 대로가 사방으로 뻗은", "무너진 성벽이 둘러싼", "공장 굴뚝이 늘어선", "잘 닦인 보급 도로가 지나는"] },
  ice: { tiles: { Ice: 6 },
    adj: ["백빙", "동토", "오로라", "심빙", "서리", "설원", "빙하", "눈보라", "청빙", "극지", "한파", "유빙", "얼음꽃", "흰"],
    land: ["빙원", "설원", "빙붕", "빙하 계곡", "고원", "능선", "분지", "단애"], res: ["얼음 광맥", "냉각 수정지", "동결 가스전", "빙하 아래 광산"],
    feel: ["끝없는 눈보라가 몰아치는", "두꺼운 얼음이 땅을 덮은", "오로라가 밤하늘을 가르는", "영구 동토가 단단히 얼어붙은", "빙하가 천천히 흘러내리는"] },
  desert: { tiles: { Desert: 5, Badlands: 2 },
    adj: ["황사", "사구", "모래", "태양", "작열", "열사", "신기루", "붉은", "풍식", "단층", "적색", "건조", "황토", "메마른"],
    land: ["사막", "사구 지대", "암석 사막", "메사", "협곡", "고원", "분지", "평원"], res: ["오아시스", "수정 사막", "가스 간헐천", "사막 광맥"],
    feel: ["모래 폭풍이 자주 휩쓰는", "햇볕에 바위가 갈라진", "바람에 깎인 바위 기둥이 늘어선", "신기루가 아른거리는", "붉은 흙먼지가 날리는"] },
  dusk: { tiles: { Twilight: 5, "Space Platform": 1 },
    adj: ["박명", "암흑", "그림자", "어스름", "검은", "달빛", "심야", "경계", "회색", "별그늘", "희미한", "흑막", "잿빛", "그늘"],
    land: ["음영 평원", "암흑 분지", "협곡", "고원", "능선", "계곡", "벌판", "대지"], res: ["암흑 수정 광맥", "그늘 광산", "어둠 가스전", "흑수정 지대"],
    feel: ["해가 지평선 아래에 머무는", "낮에도 어스름이 깔린", "그림자가 길게 드리운", "희미한 별빛만 비치는", "차가운 회색빛이 감도는"] },
  ocean: { tiles: { Jungle: 2, Badlands: 2, Twilight: 1, Installation: 1 },
    adj: ["진주", "산호", "폭풍", "등대", "조선", "외해", "파도", "물보라", "청해", "조류", "항로", "소금", "해무", "썰물"],
    land: ["해안 평야", "갯벌", "염전", "곶", "고원", "구릉", "평원", "해안 단구"], res: ["해저 광맥", "염전", "심해 가스전", "산호 광상"],
    feel: ["파도 소리가 끊이지 않는", "썰물 때 넓은 갯벌이 드러나는", "짠 바닷바람이 부는", "산호초가 얕게 깔린", "짙은 해무가 자주 끼는"] },
  crystal: { tiles: { Twilight: 3, "Space Platform": 2, Ice: 1 },
    adj: ["수정", "공명", "침묵", "성소", "별빛", "영롱", "빛살", "공허", "천상", "은하", "결정", "파동", "고요", "성운"],
    land: ["수정 평원", "첨탑 지대", "고원", "분지", "단애", "능선", "계곡", "대지"], res: ["공명 수정 광맥", "에테르 샘", "결정 광산", "빛 수정 지대"],
    feel: ["거대한 수정 기둥이 솟은", "땅 밑에서 낮은 공명음이 울리는", "별빛이 수정에 반사되는", "고요하고 차가운 빛이 감도는", "결정 조각이 바닥에 흩어진"] },
  wind: { tiles: { Badlands: 3, Twilight: 2, Desert: 1 },
    adj: ["질풍", "구름", "백악", "천공", "서풍", "동풍", "바람", "하늘", "회오리", "청공", "깃털", "높바람", "석회", "흰구름"],
    land: ["바람 고원", "석회 대지", "단애", "협곡", "능선", "고원", "분지", "평원"], res: ["풍화 광맥", "백악 채석장", "기류 가스전", "석회 광산"],
    feel: ["거센 바람이 쉬지 않고 부는", "구름이 발아래로 지나가는", "흰 석회암 절벽이 이어진", "바람에 깎인 고원이 펼쳐진", "회오리가 자주 이는"] },
  ruin: { tiles: { Installation: 2, "Space Platform": 3, Twilight: 1 },
    adj: ["관문", "유적", "외곽", "중추", "고대", "잊힌", "봉인", "폐허", "파편", "종말", "망각", "마지막", "옛 문명", "무너진"],
    land: ["유적 평원", "폐허 지대", "고원", "분지", "능선", "대지", "구역", "벌판"], res: ["고대 동력로", "유물 광맥", "봉인 수정지", "옛 발전소"],
    feel: ["고대 문명의 잔해가 흩어진", "봉인된 구조물이 땅에 박힌", "무너진 탑이 늘어선", "알 수 없는 기계음이 울리는", "오래전 전쟁의 흔적이 남은"] }
};
const PLANET_THEME = { orion_ix: "dawn", caldera_ix: "volcanic", veloria: "jungle", arkon_prime: "imperial", kryos_iii: "ice",
  solaris: "desert", nyx_vii: "dusk", orbis: "ocean", drakos: "desert", aetheria: "crystal", volkan_v: "volcanic",
  zephyr_ii: "wind", omega_haven: "ruin" };
// a continent's name can tilt its tilesets
const TILE_HINTS = [[/화구|용암|적열|흑철/, "Ashworld"], [/빙|서리|북극|동토|오로라/, "Ice"], [/밀림|습지|수림|포자|덩굴/, "Jungle"],
  [/사막|황사|모래|오아시스|사구/, "Desert"], [/요새|방벽|항만|조선|관문|보루|방어선/, "Installation"], [/고원|평원|변경/, "Badlands"]];
const CHOKE = ["협곡", "회랑", "고개", "관문", "협로", "길목"];
const PORT = ["만", "항", "해안", "포구", "곶", "나루"];
const ISLE = ["섬", "환초", "암초섬", "외딴섬"];
const CAPITAL = { valk_terran: ["사령부", "강하 기지", "요새 기지"], valk_protoss: ["성소", "관문 성소", "첨탑"], valk_zerg: ["둥지", "군락", "산란지"] };
const VALUE = {
  capital: ["이 대륙에 자리 잡은 세력의 본거지로, 전선 전체를 지휘하는 중심입니다.", "세력의 주력과 지휘부가 모인 곳이라 빼앗기면 전선이 무너집니다."],
  port: ["함선과 수송선이 드나드는 항구라 해상 보급로를 쥐고 있습니다.", "바닷길을 지키는 해안 요충지입니다."],
  island: ["뭍과 떨어져 있어 지키기 쉽고, 주변 뱃길을 감시하기 좋습니다.", "바다 건너 홀로 떨어진 거점이라 증원이 오기 어렵습니다."],
  resource: ["광물과 가스가 풍부해 장기전을 버티게 해 주는 자원지입니다.", "이곳의 자원을 쥐는 세력이 대륙의 군수 생산을 좌우합니다."],
  choke: ["좁은 길목이라 적은 병력으로도 큰 부대를 막을 수 있습니다.", "두 지역을 잇는 몇 안 되는 통로라 다툼이 잦습니다."],
  plain: ["여러 길이 만나 병력이 오가기 좋은 내륙 거점입니다.", "주변 지역을 내려다보는 전진 기지 자리입니다.", "전선 뒤편에서 병력을 모으고 재보급하기 좋은 곳입니다.", "넓게 트여 있어 대규모 부대를 펼치기 좋습니다."]
};
const MISSION = { capital: "본거지", port: "항만 거점", island: "고립 거점", resource: "자원 요충", choke: "회랑 요충" };
const MISSION_PLAIN = ["전선", "외곽 거점", "보급 기지", "전진 기지", "방어 고원", "접경지"];

// ---------- landform per continent ----------
function landformOf(name) {
  if (/군도|섬|환초/.test(name)) return /환초/.test(name) ? "atoll" : "archipelago";
  if (/해협/.test(name)) return "strait";
  if (/초대륙/.test(name)) return "super";
  if (/협곡|회랑|단애|해구|단층|절벽/.test(name)) return "canyon";
  if (/분지|오아시스|삼각주|습지/.test(name)) return "innersea";
  return "plain";
}

function generate(index, planet, contName) {
  const rnd = mulberry32(BASE_SEED + index * 7919);
  const R = (a, b) => a + (b - a) * rnd();
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const seed = BASE_SEED + index * 131;
  const theme = THEMES[PLANET_THEME[planet.id]];
  let form = landformOf(contName);
  if (form === "plain") form = pick(["plain", "plain", "canyon", "innersea"]); // some variety for plain names

  // ---- land mask ----
  const ccx = 49 + R(-4, 4), ccy = 30 + R(-2.5, 2.5);
  const Rx = form === "super" ? R(42, 44) : R(34, 41), Ry = form === "super" ? R(24, 25) : R(19, 23.5);
  const harm = [2, 3, 4, 5, 6].map(k => ({ k, a: R(0, 0.16) / Math.sqrt(k - 1), ph: R(0, Math.PI * 2) }));
  const radius = th => 1 + harm.reduce((s, h) => s + h.a * Math.cos(h.k * th + h.ph), 0);
  const bays = [];
  for (let b = 0, nb = 1 + Math.floor(R(0, 4)); b < nb; b++) {
    const th = R(0, Math.PI * 2), rr = radius(th);
    bays.push({ x: ccx + Math.cos(th) * Rx * rr * R(0.82, 0.92), y: ccy + Math.sin(th) * Ry * rr * R(0.82, 0.92), r: R(3, 6.5) });
  }
  const blobs = []; // archipelago / atoll islands
  if (form === "archipelago" || form === "atoll") {
    const n = form === "atoll" ? Math.floor(R(7, 10)) : Math.floor(R(5, 8));
    for (let b = 0; b < n; b++) {
      let best = null, bd = -1;
      for (let t = 0; t < 40; t++) {
        let x, y;
        if (form === "atoll") { const th = (b / n) * Math.PI * 2 + R(-0.25, 0.25); x = ccx + Math.cos(th) * Rx * R(0.72, 0.9); y = ccy + Math.sin(th) * Ry * R(0.7, 0.9); }
        else { x = R(14, 84); y = R(11, 49); }
        const d = Math.min(...blobs.map(o => Math.hypot(o.x - x, o.y - y)), 99);
        if (d > bd) { bd = d; best = { x, y }; }
      }
      const big = form === "atoll" ? R(5.5, 8) : (b === 0 ? R(9, 12) : R(4.5, 9));
      blobs.push({ x: best.x, y: best.y, rx: big * R(1, 1.35), ry: big * R(0.75, 1) });
    }
  }
  const smallIsles = [];
  for (let s = 0, ns = form === "archipelago" || form === "atoll" ? 0 : Math.floor(R(0, 4)); s < ns; s++) {
    const th = R(0, Math.PI * 2), rr = radius(th);
    smallIsles.push({ x: ccx + Math.cos(th) * Rx * rr * R(1.1, 1.2), y: ccy + Math.sin(th) * Ry * rr * R(1.12, 1.25), r: R(1.8, 2.8) });
  }
  // rift (canyon or strait) across the land, or an inner sea
  let rift = null, bridges = [], lake = null;
  if (form === "canyon" || form === "strait" || form === "super") {
    const ang = R(-0.6, 0.6) + (rnd() < 0.3 ? Math.PI / 2 : 0); // mostly west-east, sometimes north-south
    const dx = Math.cos(ang), dy = Math.sin(ang) * (Ry / Rx), L = form === "strait" ? 1.4 : 0.95;
    rift = [];
    for (let t = -1; t <= 1.0001; t += 0.125) {
      const j = form === "strait" ? R(-1.2, 1.2) : R(-1.8, 1.8);
      rift.push([ccx + dx * Rx * t * L - dy * j, ccy + dy * Rx * t * L + dx * j]);
    }
    if (form !== "strait") for (let b = 0, nb = 1 + Math.floor(R(0, 2)); b < nb; b++) bridges.push(R(0.28, 0.72));
  }
  if (form === "innersea" || form === "super") lake = { x: ccx + R(-8, 8), y: ccy + R(-5, 5), rx: R(5, 9), ry: R(3.5, 6) };

  const riftAt = (x, y) => {
    if (!rift) return false;
    let d = Infinity, best = 0, acc = 0, total = 0;
    for (let i = 0; i < rift.length - 1; i++) total += Math.hypot(rift[i + 1][0] - rift[i][0], rift[i + 1][1] - rift[i][1]);
    for (let i = 0; i < rift.length - 1; i++) {
      const [ax, ay] = rift[i], [bx, by] = rift[i + 1], seg = Math.hypot(bx - ax, by - ay);
      const dd = segDist(x, y, ax, ay, bx, by);
      if (dd < d) { d = dd; const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (seg * seg))); best = acc + t * seg; }
      acc += seg;
    }
    const along = best / total;
    let gap = 1;
    for (const b of bridges) gap = Math.min(gap, Math.max(0, Math.min(1, (Math.abs(along - b) * total - 1.4) / 3.2)));
    const base = form === "strait" ? 2.6 : 1.9;
    const taper = form === "strait" ? 1 : Math.min(1, along * 3, (1 - along) * 3);
    const width = gap * (0.35 + base * taper) + 0.9 * fbm(x / 1.4, y / 1.4, seed + 21) + 0.4 * fbm(x / 0.6, y / 0.6, seed + 23);
    return width > 0.05 && d < width;
  };

  const land = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = cx(i), y = cy(j);
    if (x < 4.5 || x > 93.5 || y < 4.5 || y > 55.5) continue;
    const n1 = 2.4 * fbm(x / 7, y / 7, seed) + 0.9 * fbm(x / 2.2, y / 2.2, seed + 7);
    let isLand = false;
    if (blobs.length) {
      for (const b of blobs) if ((1 - Math.hypot((x - b.x) / b.rx, (y - b.y) / b.ry)) * Math.min(b.rx, b.ry) + n1 * 0.8 > 0) { isLand = true; break; }
    } else {
      const ex = (x - ccx) / Rx, ey = (y - ccy) / Ry, rho = Math.hypot(ex, ey), th = Math.atan2(ey, ex);
      isLand = (radius(th) - rho) * Math.min(Rx, Ry) + n1 > 0;
      if (isLand) for (const b of bays) if (Math.hypot(x - b.x, y - b.y) < b.r + 1.2 * fbm(x / 1.5, y / 1.5, seed + 3)) { isLand = false; break; }
      if (isLand && lake && Math.hypot((x - lake.x) / lake.rx, (y - lake.y) / lake.ry) < 1 + 0.35 * fbm(x / 2, y / 2, seed + 9)) isLand = false;
      if (isLand && riftAt(x, y)) isLand = false;
    }
    if (!isLand) for (const s of smallIsles) if (Math.hypot(x - s.x, (y - s.y) * 1.15) < s.r + 0.8 * fbm(x / 1.1, y / 1.1, seed + 11)) { isLand = true; break; }
    if (isLand) land[j * W + i] = 1;
  }

  // ---- small pockets of water shut inside the land fill up (they would show as specks) ----
  {
    const wseen = new Uint8Array(W * H);
    for (let c0 = 0; c0 < W * H; c0++) {
      if (land[c0] || wseen[c0]) continue;
      const cells = [c0]; wseen[c0] = 1;
      for (let q = 0; q < cells.length; q++) {
        const i = cells[q] % W, j = (cells[q] / W) | 0;
        for (const [di, dj] of N4) {
          const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const nc = nj * W + ni; if (!land[nc] && !wseen[nc]) { wseen[nc] = 1; cells.push(nc); }
        }
      }
      if (cells.length < 60) for (const c of cells) land[c] = 1;
    }
  }

  // ---- land pieces; tiny ones sink ----
  const comp = new Int32Array(W * H).fill(-1);
  let comps = [];
  for (let c = 0; c < W * H; c++) {
    if (!land[c] || comp[c] >= 0) continue;
    const cells = [c]; comp[c] = comps.length;
    for (let q = 0; q < cells.length; q++) {
      const i = cells[q] % W, j = (cells[q] / W) | 0;
      for (const [di, dj] of N4) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const nc = nj * W + ni; if (land[nc] && comp[nc] < 0) { comp[nc] = comps.length; cells.push(nc); }
      }
    }
    comps.push(cells);
  }
  const keep = comps.map((cells, k) => ({ k, cells })).filter(o => o.cells.length >= 90).sort((a, b) => b.cells.length - a.cells.length).slice(0, 12);
  const remap = new Map(keep.map((o, n) => [o.k, n]));
  for (let c = 0; c < W * H; c++) { if (comp[c] >= 0) { const n = remap.get(comp[c]); comp[c] = n === undefined ? -1 : n; if (n === undefined) land[c] = 0; } }
  comps = keep.map(o => o.cells);
  const landCells = comps.reduce((s, c) => s + c.length, 0);

  // distance to sea (cells), for inland city spots and coastal tags
  const seaDist = new Int32Array(W * H).fill(1 << 20);
  const queue = [];
  for (let c = 0; c < W * H; c++) if (!land[c]) { seaDist[c] = 0; queue.push(c); }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], i = c % W, j = (c / W) | 0;
    for (const [di, dj] of N4) {
      const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nc = nj * W + ni; if (seaDist[nc] > seaDist[c] + 1) { seaDist[nc] = seaDist[c] + 1; queue.push(nc); }
    }
  }

  // ---- cities: one in every land piece, the rest spread out (best candidate) ----
  const target = Math.max(20, Math.min(36, Math.round(landCells / 1750)));
  const cities = [];
  const cellXY = c => [cx(c % W), cy((c / W) | 0)];
  for (let k = 0; k < comps.length && cities.length < target; k++) {
    let best = comps[k][0];
    for (const c of comps[k]) if (seaDist[c] > seaDist[best]) best = c;
    cities.push({ cell: best, comp: k });
  }
  const inland = [];
  for (const cells of comps) for (const c of cells) if (seaDist[c] >= 4) inland.push(c);
  while (cities.length < target) {
    let best = -1, bd = -1;
    for (let t = 0; t < 80; t++) {
      const c = inland[Math.floor(rnd() * inland.length)];
      const [x, y] = cellXY(c);
      const d = Math.min(...cities.map(o => { const [ox, oy] = cellXY(o.cell); return Math.hypot(ox - x, oy - y); }));
      if (d > bd) { bd = d; best = c; }
    }
    if (bd < 4.2) break; // land is full
    cities.push({ cell: best, comp: comp[best] });
  }
  for (const ct of cities) { [ct.x, ct.y] = cellXY(ct.cell); ct.x = +ct.x.toFixed(2); ct.y = +ct.y.toFixed(2); ct.grow = R(-0.4, 0.8); }

  // ---- regions: noisy nearest city inside the same land piece ----
  const owner = new Int16Array(W * H).fill(-1);
  const byComp = comps.map((_, k) => cities.map((ct, n) => (ct.comp === k ? n : -1)).filter(n => n >= 0));
  for (let c = 0; c < W * H; c++) {
    if (!land[c]) continue;
    const x = cx(c % W), y = cy((c / W) | 0);
    const wx = x + 2.2 * fbm(x / 4, y / 4, seed + 31), wy = y + 2.2 * fbm(x / 4, y / 4, seed + 47);
    let best = -1, bd = Infinity;
    for (const n of byComp[comp[c]]) { const d = Math.hypot(wx - cities[n].x, wy - cities[n].y) - cities[n].grow; if (d < bd) { bd = d; best = n; } }
    owner[c] = best;
  }
  for (const [n, ct] of cities.entries()) {
    const ci = ct.cell % W, cj = (ct.cell / W) | 0;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
      const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nc = nj * W + ni; if (owner[nc] >= 0 && comp[nc] === ct.comp && Math.hypot(di, dj) * RES < 0.8) owner[nc] = n;
    }
  }
  // each city keeps only the piece that holds it; stray pieces join the neighbour they touch most
  for (let pass = 0; pass < 8; pass++) {
    let moved = 0;
    const seen = new Uint8Array(W * H);
    for (let c0 = 0; c0 < W * H; c0++) {
      if (owner[c0] < 0 || seen[c0]) continue;
      const k = owner[c0], part = [c0]; seen[c0] = 1;
      for (let q = 0; q < part.length; q++) {
        const i = part[q] % W, j = (part[q] / W) | 0;
        for (const [di, dj] of N4) {
          const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const nc = nj * W + ni; if (!seen[nc] && owner[nc] === k) { seen[nc] = 1; part.push(nc); }
        }
      }
      if (part.includes(cities[k].cell)) continue;
      const votes = {};
      for (const c of part) {
        const i = c % W, j = (c / W) | 0;
        for (const [di, dj] of N4) {
          const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
          const o = owner[nj * W + ni]; if (o >= 0 && o !== k) votes[o] = (votes[o] || 0) + 1;
        }
      }
      const to = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
      for (const c of part) { owner[c] = to ? +to[0] : -1; if (!to) land[c] = 0; }
      moved++;
    }
    if (!moved) break;
  }

  // ---- routes: shared borders, then sea lanes that join the land pieces ----
  const border = new Map();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = owner[j * W + i]; if (a < 0) continue;
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const ni = i + di, nj = j + dj; if (ni >= W || nj >= H) continue;
      const b = owner[nj * W + ni]; if (b < 0 || b === a) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      border.set(key, (border.get(key) || 0) + 1);
    }
  }
  const edges = new Set();
  const addEdge = (a, b) => { if (a !== b) edges.add(a < b ? `${a}|${b}` : `${b}|${a}`); };
  for (const [key, len] of border) if (len >= 4) { const [a, b] = key.split("|").map(Number); addEdge(a, b); }
  // join anything still apart (land pieces, or cities only touching at corners) by the closest pair of cities
  const seaLane = new Set();
  const groupsOf = () => {
    const g = new Array(cities.length).fill(-1); let n = 0;
    const adj = cities.map(() => []);
    for (const e of edges) { const [a, b] = e.split("|").map(Number); adj[a].push(b); adj[b].push(a); }
    for (let s = 0; s < cities.length; s++) {
      if (g[s] >= 0) continue; g[s] = n; const q = [s];
      while (q.length) for (const o of adj[q.shift()]) if (g[o] < 0) { g[o] = n; q.push(o); }
      n++;
    }
    return { g, n };
  };
  for (;;) {
    const { g, n } = groupsOf(); if (n <= 1) break;
    let best = null, bd = Infinity;
    for (let a = 0; a < cities.length; a++) for (let b = 0; b < cities.length; b++) {
      if (g[a] !== 0 || g[b] === 0) continue;
      const d = Math.hypot(cities[a].x - cities[b].x, cities[a].y - cities[b].y);
      if (d < bd) { bd = d; best = [a, b]; }
    }
    addEdge(best[0], best[1]);
    if (cities[best[0]].comp !== cities[best[1]].comp) seaLane.add(best[0] < best[1] ? `${best[0]}|${best[1]}` : `${best[1]}|${best[0]}`);
  }
  // a second sea lane for each smaller land piece when a near neighbour is close enough
  for (let k = 1; k < comps.length; k++) {
    const mine = byComp[k]; if (!mine.length) continue;
    const cand = [];
    for (const a of mine) for (let b = 0; b < cities.length; b++) {
      if (cities[b].comp === k) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`; if (edges.has(key)) continue;
      cand.push([Math.hypot(cities[a].x - cities[b].x, cities[a].y - cities[b].y), a, b]);
    }
    cand.sort((p, q) => p[0] - q[0]);
    if (cand.length && cand[0][0] < 14) { addEdge(cand[0][1], cand[0][2]); seaLane.add(cand[0][1] < cand[0][2] ? `${cand[0][1]}|${cand[0][2]}` : `${cand[0][2]}|${cand[0][1]}`); }
  }
  const adj = cities.map(() => []);
  for (const e of edges) { const [a, b] = e.split("|").map(Number); adj[a].push(b); adj[b].push(a); }

  // ---- faction start areas: three far-apart seeds, then grow in turns over the route graph ----
  const hops = s => { const d = new Array(cities.length).fill(1e9); d[s] = 0; const q = [s]; while (q.length) { const a = q.shift(); for (const o of adj[a]) if (d[o] > d[a] + 1) { d[o] = d[a] + 1; q.push(o); } } return d; };
  const far = (from) => { let best = 0, bv = -1; for (let n = 0; n < cities.length; n++) { const v = Math.min(...from.map(f => f[n])) + 0.001 * rnd(); if (v > bv) { bv = v; best = n; } } return best; };
  const s0 = Math.floor(rnd() * cities.length);
  const s1 = far([hops(s0)]);
  const s2 = far([hops(s1)]);
  const s3 = far([hops(s1), hops(s2)]);
  const seeds = [s1, s2, s3];
  const order = FACTIONS.slice().sort(() => rnd() - 0.5);
  const fac = new Array(cities.length).fill(-1);
  const dist = seeds.map(hops);
  seeds.forEach((s, f) => { fac[s] = f; });
  for (let guard = 0; guard < 1000 && fac.includes(-1); guard++) {
    let grew = false;
    for (let f = 0; f < 3; f++) {
      let best = -1, bd = Infinity;
      for (let n = 0; n < cities.length; n++) {
        if (fac[n] !== -1 || !adj[n].some(o => fac[o] === f)) continue;
        const d = dist[f][n] + 0.01 * Math.hypot(cities[n].x - cities[seeds[f]].x, cities[n].y - cities[seeds[f]].y);
        if (d < bd) { bd = d; best = n; }
      }
      if (best >= 0) { fac[best] = f; grew = true; }
    }
    if (!grew) break;
  }

  // ---- ids (north-west first), tags, names, descriptions ----
  const idxOrder = cities.map((_, n) => n).sort((a, b) => (cities[b].y - cities[a].y) || (cities[a].x - cities[b].x));
  const pad = (v, w) => String(v).padStart(w, "0");
  const idOf = new Array(cities.length);
  idxOrder.forEach((n, k) => { idOf[n] = `c${pad(index, 2)}_${pad(k + 1, 2)}`; });
  const largest = 0; // comps are sorted by size
  let minX = 99, maxX = 0, minY = 99, maxY = 0;
  for (const ct of cities) { minX = Math.min(minX, ct.x); maxX = Math.max(maxX, ct.x); minY = Math.min(minY, ct.y); maxY = Math.max(maxY, ct.y); }
  const dirOf = (x, y) => {
    const fx = (x - minX) / Math.max(1, maxX - minX), fy = (y - minY) / Math.max(1, maxY - minY);
    const ns = fy > 0.64 ? "북" : fy < 0.36 ? "남" : "", ew = fx > 0.64 ? "동" : fx < 0.36 ? "서" : "";
    return ns || ew ? `${ns}${ew}부` : "중부";
  };
  const tilesBase = Object.assign({}, theme.tiles);
  for (const [re, t] of TILE_HINTS) if (re.test(contName)) tilesBase[t] = (tilesBase[t] || 0) + 4;
  const tileList = Object.entries(tilesBase).flatMap(([t, w]) => Array(w).fill(t));
  const mainTile = Object.entries(tilesBase).sort((a, b) => b[1] - a[1])[0][0];
  const usedNames = new Set(), usedAdj = new Map();
  const nodes = [];
  for (const n of idxOrder) {
    const ct = cities[n];
    const facId = order[fac[n]];
    const isIsland = ct.comp !== largest;
    const landDeg = adj[n].filter(o => !seaLane.has(n < o ? `${n}|${o}` : `${o}|${n}`)).length;
    const lanes = adj[n].length - landDeg;
    const coastal = seaDist[ct.cell] <= 10;
    const tags = [];
    let kind = "plain";
    if (seeds.includes(n)) { tags.push("capital"); kind = "capital"; }
    if (isIsland && byComp[ct.comp].length <= 2) { tags.push("island"); if (kind === "plain") kind = "island"; }
    if (lanes > 0 || (coastal && rnd() < 0.35)) { tags.push("port"); if (kind === "plain") kind = "port"; }
    if (kind !== "capital" && rnd() < 0.27) { tags.push("resource"); if (kind === "plain") kind = "resource"; }
    if (!isIsland && landDeg <= 2 && kind !== "capital") { tags.push("choke"); if (kind === "plain") kind = "choke"; }
    // name: theme word + kind word, unique in this continent
    const nounPool = kind === "capital" ? CAPITAL[facId] : kind === "island" ? ISLE : kind === "port" ? PORT : kind === "choke" ? CHOKE : kind === "resource" ? theme.res : theme.land;
    let name = null, noun = null;
    for (let t = 0; t < 200 && !name; t++) {
      const a = pick(theme.adj); noun = pick(nounPool);
      if ((usedAdj.get(a) || 0) >= (t < 100 ? 1 : 2)) continue;
      const cand = t > 150 ? `${dirOf(ct.x, ct.y)} ${a} ${noun}` : `${a} ${noun}`;
      if (!usedNames.has(cand)) { name = cand; usedAdj.set(a, (usedAdj.get(a) || 0) + 1); }
    }
    if (!name) throw new Error(`continent ${index}: ran out of names`);
    usedNames.add(name);
    const where = isIsland ? `${dirOf(ct.x, ct.y)} 바다` : dirOf(ct.x, ct.y);
    const brief = `${where}의 ${pick(theme.feel)} ${noun}입니다. ${pick(VALUE[kind])}`;
    nodes.push({
      id: idOf[n], regionId: idOf[n], name, lon: ct.x, lat: ct.y, owner: facId,
      tileset: kind === "capital" ? mainTile : pick(tileList),
      mission: kind === "plain" ? pick(MISSION_PLAIN) : MISSION[kind],
      strength: kind === "capital" ? "높음" : pick(["보통", "보통", "중간", "중간", "높음", "강함"]),
      brief, isIsland, strategicTags: tags
    });
  }
  const routes = [...edges].map(e => e.split("|").map(Number)).map(([a, b]) => [idOf[a], idOf[b]])
    .map(r => (r[0] < r[1] ? r : [r[1], r[0]])).sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] < q[1] ? -1 : 1));
  const territoryMap = Object.fromEntries(nodes.map(nd => [nd.regionId, nd.owner]));
  const features = idxOrder.map(n => {
    const nd = nodes.find(x => x.id === idOf[n]);
    return { type: "Feature", id: nd.regionId, name: nd.name, properties: { name: nd.name, owner: nd.owner }, geometry: { type: "MultiPolygon", coordinates: traceCells(c => owner[c] === n) } };
  });
  return { form, file: { index, planetId: planet.id, planetName: planet.name, continentName: contName, nodes, routes, territoryMap,
    geojson: { type: "FeatureCollection", features } } };
}

// ---------- continent 0: the live first-continent map ----------
function loadBase() {
  const sc = JSON.parse(fs.readFileSync(path.join(SC_DIR, "scenario.json"), "utf8"));
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "client", "data", "maps.js"), "utf8"), ctx);
  const feats = ctx.window.MAP_GEOJSON.valkarion;
  return { sc, feats };
}
function baseFile(sc, feats, planet, contName) {
  return { index: 0, planetId: planet.id, planetName: planet.name, continentName: contName, nodes: sc.nodes, routes: sc.routes,
    territoryMap: sc.territoryMap,
    geojson: { type: "FeatureCollection", features: feats.map(f => ({ type: "Feature", id: f.id, name: f.name,
      properties: { name: f.name, owner: sc.territoryMap[f.id] || null }, geometry: f.geometry })) } };
}

// ---------- write: one line per node / route / feature (readable, still compact) ----------
function serialize(f) {
  const L = [];
  L.push("{");
  L.push(`  "index": ${f.index}, "planetId": ${JSON.stringify(f.planetId)}, "planetName": ${JSON.stringify(f.planetName)}, "continentName": ${JSON.stringify(f.continentName)},`);
  L.push(`  "nodes": [\n${f.nodes.map(n => "    " + JSON.stringify(n)).join(",\n")}\n  ],`);
  L.push(`  "routes": [\n${f.routes.map(r => "    " + JSON.stringify(r)).join(",\n")}\n  ],`);
  L.push(`  "territoryMap": ${JSON.stringify(f.territoryMap)},`);
  L.push(`  "geojson": { "type": "FeatureCollection", "features": [\n${f.geojson.features.map(x => "    " + JSON.stringify(x)).join(",\n")}\n  ] }`);
  L.push("}");
  return L.join("\n") + "\n";
}

// ---------- checks ----------
function check(f, base) {
  const errs = [];
  const ids = f.nodes.map(n => n.id);
  if (new Set(ids).size !== ids.length) errs.push("duplicate city ids");
  const names = f.nodes.map(n => n.name);
  if (new Set(names).size !== names.length) errs.push(`duplicate names: ${names.filter((x, i) => names.indexOf(x) !== i).join(", ")}`);
  const feats = new Map(f.geojson.features.map(x => [x.id, x]));
  if (feats.size !== f.geojson.features.length) errs.push("duplicate region ids");
  for (const n of f.nodes) {
    const ft = feats.get(n.regionId);
    if (!ft) { errs.push(`${n.id}: region ${n.regionId} missing`); continue; }
    if (!pointInGeometry([n.lon, n.lat], ft.geometry)) errs.push(`${n.id} is outside its region`);
    if (n.lon < B.minLon || n.lon > B.maxLon || n.lat < B.minLat || n.lat > B.maxLat) errs.push(`${n.id} outside the frame`);
    if (!FACTIONS.includes(n.owner)) errs.push(`${n.id}: unknown owner ${n.owner}`);
  }
  for (const ft of f.geojson.features) {
    if (!f.nodes.some(n => n.regionId === ft.id)) errs.push(`region ${ft.id} has no city`);
    if (ft.geometry.coordinates.length !== 1) errs.push(`region ${ft.id} is in ${ft.geometry.coordinates.length} pieces`);
    if (f.territoryMap[ft.id] === undefined) errs.push(`territoryMap lacks ${ft.id}`);
  }
  const adj = Object.fromEntries(ids.map(i => [i, new Set()]));
  const seenR = new Set();
  for (const [a, b] of f.routes) {
    if (!adj[a] || !adj[b]) { errs.push(`route to unknown city ${a}-${b}`); continue; }
    if (a === b) errs.push(`self route ${a}`);
    const k = [a, b].sort().join("|"); if (seenR.has(k)) errs.push(`duplicate route ${k}`); seenR.add(k);
    adj[a].add(b); adj[b].add(a);
  }
  const reach = (start, allowed) => { const s = new Set([start]), q = [start]; while (q.length) for (const o of adj[q.shift()]) if (allowed(o) && !s.has(o)) { s.add(o); q.push(o); } return s; };
  if (reach(ids[0], () => true).size !== ids.length) errs.push("route graph is not connected");
  const facOk = {};
  for (const fid of FACTIONS) {
    const mine = f.nodes.filter(n => n.owner === fid).map(n => n.id);
    if (!mine.length) { errs.push(`${fid} has no city`); continue; }
    facOk[fid] = reach(mine[0], o => f.nodes.find(n => n.id === o).owner === fid).size === mine.length;
    if (!facOk[fid] && f.index !== 0) errs.push(`${fid} start area is split`);
  }
  if (base) {
    if (JSON.stringify(f.nodes) !== JSON.stringify(base.sc.nodes)) errs.push("continent 0 nodes differ from scenario.json");
    if (JSON.stringify(f.routes) !== JSON.stringify(base.sc.routes)) errs.push("continent 0 routes differ from scenario.json");
    if (JSON.stringify(f.territoryMap) !== JSON.stringify(base.sc.territoryMap)) errs.push("continent 0 territoryMap differs");
    const bf = new Map(base.feats.map(x => [x.id, x]));
    for (const ft of f.geojson.features) if (!bf.has(ft.id) || JSON.stringify(bf.get(ft.id).geometry) !== JSON.stringify(ft.geometry) || bf.get(ft.id).name !== ft.name) errs.push(`continent 0 region ${ft.id} differs from maps.js`);
    if (f.geojson.features.length !== base.feats.length) errs.push("continent 0 region count differs from maps.js");
  }
  return { errs, facOk };
}

// ---------- main ----------
const base = loadBase();
const flat = [];
for (const p of base.sc.sectorPlanets) for (const c of (p.continents.length ? p.continents : ["제1대륙"])) flat.push([p, c]);
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR);
let total = 0, bad = 0;
for (const [index, [planet, contName]] of flat.entries()) {
  const fname = path.join(OUT_DIR, `${String(index).padStart(2, "0")}.json`);
  let form = "base";
  if (!CHECK_ONLY) {
    const made = index === 0 ? { form: "base", file: baseFile(base.sc, base.feats, planet, contName) } : generate(index, planet, contName);
    form = made.form;
    fs.writeFileSync(fname, serialize(made.file));
  }
  const f = JSON.parse(fs.readFileSync(fname, "utf8"));
  const { errs, facOk } = check(f, index === 0 ? base : null);
  if (f.index !== index || f.planetId !== planet.id || f.continentName !== contName) errs.push("index / planet / continent name do not match the scenario order");
  const size = fs.statSync(fname).size; total += size;
  const counts = FACTIONS.map(fid => f.nodes.filter(n => n.owner === fid).length).join("/");
  const isles = new Set(f.nodes.filter(n => n.isIsland).map(n => n.id)).size;
  console.log(`${String(index).padStart(2, "0")} ${planet.name} · ${contName} [${form}] cities ${f.nodes.length}, routes ${f.routes.length}, islands ${isles}, factions ${counts}${index === 0 && !Object.values(facOk).every(Boolean) ? " (start areas as in the live map)" : ""}, ${(size / 1024).toFixed(0)} KB${errs.length ? "  FAIL: " + errs.join("; ") : ""}`);
  if (errs.length) bad++;
}
console.log(`${flat.length} continents, ${(total / 1024 / 1024).toFixed(2)} MB in total, ${bad} failing`);
if (bad) process.exit(1);
