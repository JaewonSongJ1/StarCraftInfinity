#!/usr/bin/env node
// 시나리오 폴더 검사 (T128). Node만 쓰고 의존성은 없다.
//
//   node .claude/skills/scenario-authoring/check-scenario.cjs scenarios/<id>
//   node .claude/skills/scenario-authoring/check-scenario.cjs --all      저장소의 scenarios/* 전부
//
// 문제는 한 줄에 하나씩 "오류"(고쳐야 함)와 "경고"(확인해 볼 것)로 낸다. 오류가 하나라도 있으면 종료 코드 1.
// 기준: docs/SCENARIO_GUIDE.md, 서버 모델 tools/ScxTool/CampaignStateModels.cs (ScenarioDefinition),
//       docs/GLOBAL_CAMPAIGN_RULES.md 1절, scenarios/character_traits.json, docs/MISSION_TYPES.md 5절.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO = path.resolve(__dirname, "..", "..", "..");
const RACES = ["Terran", "Zerg", "Protoss"];
const BANNED_PORTRAITS = new Set([16, 20, 75, 77, 79, 87, 151]); // GLOBAL_CAMPAIGN_RULES 1-1, SCENARIO_GUIDE ⑨
const BANNED_WORDS = ["취미"];
const TILESETS = ["Badlands", "Space Platform", "Installation", "Ashworld", "Jungle", "Desert", "Ice", "Twilight"]; // BaseMapCatalog.TilesetName
const STATUS_RANK = { active: 0, draft: 1, in_development: 2 };
// 원작 인물·집단 이름. 이름(또는 띄어 쓴 한 토막)이 이 중 하나와 "완전히 같을" 때만 잡는다. 비슷한 느낌의 이름은 괜찮다.
const CANON_NAMES = [
  "레이너", "짐 레이너", "케리건", "사라 케리건", "제라툴", "피닉스", "태사다르", "알다리스", "멩스크", "아크튜러스 멩스크",
  "발레리안", "아르타니스", "듀갈", "스투코프", "듀크", "에드먼드 듀크", "오버마인드", "타이커스", "핀들레이", "노바", "호너",
  "매트 호너", "스완", "카락스", "보라준", "아바투르", "자가라", "이즈샤", "데하카", "아몬", "나루드", "라자갈", "셀렌디스",
  "로하나", "모하디", "우르세이", "네라짐", "탈다림", "켈모리안", "우모자", "코랄의 후예", "레이너 특공대", "다엘라암", "뫼비우스",
  "Raynor", "Jim Raynor", "Kerrigan", "Sarah Kerrigan", "Zeratul", "Fenix", "Tassadar", "Aldaris", "Mengsk", "Arcturus Mengsk",
  "Valerian", "Artanis", "DuGalle", "Stukov", "Duke", "Edmund Duke", "Overmind", "Tychus", "Findlay", "Nova", "Horner",
  "Matt Horner", "Swann", "Karax", "Vorazun", "Abathur", "Zagara", "Izsha", "Dehaka", "Amon", "Narud", "Raszagal", "Selendis",
  "Rohana", "Mohandar", "Urun", "Nerazim", "Tal'darim", "Kel-Morian", "Umojan", "Sons of Korhal", "Raynor's Raiders", "Daelaam", "Moebius"
];
const CANON = new Set(CANON_NAMES.map(n => n.toLowerCase()));

// 서버 모델(CampaignStateModels.cs)의 형식. 서버는 모르는 필드를 무시하지만, 아는 필드의 형식이 다르면 scenario.json을 못 읽는다.
// s 문자열, i 정수, n 수, b 참/거짓, a 아무거나, [x] 목록, {x} 키→값, 객체는 필드 표. "?" = null 허용.
const MEMBER = { id: "s", name: "s", title: "s", isLeader: "b", portraitUnitId: "i", speechStyle: "s", personality: "s", traits: ["s"], activeYears: ["i"], speechRegister: "s", registerNote: "s" };
// 시작 판도 규칙 한 세력 몫 (T133·T134, SCENARIO_GUIDE ③ "시작 판도")
const LAYOUT_RULE = { count: ["i"], fill: "b", contiguous: "b", requireTag: "s", mustHold: ["s"], reason: "s" };
const STRATEGIC_TAGS = ["capital", "choke", "resource", "port", "island"];
// 시작 판도가 바뀌면 맞지 않게 되는 도시 표시 말(주인이나 시작 위치를 뜻함)
const OWNER_BOUND_LABEL = /본거지|초기 교두보|구조 가능|EP\d+\s*M\d+/;
const MODEL = {
  id: "s", deployFolder: "s?", kind: "s", author: "s", name: "s", subtitle: "s", arc: "s", description: "s",
  sectorName: "s", planetName: "s", continents: ["s"],
  sectorPlanets: [{ id: "s", name: "s", continents: ["s"] }],
  missionCountOptions: ["a"], playerFactionId: "s", finalBossFactionId: "s?", compactFootholdFactions: ["s"],
  factions: [{
    id: "s", name: "s", race: "s", color: "s", power: "i", status: "s", leader: "s", minor: "b", playable: "b", noDiplomacy: "b",
    doctrine: "s", finalGoal: "s",
    playerCharacter: { id: "s", name: "s", title: "s", identity: "s", portraitUnitId: "i", addressForms: ["s"], addressNote: "s" },
    fieldHero: { name: "s", title: "s" }
  }],
  diplomacyDefaults: [{ factionA: "s", factionB: "s", trust: "i", status: "s", note: "s" }],
  raceStorylines: { "*": { goalShort: "s", missionDirective: "s", vsTerranDirective: "s", vsZergDirective: "s", endingTitle: "s", endingDesc: "s" } },
  initialLayoutsByRace: { "*": { nodeOwners: { "*": "s" }, flashpointId: "s?" } },
  startLayout: { vary: "b", note: "s", factions: { "*": LAYOUT_RULE }, byRace: { "*": { factions: { "*": LAYOUT_RULE } } } },
  historicalEvents: [{ id: "s", minProgress: "n", year: "i?", title: "s", absorptions: [{ from: "s", to: "s" }], arrivals: [{ factionId: "s", preferredNodes: ["s"], count: "i" }] }],
  historicalBattles: [{ id: "s", year: "i", yearRange: ["i"], title: "s", nodeIds: ["s"], factions: ["s"], allianceMode: { sideA: ["s"], sideB: ["s"], label: "s" }, summary: "s" }],
  territoryMap: { "*": "s" }, routes: [["s"]],
  nodes: [{ id: "s", regionId: "s", name: "s", lon: "n", lat: "n", owner: "s", flashpoint: "b", tileset: "s", mission: "s", strength: "s", brief: "s", isIsland: "b", strategicTags: ["s"] }],
  bonuses: ["s"],
  briefingCast: { adjutants: { "*": Object.assign({ factionId: "s", relation: "s", playerTitle: "s", playerAddress: "s", hqScene: "s" }, MEMBER) }, factionMembers: { "*": [MEMBER] } },
  briefingMedium: "s", enemyAlliances: { allowed: [["s"]] },
  traitorFactions: [{ id: "s", race: "s", name: "s", nameEn: "s", kind: "s", summary: "s", summaryEn: "s", color: "s", splitFrom: "s", emblem: "s", motive: "s", alliesWith: ["s"], allianceNote: "s", earliestPhase: "s", leader: MEMBER }],
  status: "s", vocabulary: { note: "s", use: ["s"], avoid: ["s"] }, order: "i?"
};

function makeReport() {
  const lines = [];
  return {
    lines,
    error: (where, msg) => lines.push({ level: "오류", where, msg }),
    warn: (where, msg) => lines.push({ level: "경고", where, msg }),
    // 같은 종류의 작은 경고는 한 줄로 모은다
    notes: {},
    note(kind, where) { (this.notes[kind] = this.notes[kind] || []).push(where); }
  };
}

function typeName(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "목록";
  if (typeof v === "number") return Number.isInteger(v) ? "정수" : "수";
  return { string: "문자열", boolean: "참/거짓", object: "객체" }[typeof v] || typeof v;
}

function checkType(value, spec, where, r) {
  if (value === undefined) return;
  if (typeof spec === "string") {
    const nullable = spec.endsWith("?");
    const t = nullable ? spec.slice(0, -1) : spec;
    if (value === null) {
      if (!nullable && t !== "s" && t !== "a") r.error(where, "null을 넣을 수 없다(서버가 읽지 못함)");
      return;
    }
    const ok = t === "a" || (t === "s" && typeof value === "string") || (t === "b" && typeof value === "boolean") ||
      (t === "i" && Number.isInteger(value)) || (t === "n" && typeof value === "number");
    if (!ok) r.error(where, `형식: ${typeName(value)}. 서버는 ${{ s: "문자열", b: "참/거짓", i: "정수", n: "수" }[t]}로 읽는다`);
    return;
  }
  if (value === null) return; // 목록·객체 자리의 null은 서버가 기본값으로 둔다
  if (Array.isArray(spec)) {
    if (!Array.isArray(value)) return r.error(where, `형식: ${typeName(value)}. 서버는 목록으로 읽는다`);
    value.forEach((v, i) => checkType(v, spec[0], `${where}[${i}]`, r));
    return;
  }
  if (typeof value !== "object" || Array.isArray(value)) return r.error(where, `형식: ${typeName(value)}. 서버는 객체로 읽는다`);
  if (spec["*"]) {
    for (const [k, v] of Object.entries(value)) checkType(v, spec["*"], `${where}.${k}`, r);
    return;
  }
  const lower = Object.fromEntries(Object.keys(spec).map(k => [k.toLowerCase(), k]));
  for (const [k, v] of Object.entries(value)) {
    const known = lower[k.toLowerCase()];
    if (known) checkType(v, spec[known], where ? `${where}.${k}` : k, r);
  }
}

function readJson(file, r, label) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    r.error(label, `JSON으로 읽을 수 없다: ${e.message}`);
    return null;
  }
}

function loadTraits() {
  const f = path.join(REPO, "scenarios", "character_traits.json");
  if (!fs.existsSync(f)) return null;
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  return new Set((j.traits || []).map(t => t.id));
}

let mapGeoCache;
function clientMapGeo() {
  if (mapGeoCache !== undefined) return mapGeoCache;
  mapGeoCache = null;
  const f = path.join(REPO, "client", "data", "maps.js");
  if (fs.existsSync(f)) {
    try {
      const ctx = { window: {} };
      vm.runInNewContext(fs.readFileSync(f, "utf8"), ctx);
      mapGeoCache = ctx.window.MAP_GEOJSON || null;
    } catch { mapGeoCache = null; }
  }
  return mapGeoCache;
}

function nameTokens(name) {
  return String(name).split(/[\s·,()（）\[\]「」"'/]+/).filter(Boolean);
}

function checkName(name, where, r) {
  if (!name) return;
  const full = String(name).trim().toLowerCase();
  if (CANON.has(full)) return r.error(where, `"${name}": 원작 인물·집단 이름과 똑같다. 새로 짓는다(GLOBAL_CAMPAIGN_RULES 1-1)`);
  for (const t of nameTokens(name)) {
    if (CANON.has(t.toLowerCase())) return r.error(where, `"${name}" 안의 "${t}": 원작 인물·집단 이름과 똑같다. 새로 짓는다`);
  }
}

function checkPortraits(node, where, r) {
  if (Array.isArray(node)) return node.forEach((v, i) => checkPortraits(v, `${where}[${i}]`, r));
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    const w = where ? `${where}.${k}` : k;
    if (k === "portraitUnitId" && BANNED_PORTRAITS.has(v)) r.error(w, `초상화 ${v}번: 쓰지 않는 번호다(원작 인물 초상화)`);
    else checkPortraits(v, w, r);
  }
}

function checkMember(m, where, r, traits) {
  if (!m || typeof m !== "object") return r.error(where, "인물 항목이 객체가 아니다");
  for (const k of ["id", "name"]) if (!m[k]) r.error(where, `${k}가 없다`);
  if (!Number.isInteger(m.portraitUnitId)) r.warn(where, "portraitUnitId가 없다(브리핑 초상화)");
  if (m.speechRegister !== undefined && !["formal", "informal"].includes(m.speechRegister)) r.error(where, `speechRegister "${m.speechRegister}": formal 또는 informal이어야 한다`);
  if (m.speechRegister === undefined) r.note("speechRegister", where);
  if (traits) for (const t of m.traits || []) if (!traits.has(t)) r.error(where, `traits "${t}": scenarios/character_traits.json에 없다`);
  checkName(m.name, `${where}.name`, r);
}

function checkStartLayout(sc, { r, facById, playable, nodes, nodeIds }) {
  const sl = sc.startLayout;
  if (!sl || typeof sl !== "object" || Array.isArray(sl)) return;
  const arriving = new Set((sc.historicalEvents || []).flatMap(ev => (ev.arrivals || []).map(a => a.factionId)));
  const ownCount = {};
  for (const n of nodes) if (n) ownCount[n.owner] = (ownCount[n.owner] || 0) + 1;
  const checkRules = (rules, where, playerFid) => {
    if (!rules || typeof rules !== "object") return;
    let fills = 0, minSum = 0;
    const held = new Map();
    for (const [fid, rule] of Object.entries(rules)) {
      const w = `${where}.${fid}`;
      if (!facById.has(fid)) { r.error(w, "factions에 없는 세력이다"); continue; }
      if (!rule || typeof rule !== "object") continue;
      if (rule.fill === true) fills++;
      const c = rule.count;
      if (c !== undefined) {
        if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isInteger) || c[0] < 0 || c[0] > c[1]) r.error(w, "count는 [최소, 최대] 정수 두 개다(0 ≤ 최소 ≤ 최대)");
        else {
          if (c[1] > nodes.length) r.error(w, `count 최대 ${c[1]}: 도시 수(${nodes.length})보다 많다`);
          if (fid === playerFid && c[0] < 1) r.error(w, "플레이어 세력은 count 최소가 1 이상이어야 한다");
          if (c[1] === 0 && !arriving.has(fid)) r.error(w, "count [0, 0]인 세력은 historicalEvents[].arrivals에 있어야 한다(아니면 끝까지 나오지 않는다)");
          minSum += c[0];
        }
      } else minSum += Math.max(0, (ownCount[fid] || 0) - 1);
      if (rule.requireTag !== undefined) {
        if (!STRATEGIC_TAGS.includes(rule.requireTag)) r.warn(w, `requireTag "${rule.requireTag}": ${STRATEGIC_TAGS.join(", ")} 중 하나가 아니다`);
        else if (!nodes.some(n => n && (n.strategicTags || []).includes(rule.requireTag))) r.error(w, `requireTag "${rule.requireTag}": 이 태그를 가진 도시가 없다`);
      }
      for (const id of Array.isArray(rule.mustHold) ? rule.mustHold : []) {
        if (!nodeIds.has(id)) r.error(w, `mustHold "${id}": nodes에 없다`);
        else if (held.has(id)) r.error(w, `mustHold "${id}": ${held.get(id)}도 꼭 가져야 한다고 되어 있다`);
        else held.set(id, fid);
      }
    }
    if (fills > 1) r.error(where, `fill: true인 세력이 ${fills}개다(한 판도에 하나)`);
    if (minSum > nodes.length) r.error(where, `세력별 최소 도시 수의 합(${minSum})이 도시 수(${nodes.length})보다 많다`);
  };
  checkRules(sl.factions, "startLayout.factions", null);
  for (const [race, o] of Object.entries(sl.byRace || {})) {
    if (!RACES.includes(race)) { r.error(`startLayout.byRace.${race}`, "Terran, Zerg, Protoss 중 하나여야 한다"); continue; }
    const pf = playable.find(f => f.race === race);
    if (!pf) r.warn(`startLayout.byRace.${race}`, "이 종족으로 고를 수 있는 세력이 없다");
    const merged = Object.assign({}, sl.factions || {}, (o && o.factions) || {});
    checkRules(merged, `startLayout.byRace.${race}.factions`, pf && pf.id);
  }
  if (sl.vary !== true) return;
  // 판도가 바뀌면 글이 특정 도시의 주인을 가정하면 안 된다
  for (const n of nodes) {
    if (!n) continue;
    for (const k of ["mission", "strength"]) if (typeof n[k] === "string" && OWNER_BOUND_LABEL.test(n[k])) r.warn(`nodes(${n.id}).${k}`, `"${n[k]}": 시작 판도가 바뀌면 맞지 않는 말이다(장소만 설명한다)`);
  }
  const names = nodes.filter(n => n && n.name && n.name.length >= 2).map(n => n.name);
  const walk = (v, p) => {
    if (typeof v === "string") { const hit = names.find(nm => v.includes(nm)); if (hit) r.warn(p, `도시 이름 "${hit}"이 들어 있다. 시작 판도가 바뀌어도 맞는 문장인지 확인한다`); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${p}.${k}`);
  };
  walk(sc.raceStorylines, "raceStorylines");
  for (const f of sc.factions || []) if (f && typeof f.status === "string") walk(f.status, `factions(${f.id}).status`);
}

// scenario.json의 "type"이 없거나 "war"이면 전쟁 시나리오다 (서버 TournamentRepository.TypeOf와 같다)
function isWarScenarioFile(file) {
  try {
    const t = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")).type;
    return typeof t !== "string" || !t.trim() || t.trim().toLowerCase() === "war";
  } catch { return true; }
}

function checkScenario(dir) {
  const r = makeReport();
  const id = path.basename(path.resolve(dir));
  const scFile = path.join(dir, "scenario.json");
  if (!fs.existsSync(scFile)) { r.error("scenario.json", "파일이 없다"); return r; }
  // 대회 타입(T170: starleague_2001)은 형식이 달라 이 검사의 대상이 아니다. 대회는 tests/unit/tournament-draft.test.cjs가 본다.
  if (!isWarScenarioFile(scFile)) { r.warn("type", "전쟁 시나리오가 아니어서 검사하지 않는다(docs/TOURNAMENT_SCENARIO.md)"); return r; }
  if (!fs.existsSync(path.join(dir, "SCENARIO.md"))) r.error("SCENARIO.md", "파일이 없다(세계관·서사 지침, AI에 전달된다)");
  const sc = readJson(scFile, r, "scenario.json");
  if (!sc) return r;
  const traits = loadTraits();

  // 서버 모델 형식
  checkType(sc, MODEL, "", r);

  // 메타 (SCENARIO_GUIDE ①)
  if (sc.id !== id) r.error("id", `"${sc.id}": 폴더 이름("${id}")과 다르다`);
  for (const k of ["name", "description"]) if (!sc[k]) r.error(k, "비어 있다");
  if (!["generative", "fixed"].includes(sc.kind)) r.error("kind", `"${sc.kind}": generative 또는 fixed여야 한다`);
  if (!["active", "draft", "in_development"].includes(sc.status)) r.error("status", `"${sc.status}": active, draft, in_development 중 하나여야 한다`);
  if (sc.order === undefined) r.warn("order", "없다. 목록 맨 뒤로 간다");
  const mco = sc.missionCountOptions;
  if (!Array.isArray(mco) || !mco.length) r.error("missionCountOptions", "비어 있다(⑩)");
  else for (const v of mco) if (!(Number.isInteger(v) && v > 0) && v !== "infinite") r.error("missionCountOptions", `값 ${JSON.stringify(v)}는 양의 정수나 "infinite"여야 한다`);
  const cal = sc.chronicleCalendar;
  if (!cal) r.error("chronicleCalendar", "없다. 없으면 다른 시나리오의 날짜가 나온다(①)");
  else if (!((cal.startDate && cal.stepDays) || (Number.isInteger(cal.startYear) && cal.yearStep))) r.error("chronicleCalendar", "{era,startDate,stepDays} 또는 {era,startYear,yearStep} 형식이어야 한다");
  const mb = sc.mapBackdrop;
  if (!mb || !mb.type || !mb.geoKey || !mb.bounds) r.error("mapBackdrop", "{ type, geoKey, bounds }가 있어야 한다(⑩)");
  if (!["video", "in_person"].includes(sc.briefingMedium)) r.error("briefingMedium", `"${sc.briefingMedium}": video 또는 in_person이어야 한다`);
  if (!sc.vocabulary) r.warn("vocabulary", "없다. 브리핑 대사가 세계관에 맞는 말을 고르기 어렵다(⑪)");

  // 세력 (②)
  const factions = Array.isArray(sc.factions) ? sc.factions : [];
  const facById = new Map();
  if (factions.length < 2) r.error("factions", "세력이 둘 이상이어야 한다");
  factions.forEach((f, i) => {
    const w = `factions[${i}]${f && f.id ? `(${f.id})` : ""}`;
    if (!f || !f.id) return r.error(w, "id가 없다");
    if (facById.has(f.id)) r.error(w, `id "${f.id}": 겹친다`);
    facById.set(f.id, f);
    if (!RACES.includes(f.race)) r.error(w, `race "${f.race}": Terran, Zerg, Protoss 중 하나여야 한다`);
    if (!/^#[0-9a-f]{6}$/i.test(f.color || "")) r.error(w, `color "${f.color}": #rrggbb여야 한다`);
    if (!f.name) r.error(w, "name이 없다");
    if (!f.leader) r.warn(w, "leader가 없다");
    if (!f.doctrine) r.warn(w, "doctrine이 없다(AI 성향·브리핑 어조)");
    checkName(f.name, `${w}.name`, r);
    checkName(f.leader, `${w}.leader`, r);
  });
  if (sc.playerFactionId && !facById.has(sc.playerFactionId)) r.error("playerFactionId", `"${sc.playerFactionId}": factions에 없다`);
  const anyPlayable = factions.some(f => f.playable);
  const playable = anyPlayable ? factions.filter(f => f.playable) : factions;
  if (!anyPlayable) {
    for (const race of RACES) {
      const n = factions.filter(f => f.race === race).length;
      if (n > 1) r.error("factions", `${race} 세력이 ${n}개인데 playable 표시가 없다. 종족마다 고를 수 있는 세력은 하나다`);
    }
  }
  const playableRaces = [...new Set(playable.map(f => f.race))];
  for (const f of playable) {
    const w = `factions(${f.id})`;
    const pc = f.playerCharacter;
    if (!pc && !f.eras) r.error(w, "playerCharacter가 없다(⑪, 플레이어가 되는 인물)");
    if (pc) {
      for (const k of ["name", "title"]) if (!pc[k]) r.error(`${w}.playerCharacter`, `${k}가 없다`);
      checkName(pc.name, `${w}.playerCharacter.name`, r);
      const nameParts = nameTokens(pc.name || "").filter(t => t.length > 1);
      for (const form of pc.addressForms || []) {
        if (nameParts.some(t => form.includes(t))) r.error(`${w}.playerCharacter.addressForms`, `"${form}"에 이름이 들어 있다. 플레이어는 정해진 직함으로만 부른다(T096)`);
      }
    }
    if (!f.fieldHero || !f.fieldHero.name || !f.fieldHero.title) r.error(w, "fieldHero { name, title }가 없다(미션에 데리고 가는 야전 영웅)");
    else checkName(f.fieldHero.name, `${w}.fieldHero.name`, r);
  }

  // 영어 이름 목록은 한국어 목록과 같은 길이 (T076)
  if (sc.continentsEn && (sc.continents || []).length !== sc.continentsEn.length) r.error("continentsEn", `continents(${(sc.continents || []).length})와 개수가 다르다`);
  for (const p of sc.sectorPlanets || []) if (p && p.continentsEn && (p.continents || []).length !== p.continentsEn.length) r.error(`sectorPlanets(${p.id}).continentsEn`, "continents와 개수가 다르다");

  // 목록 순서: 정식 → 시험판 → 개발 중 (①)
  if (Number.isInteger(sc.order)) {
    const parent = path.dirname(path.resolve(dir));
    for (const other of fs.readdirSync(parent)) {
      if (other === id) continue;
      const of = path.join(parent, other, "scenario.json");
      if (!fs.existsSync(of)) continue;
      let o; try { o = JSON.parse(fs.readFileSync(of, "utf8")); } catch { continue; }
      if (!Number.isInteger(o.order)) continue;
      if (o.order === sc.order) r.warn("order", `${other}와 같은 값(${sc.order})이다`);
      const a = STATUS_RANK[sc.status], b = STATUS_RANK[o.status];
      if (a !== undefined && b !== undefined && ((a < b && sc.order > o.order) || (a > b && sc.order < o.order))) r.warn("order", `${other}(${o.status}, ${o.order})와 순서가 정식 → 시험판 → 개발 중이 아니다. 뒤쪽 시나리오의 order도 함께 밀어야 할 수 있다`);
    }
  }

  // 이야기 (⑤)
  const rs = sc.raceStorylines || {};
  for (const race of playableRaces) {
    const s = rs[race];
    if (!s) { r.error("raceStorylines", `${race}가 없다`); continue; }
    for (const k of ["goalShort", "endingTitle", "endingDesc"]) if (!s[k]) r.error(`raceStorylines.${race}`, `${k}가 없다`);
    for (const k of ["missionDirective", "endingTitleEn", "endingDescEn"]) if (!s[k]) r.warn(`raceStorylines.${race}`, `${k}가 없다(${k === "missionDirective" ? "미션 AI 지시. 없으면 넘어간다" : "영어 화면의 엔딩 문구"})`);
  }
  for (const [race, s] of Object.entries(rs)) {
    if (s && /{faction}/.test(String(s.endingTitleEn || "") + String(s.endingDescEn || ""))) {
      const owner = playable.find(f => f.race === race);
      if (owner && !owner.nameEn) r.warn(`raceStorylines.${race}`, `영어 엔딩에 {faction}이 있는데 ${owner.id}에 nameEn이 없다. 영어 엔딩 문구가 빠진다`);
    }
  }
  for (const ev of sc.historicalEvents || []) for (const a of ev.arrivals || []) if (!facById.has(a.factionId)) r.error(`historicalEvents(${ev.id}).arrivals`, `"${a.factionId}": factions에 없다`);

  // 외교 (⑥)
  const pairs = new Set();
  for (const d of sc.diplomacyDefaults || []) {
    for (const k of ["factionA", "factionB"]) if (!facById.has(d[k])) r.error("diplomacyDefaults", `${k} "${d[k]}": factions에 없다`);
    if (!["Hostile", "Tense", "Neutral", "Friendly", "Allied"].includes(d.status)) r.warn("diplomacyDefaults", `status "${d.status}": 쓰지 않던 값이다(Hostile, Tense, Neutral, Friendly, Allied)`);
    pairs.add([d.factionA, d.factionB].sort().join("|"));
  }
  const ids = [...facById.keys()];
  let missingPairs = 0;
  for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) if (!pairs.has([ids[a], ids[b]].sort().join("|"))) missingPairs++;
  if (missingPairs) r.warn("diplomacyDefaults", `세력 쌍 ${missingPairs}개가 빠졌다(빠진 쌍은 서버 기본값)`);

  // 지도 (③)
  const nodes = Array.isArray(sc.nodes) ? sc.nodes : [];
  const nodeIds = new Set();
  if (!nodes.length) r.error("nodes", "도시가 없다");
  // 지역은 화면이 실제로 그리는 지도(client/data/maps.js의 MAP_GEOJSON[geoKey])로만 확인한다(T169).
  // 시나리오 폴더의 map.geojson은 서버도 화면도 읽지 않아 검사에 쓰지 않는다.
  let regionIds = null;
  const geoKey = mb && mb.geoKey;
  const clientGeo = clientMapGeo();
  if (!clientGeo) r.error("mapBackdrop.geoKey", "client/data/maps.js를 읽지 못했다(화면 지도)");
  else if (geoKey && !Array.isArray(clientGeo[geoKey])) r.error("mapBackdrop.geoKey", `"${geoKey}": client/data/maps.js에 없다. 화면이 지도를 그리지 못한다. 화면 지도를 먼저 만든다(scripts/vectorize-maps.ps1, tools/map_vectorizer/)`);
  else if (geoKey) regionIds = new Set(clientGeo[geoKey].map(f => f.id));
  nodes.forEach((n, i) => {
    const w = `nodes[${i}]${n && n.id ? `(${n.id})` : ""}`;
    if (!n || !n.id) return r.error(w, "id가 없다");
    if (nodeIds.has(n.id)) r.error(w, `id "${n.id}": 겹친다`);
    nodeIds.add(n.id);
    if (!facById.has(n.owner)) r.error(w, `owner "${n.owner}": factions에 없다`);
    if (!n.regionId) r.error(w, "regionId가 없다");
    else if (regionIds && regionIds.size && !regionIds.has(n.regionId)) r.error(w, `regionId "${n.regionId}": 화면 지도(maps.js의 ${geoKey})에 없다`);
    if (typeof n.lon !== "number" || typeof n.lat !== "number") r.error(w, "lon/lat 수가 없다");
    if (!n.name) r.error(w, "name이 없다");
    if (!TILESETS.includes(n.tileset)) r.error(w, `tileset "${n.tileset}": ${TILESETS.join(", ")} 중 하나여야 한다(미션 맵 고르기)`);
  });
  const adj = new Map([...nodeIds].map(x => [x, []]));
  (sc.routes || []).forEach((rt, i) => {
    if (!Array.isArray(rt) || rt.length !== 2) return r.error(`routes[${i}]`, "[도시 id, 도시 id] 두 개여야 한다");
    for (const x of rt) if (!nodeIds.has(x)) r.error(`routes[${i}]`, `"${x}": nodes에 없다`);
    if (adj.has(rt[0]) && adj.has(rt[1])) { adj.get(rt[0]).push(rt[1]); adj.get(rt[1]).push(rt[0]); }
  });
  if (nodeIds.size) {
    const seen = new Set([nodeIds.values().next().value]);
    const queue = [...seen];
    while (queue.length) for (const y of adj.get(queue.shift()) || []) if (!seen.has(y)) { seen.add(y); queue.push(y); }
    if (seen.size !== nodeIds.size) r.error("routes", `보급로로 이어지지 않은 도시가 있다: ${[...nodeIds].filter(x => !seen.has(x)).join(", ")}`);
  }
  for (const [region, owner] of Object.entries(sc.territoryMap || {})) {
    if (!facById.has(owner)) r.error(`territoryMap.${region}`, `"${owner}": factions에 없다`);
    if (regionIds && regionIds.size && !regionIds.has(region)) r.warn(`territoryMap.${region}`, "지도에 없는 지역이다");
  }
  for (const n of nodes) if (n && n.regionId && sc.territoryMap && !(n.regionId in sc.territoryMap)) r.warn(`nodes(${n.id})`, `regionId "${n.regionId}": territoryMap에 없다`);

  // 시작 판도 (③ "시작 판도", T133·T134)
  checkStartLayout(sc, { r, facById, playable, nodes, nodeIds });

  // 브리핑 인물 (⑪)
  const bc = sc.briefingCast;
  if (!bc) r.error("briefingCast", "없다(브리핑 회의 인물)");
  else {
    const adjs = bc.adjutants || {};
    for (const race of playableRaces) if (!adjs[race]) r.error("briefingCast.adjutants", `${race} 부관이 없다`);
    for (const [race, a] of Object.entries(adjs)) {
      const w = `briefingCast.adjutants.${race}`;
      checkMember(a, w, r, traits);
      if (a.factionId && !facById.has(a.factionId)) r.error(w, `factionId "${a.factionId}": factions에 없다`);
      else if (a.factionId && facById.get(a.factionId).race !== race) r.error(w, `factionId "${a.factionId}"의 종족이 ${race}가 아니다`);
      if (!["subordinate", "superior", "ai"].includes(a.relation)) r.warn(w, `relation "${a.relation}": subordinate, superior, ai 중 하나다(⑪)`);
      if (!a.playerAddress) r.error(w, "playerAddress(부관이 플레이어를 부르는 말)가 없다");
    }
    const fm = bc.factionMembers || {};
    for (const fid of ids) if (!fm[fid] || !fm[fid].length) r.error("briefingCast.factionMembers", `${fid}의 회의 인물이 없다`);
    for (const [fid, list] of Object.entries(fm)) {
      if (!facById.has(fid)) r.error("briefingCast.factionMembers", `"${fid}": factions에 없다`);
      const seen = new Set();
      (list || []).forEach((m, i) => {
        const w = `briefingCast.factionMembers.${fid}[${i}]`;
        checkMember(m, w, r, traits);
        if (m && m.id) { if (seen.has(m.id)) r.error(w, `id "${m.id}": 같은 세력 안에서 겹친다`); seen.add(m.id); }
      });
      if (list && list.length && !list.some(m => m && m.isLeader)) r.warn(`briefingCast.factionMembers.${fid}`, "isLeader: true인 인물이 없다");
    }
  }

  // 배신 세력 (⑫, MISSION_TYPES 5절)
  const tf = Array.isArray(sc.traitorFactions) ? sc.traitorFactions : [];
  const raceScenario = !anyPlayable;
  if (raceScenario && !tf.length) {
    if (sc.status === "in_development") r.warn("traitorFactions", "없다. 개발 중이라 넘어가지만 정식으로 내기 전에 종족마다 1~2개 둔다");
    else r.error("traitorFactions", "없다. 종족마다 1~2개 둔다(동족전, 후반 2진영)");
  }
  if (tf.length) for (const race of RACES) {
    const n = tf.filter(t => t.race === race).length;
    if (raceScenario && (n < 1 || n > 2)) r.error("traitorFactions", `${race} 배신 세력이 ${n}개다(1~2개)`);
  }
  const facColors = new Set(factions.map(f => String(f.color).toLowerCase()));
  tf.forEach((t, i) => {
    const w = `traitorFactions[${i}]${t && t.id ? `(${t.id})` : ""}`;
    if (!t || !t.id) return r.error(w, "id가 없다");
    if (facById.has(t.id) || nodeIds.has(t.id)) r.error(w, `id "${t.id}": 세력·도시 id와 겹친다`);
    if (tf.filter(x => x && x.id === t.id).length > 1) r.error(w, `id "${t.id}": 겹친다`);
    if (!RACES.includes(t.race)) r.error(w, `race "${t.race}": Terran, Zerg, Protoss 중 하나여야 한다`);
    if (!facById.has(t.splitFrom)) r.error(w, `splitFrom "${t.splitFrom}": factions에 없다`);
    else if (facById.get(t.splitFrom).race !== t.race) r.error(w, `splitFrom 세력의 종족이 ${t.race}가 아니다`);
    if (!["brainwashed", "cult", "rebel"].includes(t.kind)) r.error(w, `kind "${t.kind}": brainwashed, cult, rebel 중 하나여야 한다`);
    if (!["early", "mid", "late"].includes(t.earliestPhase)) r.error(w, `earliestPhase "${t.earliestPhase}": early, mid, late 중 하나여야 한다`);
    for (const k of ["name", "nameEn", "summary", "summaryEn", "motive"]) if (!t[k]) r.error(w, `${k}가 없다`);
    if (!/^#[0-9a-f]{6}$/i.test(t.color || "")) r.error(w, `color "${t.color}": #rrggbb여야 한다`);
    else if (facColors.has(t.color.toLowerCase())) r.warn(w, "color가 지도 세력의 색과 같다");
    for (const a of t.alliesWith || []) {
      if (!facById.has(a)) r.error(w, `alliesWith "${a}": factions에 없다`);
      else if (facById.get(a).race === t.race) r.error(w, `alliesWith "${a}": 같은 종족이다(2:1은 타 종족과 손잡는다)`);
    }
    if (!t.leader) r.error(w, "leader가 없다(브리핑 인물)");
    else checkMember(t.leader, `${w}.leader`, r, traits);
    checkName(t.name, `${w}.name`, r);
    checkName(t.nameEn, `${w}.nameEn`, r);
  });

  // 어디에나: 초상화, 금지 단어
  checkPortraits(sc, "", r);
  for (const [file, text] of [["scenario.json", fs.readFileSync(scFile, "utf8")], ["SCENARIO.md", fs.existsSync(path.join(dir, "SCENARIO.md")) ? fs.readFileSync(path.join(dir, "SCENARIO.md"), "utf8") : ""]]) {
    for (const word of BANNED_WORDS) if (text.includes(word)) r.error(file, `"${word}"라는 단어를 쓰지 않는다`);
  }

  // 대륙별 지도 (P013, 있으면)
  const contDir = path.join(dir, "continents");
  if (fs.existsSync(contDir)) {
    for (const f of fs.readdirSync(contDir).filter(x => x.endsWith(".json"))) {
      const c = readJson(path.join(contDir, f), r, `continents/${f}`);
      if (!c) continue;
      checkType(c, { index: "i", planetId: "s", planetName: "s", continentName: "s", nodes: MODEL.nodes, routes: MODEL.routes, territoryMap: MODEL.territoryMap }, `continents/${f}`, r);
      for (const n of c.nodes || []) if (n && !facById.has(n.owner)) r.error(`continents/${f}`, `도시 ${n.id}의 owner "${n.owner}": factions에 없다`);
    }
  }

  // 저장소 안의 시나리오면: 화면용 파일이 최신인가 (T088)
  const inRepo = path.resolve(dir, "..") === path.join(REPO, "scenarios");
  const builder = path.join(REPO, "scripts", "build-client-scenarios.cjs");
  if (inRepo && fs.existsSync(builder)) {
    try {
      const { build } = require(builder);
      const out = path.join(REPO, "client", "data", "scenarios.js");
      const cur = fs.existsSync(out) ? fs.readFileSync(out, "utf8").replace(/\r\n/g, "\n") : "";
      if (cur !== build()) r.error("client/data/scenarios.js", "scenario.json과 다르다. node scripts/build-client-scenarios.cjs 를 실행한다");
    } catch (e) {
      r.warn("client/data/scenarios.js", `확인하지 못했다: ${e.message}`);
    }
  }
  const missingReg = r.notes.speechRegister || [];
  if (missingReg.length) r.warn("speechRegister", `인물 ${missingReg.length}명에게 말투(formal/informal)가 없다: ${missingReg.slice(0, 3).join(", ")}${missingReg.length > 3 ? " 등" : ""}`);
  return r;
}

function main() {
  const args = process.argv.slice(2);
  let dirs;
  if (args.includes("--all")) {
    const root = path.join(REPO, "scenarios");
    dirs = fs.readdirSync(root).map(d => path.join(root, d)).filter(d => fs.existsSync(path.join(d, "scenario.json")) && isWarScenarioFile(path.join(d, "scenario.json")));
  } else dirs = args.filter(a => !a.startsWith("--"));
  if (!dirs.length) {
    process.stderr.write("쓰는 법: node check-scenario.cjs <시나리오 폴더> [...] | --all\n");
    process.exit(2);
  }
  let errors = 0;
  for (const dir of dirs) {
    const name = path.basename(path.resolve(dir));
    if (!fs.existsSync(dir)) { process.stdout.write(`[${name}] 오류: 폴더가 없다\n`); errors++; continue; }
    const r = checkScenario(dir);
    const e = r.lines.filter(x => x.level === "오류").length;
    const w = r.lines.length - e;
    errors += e;
    for (const x of r.lines) process.stdout.write(`[${name}] ${x.level}: ${x.where ? x.where + " — " : ""}${x.msg}\n`);
    process.stdout.write(`[${name}] ${e ? "실패" : "통과"} (오류 ${e}, 경고 ${w})\n`);
  }
  process.exit(errors ? 1 : 0);
}

if (require.main === module) main();
module.exports = { checkScenario, isWarScenarioFile, CANON_NAMES };
