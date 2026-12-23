// Mission preview for a city: Korean particles, the Three Kingdoms year, historical battle matching,
// buildNodeMissionPreview, mission type and diplomacy labels.
// Part of the client split from app.js (T066); all page scripts share one global scope.

// --- KOREAN PARTICLE (조사) HELPER & THREE KINGDOMS YEAR / HISTORICAL MATCHER ---
function koJosa(word, pair) {
  const w = String(word || "").trim();
  let lastHangul = -1;
  for (let i = w.length - 1; i >= 0; i--) {
    const code = w.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      lastHangul = code;
      break;
    }
  }
  const jong = lastHangul >= 0 ? (lastHangul - 0xac00) % 28 : 0;
  const hasBatchim = jong !== 0;
  if (pair === "이/가") return w + (hasBatchim ? "이" : "가");
  if (pair === "을/를") return w + (hasBatchim ? "을" : "를");
  if (pair === "은/는") return w + (hasBatchim ? "은" : "는");
  if (pair === "과/와") return w + (hasBatchim ? "과" : "와");
  if (pair === "으로/로") return w + (hasBatchim && jong !== 8 ? "으로" : "로");
  return w;
}

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickBySeed(seed, list) {
  if (!list || !list.length) return "";
  return list[seed % list.length];
}

// The historical year of the next mission, for a scenario that keeps one (campaignYears, T080): the year
// runs through anchors [progress, year] over the campaign; an endless campaign steps infiniteStep years
// per win and starts over every infiniteCycle wins. Other scenarios have no year (null).
function getScenarioCampaignYear(sc) {
  const cy = sc && sc.campaignYears;
  const anchors = cy && Array.isArray(cy.anchors) ? cy.anchors : [];
  if (!anchors.length) return null;
  const cfg = getScenarioCfg(sc);
  const done = cfg.completed || 0;
  if (cfg.limit === "infinite") {
    return anchors[0][1] + (done % (cy.infiniteCycle || 1)) * (cy.infiniteStep || 0);
  }
  const limit = Math.max(1, Number(cfg.limit) || 10);
  const p = Math.min(1, done / limit);
  for (let i = 0; i < anchors.length - 1; i++) {
    const [p0, y0] = anchors[i];
    const [p1, y1] = anchors[i + 1];
    if (p <= p1) {
      const ratio = p1 > p0 ? (p - p0) / (p1 - p0) : 0;
      return Math.round(y0 + (y1 - y0) * ratio);
    }
  }
  return anchors[anchors.length - 1][1];
}

// Fills a preview text from the scenario data (T080): {name} is the value, {name:을/를} the value with
// the Korean particle that fits it.
function fillPreviewText(text, vars) {
  return String(text || "").replace(/\{(\w+)(?::([^}]+))?\}/g, (m, k, pair) => {
    const v = vars[k] == null ? "" : String(vars[k]);
    return pair ? koJosa(v, pair) : v;
  });
}

// The first rule in a storyline list whose conditions hold (T080): ownerRace, factionAlive (holds a
// node), progress [from, to), linkedOrEvenSeed (the node has a route, or the seed is even).
function pickStorylineRule(rules, ctx) {
  return (Array.isArray(rules) ? rules : []).find(r => {
    if (!r) return false;
    if (r.ownerRace && r.ownerRace !== ctx.ownerRace) return false;
    if (r.factionAlive && !ctx.allNodes.some(n => n.owner === r.factionAlive)) return false;
    if (Array.isArray(r.progress) && !(ctx.progress >= r.progress[0] && ctx.progress < r.progress[1])) return false;
    if (r.linkedOrEvenSeed && !(ctx.seed % 2 === 0 || ctx.linked)) return false;
    return true;
  }) || null;
}

function getTerrainTacticalFlavor(node) {
  const lore = `${node.brief || ""} ${node.mission || ""} ${node.tileset || ""}`;
  if (/장강|수군|해안|항만|삼각주|환초|만|무역항|수로|해상|섬|도하/.test(lore)) {
    return {
      feature: "수륙 연결로와 도하 지점",
      approach: "수상·측면 보급선을 차단하고 교두보를 조기에 확보하는 강습 작전",
      terrainNoun: "강안·해상 요충"
    };
  }
  if (/산악|협곡|능선|고원|고지|절벽|관문|성채|요새|삼협|잔도/.test(lore)) {
    return {
      feature: "험준한 고지대와 좁은 관문 협곡",
      approach: "고지 화력 거점을 먼저 제압해 방어선을 무력화하는 돌파 공성전",
      terrainNoun: "천험 관문 지대"
    };
  }
  if (/궤도|우주|통신|첨탑|수도|행정|사령부/.test(lore)) {
    return {
      feature: "핵심 지휘·통신 시설과 방어 포대",
      approach: "지휘 중추와 보급 항만을 정밀 타격해 적의 작전 능력을 마비시키는 공세",
      terrainNoun: "전략 지휘 중추"
    };
  }
  if (/화산|분화구|광맥|채굴|미네랄|베스핀|광산|철광/.test(lore)) {
    return {
      feature: "풍부한 자원 광맥과 채취 설비",
      approach: "적의 자원 채취 기지를 먼저 끊어 장기전 병력 생산을 차단하는 압박전",
      terrainNoun: "핵심 자원 지대"
    };
  }
  if (/정글|밀림|늪지|습지|포자|수림/.test(lore)) {
    return {
      feature: "시야가 좁은 밀림과 우회로",
      approach: "매복 위험을 정찰로 걷어내며 측면 기동으로 적 진영을 분단하는 전술전",
      terrainNoun: "밀림·습지 격전지"
    };
  }
  return {
    feature: "사통팔달 평야와 보급 도로망",
    approach: "주력 기동 부대로 외곽 방어선을 흔든 뒤 중심 거점을 밀어붙이는 정면 공세",
    terrainNoun: "평야 교통 요충"
  };
}

function matchHistoricalBattle(sc, node, year, playerFacId) {
  if (!sc || !Array.isArray(sc.historicalBattles) || !year || !node) return null;
  const ownerId = node.owner;
  let best = null;
  let bestScore = -1;

  for (const ev of sc.historicalBattles) {
    const nodeMatch = Array.isArray(ev.nodeIds) && ev.nodeIds.includes(node.id);
    if (!nodeMatch) continue;
    const [minY, maxY] = ev.yearRange || [ev.year - 4, ev.year + 4];
    const inWindow = year >= (minY - 3) && year <= (maxY + 4);
    if (!inWindow) continue;

    const facMatchOwner = Array.isArray(ev.factions) && ev.factions.includes(ownerId);
    const facMatchPlayer = Array.isArray(ev.factions) && ev.factions.includes(playerFacId);
    if (!facMatchOwner && !facMatchPlayer) continue;

    let score = 10 - Math.abs(year - ev.year);
    if (ev.nodeIds[0] === node.id) score += 6;
    if (facMatchOwner) score += 5;
    if (facMatchPlayer) score += 3;
    if (ev.allianceMode) score += 4;
    if (score > bestScore) {
      bestScore = score;
      best = ev;
    }
  }
  if (!best) return null;

  // Resolve alliance setup if the matched historical event specifies a coalition (e.g. 적벽대전: 위 vs 촉+오)
  let allianceInfo = null;
  if (best.allianceMode) {
    const sideA = best.allianceMode.sideA || [];
    const sideB = best.allianceMode.sideB || [];
    const inA = sideA.includes(playerFacId);
    const inB = sideB.includes(playerFacId);
    const facToRace = fid => {
      const f = getFaction(sc, fid);
      return f ? f.race : "";
    };
    if (inA && sideB.length >= 2) {
      allianceInfo = {
        label: best.allianceMode.label || "연합군 대결전",
        enemyAlliedCoalition: true,
        alliedCpuRace: "",
        enemyRace1: facToRace(sideB[0]),
        enemyRace2: facToRace(sideB[1])
      };
    } else if (inB && sideA.length >= 1) {
      const partnerId = sideB.find(id => id !== playerFacId);
      const partnerFac = partnerId ? getFaction(sc, partnerId) : null;
      const enemyFac = getFaction(sc, sideA[0]);
      allianceInfo = {
        label: best.allianceMode.label || "연합군 대결전",
        enemyAlliedCoalition: false,
        alliedCpuRace: partnerFac ? partnerFac.race : "",
        alliedPartnerName: partnerFac ? partnerFac.name : "",
        enemyRace1: enemyFac ? enemyFac.race : "",
        enemyRace2: ""
      };
    }
  }

  return { event: best, allianceInfo };
}

const aiPreviewCache = new Map();
let aiPreviewReqSeq = 0;

function getAiPreviewCacheKey(sc, node, preview) {
  const cfg = getScenarioCfg(sc);
  return [
    sc.id,
    node.id,
    node.owner,
    getPlayerFactionId(sc),
    cfg.completed || 0,
    preview.archetypeId,
    preview.historicalEvent ? preview.historicalEvent.id : "",
    preview.historicalYear || ""
  ].join("|");
}

function buildNodeMissionPreview(sc, node) {
  const ownerFac = getFaction(sc, node.owner);
  const playerFacId = getPlayerFactionId(sc);
  const playerFac = getFaction(sc, playerFacId);
  const allNodes = sc.nodes || [];
  const totalNodes = Math.max(1, allNodes.length);
  const playerCount = allNodes.filter(n => n.owner === playerFacId).length;
  const playerShare = playerCount / totalNodes;
  const ownerCount = allNodes.filter(n => n.owner === node.owner).length;
  const isOwnedByPlayer = node.owner === playerFacId;

  const cfg = getScenarioCfg(sc);
  const isInf = cfg.limit === "infinite";
  const nextNum = isInf ? ((cfg.completed || 0) % INFINITE_SECTOR_SIZE) + 1 : (cfg.completed || 0) + 1;
  const lim = isInf ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10);
  const mRole = getGraph(sc).classifyMissionRole(node, playerFacId, nextNum, lim);
  const bCtx = getNodeBattleContext(sc, node);
  const terrain = getTerrainTacticalFlavor(node);
  const historicalYear = getScenarioCampaignYear(sc);
  const yearTag = historicalYear ? `서기 ${historicalYear}년, ` : "";
  const histMatch = !isOwnedByPlayer ? matchHistoricalBattle(sc, node, historicalYear, playerFacId) : null;

  // Paragraph 1 (ALWAYS FIXED): Regional lore / geography / strategic character of this city
  const regionLore = node.brief
    ? node.brief
    : `${koJosa(node.name, "은/는")} ${node.tileset || "전략"} 지형에 자리한 주요 전략 거점입니다.`;

  // Neighboring enemy factions for context
  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === node.id) adjIds.add(b);
    else if (b === node.id) adjIds.add(a);
  });
  const adjEnemyFacNames = Array.from(new Set(
    Array.from(adjIds)
      .map(id => allNodes.find(x => x.id === id))
      .filter(an => an && an.owner && an.owner !== playerFacId)
      .map(an => getFaction(sc, an.owner)?.name)
      .filter(Boolean)
  ));

  const e1Fac = bCtx.enemyRace1 ? getScenarioFactionForRace(sc, bCtx.enemyRace1) : ownerFac;
  const e2Fac = bCtx.enemyRace2 ? getScenarioFactionForRace(sc, bCtx.enemyRace2) : null;
  const seed = hashSeed(`${sc.id}|${node.id}|${node.owner}|${playerFacId}|${cfg.completed || 0}`);

  const pRace = getScenarioRace(sc);
  const completedCnt = cfg.completed || 0;
  const campProg = cfg.limit === "infinite"
    ? ((completedCnt % INFINITE_SECTOR_SIZE) / INFINITE_SECTOR_SIZE)
    : (completedCnt / Math.max(1, Number(cfg.limit || 10)));
  // The player's storyline can add rules for this scenario (T080, raceStorylines[race]): an early-foothold
  // mission, a motive line or alliance by the city owner's race, a casus belli to pick from.
  const sl = (sc.raceStorylines && sc.raceStorylines[pRace]) || null;
  const foothold = sl && sl.earlyFoothold;
  const isEarlyFoothold = !!foothold
    && completedCnt < Number(foothold.beforeWins || 0)
    && playerCount <= Number(foothold.maxNodes || 0);
  const storyVars = {};
  for (const [k, v] of Object.entries(sl || {})) if (typeof v === "string") storyVars[k] = v;
  Object.assign(storyVars, { node: node.name, owner: ownerFac?.name, player: playerFac?.name, feature: terrain.feature });

  let storyAllianceInfo = null;
  let storyMotiveSuffix = "";
  let storyCasus = null;
  if (!isOwnedByPlayer && sl) {
    const rule = pickStorylineRule(sl.previewMotives, {
      ownerRace: String(ownerFac?.race || ""), allNodes, progress: campProg, seed, linked: adjIds.size > 0
    });
    if (rule) {
      if (rule.alliance) storyAllianceInfo = { ...rule.alliance };
      if (rule.motive) storyMotiveSuffix = ` ${fillPreviewText(rule.motive, storyVars)}`;
      if (Array.isArray(rule.casus) && rule.casus.length) {
        const c = pickBySeed(seed, rule.casus);
        storyCasus = { id: c.id, label: c.label, overview: fillPreviewText(c.overview, storyVars) };
      }
    }
  }

  // Paragraph 2 (DYNAMIC): Live situation-aware mission archetype & region-specific tactical overview
  let archetypeId = "frontline_assault";
  let archetypeLabel = "전선 돌파 공세";
  let tone = "emerald";
  let missionOverview = "";

  if (isOwnedByPlayer) {
    if (adjEnemyFacNames.length > 0) {
      archetypeId = "allied_frontline";
      archetypeLabel = "아군 최전선 거점";
      tone = "info";
      missionOverview = pickBySeed(seed, [
        `${yearTag}${koJosa(playerFac.name, "이/가")} ${node.name}의 ${koJosa(terrain.feature, "을/를")} 지키며 인접한 ${adjEnemyFacNames.join("·")} 세력과 대치하고 있습니다. 이곳을 발판 삼아 인접 적 거점으로 진격 작전을 개시할 수 있습니다.`,
        `${yearTag}${koJosa(node.name, "은/는")} ${adjEnemyFacNames.join("·")} 전선과 맞닿은 ${playerFac.name}의 최전방 방패입니다. 인근 적 거점을 선택해 다음 출정 목표를 지정하십시오.`
      ]);
    } else {
      archetypeId = "allied_rear";
      archetypeLabel = "아군 후방 보급 거점";
      tone = "muted";
      missionOverview = pickBySeed(seed, [
        `${yearTag}${koJosa(playerFac.name, "이/가")} 안정적으로 통제하는 후방 거점으로, 최전선 부대의 군수 보급과 병력 충원을 뒷받침하고 있습니다.`,
        `${yearTag}${node.name} 일대는 적의 직접 위협에서 벗어난 안전 지대입니다. 이곳의 자원과 보급망이 전선 공세의 원동력이 되고 있습니다.`
      ]);
    }
  } else if (histMatch) {
    const ev = histMatch.event;
    archetypeId = ev.id;
    archetypeLabel = histMatch.allianceInfo ? histMatch.allianceInfo.label : "역사적 대전";
    tone = histMatch.allianceInfo ? "warn" : "danger";
    let coalitionLine = "";
    if (histMatch.allianceInfo) {
      if (histMatch.allianceInfo.enemyAlliedCoalition) {
        coalitionLine = ` ${koJosa(e1Fac.name, "과/와")} ${koJosa(e2Fac ? e2Fac.name : "동맹군", "이/가")} 연합 전선을 구축하고 있어 정면 돌파와 각개격파가 관건입니다.`;
      } else if (histMatch.allianceInfo.alliedPartnerName) {
        coalitionLine = ` 이번 전투에서는 ${koJosa(histMatch.allianceInfo.alliedPartnerName, "이/가")} 동맹군으로 합류해 ${koJosa(ownerFac.name, "을/를")} 상대로 합동 공세를 펼칩니다.`;
      }
    }
    missionOverview = `서기 ${historicalYear}년, ${ev.summary}${coalitionLine}`;
  } else if (mRole.role === "final_cleanup") {
    archetypeId = "final_cleanup";
    archetypeLabel = "최종 통일전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}전 구역에 마지막으로 남은 적의 저항 거점입니다. ${ownerFac.name}의 최후 방어선인 ${koJosa(node.name, "을/를")} 무너뜨리면 모든 전쟁이 종식되고 ${playerFac.name}의 완전한 통일이 확정됩니다.`,
      `${yearTag}길었던 전쟁의 마침표를 찍을 최종 결전입니다. ${koJosa(ownerFac.name, "이/가")} ${node.name}에 결집시킨 잔여 전력을 소탕해 대승을 완성하십시오.`
    ]);
  } else if (mRole.role === "faction_elimination") {
    archetypeId = "faction_elimination";
    archetypeLabel = "세력 종말전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}${ownerFac.name}의 마지막 남은 보루입니다. ${koJosa(terrain.approach, "으로/로")} ${koJosa(node.name, "을/를")} 함락시키면 ${koJosa(ownerFac.name, "은/는")} 전장에서 완전히 퇴장합니다.`,
      `${yearTag}궁지에 몰린 ${koJosa(ownerFac.name, "이/가")} ${node.name}에 모든 잔여 병력을 집중했습니다. 이곳을 꺾어 적 세력의 숨통을 완전히 끊고 전선의 주도권을 굳혀야 합니다.`
    ]);
  } else if (node.lossReason) {
    archetypeId = "recapture";
    archetypeLabel = "거점 탈환전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}최근 교전으로 상실한 요충지입니다(${node.lossReason}). ${koJosa(ownerFac.name, "이/가")} ${terrain.feature}에 방어망을 굳히기 전, 신속한 역습으로 ${koJosa(node.name, "을/를")} 되찾아야 합니다.`,
      `${yearTag}방금 전 적에게 내어준 ${node.name} 탈환 작전입니다(${node.lossReason}). 적의 점령군이 전열을 정비하기 전에 기습 돌파해 빼앗긴 거점을 수복하십시오.`
    ]);
  } else if (storyCasus) {
    archetypeId = storyCasus.id;
    archetypeLabel = storyCasus.label;
    tone = "warn";
    missionOverview = storyCasus.overview;
  } else if (isEarlyFoothold) {
    archetypeId = foothold.archetypeId;
    archetypeLabel = foothold.archetypeLabel;
    tone = foothold.tone;
    const ownerRaceNow = String(ownerFac?.race || "");
    const pick = (foothold.overviews || []).find(o => o && (!o.ownerRace || o.ownerRace === ownerRaceNow));
    const texts = (pick && Array.isArray(pick.texts)) ? pick.texts : [];
    if (texts.length) missionOverview = fillPreviewText(pickBySeed(seed, texts), storyVars);
  } else if (playerShare <= 0.25 || playerCount <= 3) {
    archetypeId = "desperate_counter";
    archetypeLabel = "배수진 반격전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}${playerFac.name}의 세력이 크게 위축된 위기 국면입니다(보유 거점 ${playerCount}/${totalNodes}). ${koJosa(ownerFac.name, "이/가")} 장악한 ${node.name}에 주력을 쏟아부어 전세를 뒤집는 반격의 실마리를 열어야 합니다.`,
      `${yearTag}물러설 곳이 없는 배수진 상황입니다(보유 거점 ${playerCount}/${totalNodes}). ${node.name}의 ${koJosa(terrain.feature, "을/를")} 노린 과감한 반격으로 적의 포위 압박을 끊어내야 합니다.`
    ]);
  } else if (mRole.role === "climax") {
    archetypeId = "climax_siege";
    archetypeLabel = "대규모 총력 결전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}캠페인의 대세를 결정짓는 최고 난이도의 총력전입니다. ${ownerFac.name}의 정예 방어선이 집결한 ${koJosa(node.name, "을/를")} 정면으로 꺾으면 주변 광역 전선까지 단숨에 무너뜨릴 수 있습니다.`,
      `${yearTag}양 세력의 명운이 ${node.name}에 걸렸습니다. ${koJosa(terrain.approach, "으로/로")} ${ownerFac.name}의 주력을 격파해 승기를 결정지으십시오.`
    ]);
  } else if (node.isDeepStrike || mRole.role === "deep_strike") {
    archetypeId = "deep_strike";
    archetypeLabel = "적진 침투 특수작전";
    tone = "info";
    missionOverview = pickBySeed(seed, [
      `${yearTag}전선 너머 ${ownerFac.name}의 배후 깊숙이 투입되는 고위험 특수작전입니다. ${node.name}의 병참·생산 기반을 기습 타격해 적 전선 전체의 균형을 흔들어야 합니다.`,
      `${yearTag}적 세력권 한복판 ${koJosa(node.name, "으로/로")} 강행 침투하는 교란 작전입니다. 정면 소모전을 피하고 핵심 목표를 신속히 타격해 적 지휘부를 혼란에 빠뜨리십시오.`
    ]);
  } else if (bCtx.battleType === "three_way_junction" && e2Fac) {
    archetypeId = "three_way_junction";
    archetypeLabel = "3세력 혼전 쟁탈전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}세 세력의 전선이 ${node.name}에서 정면 충돌합니다. ${koJosa(e1Fac.name, "과/와")} ${koJosa(e2Fac.name, "이/가")} 동시에 개입하는 삼파전 속에서 ${koJosa(terrain.feature, "을/를")} 먼저 장악해야 합니다.`,
      `${yearTag}${koJosa(e1Fac.name, "과/와")} ${e2Fac.name} 모두 호시탐탐 노리는 삼자 교차 격전지입니다. 양측의 공세를 역이용하며 ${koJosa(node.name, "을/를")} 손에 넣는 기민한 전술이 요구됩니다.`
    ]);
  } else if (bCtx.battleType === "interior_cleanup") {
    archetypeId = "interior_cleanup";
    archetypeLabel = "고립 거점 포위 소탕전";
    tone = "info";
    missionOverview = pickBySeed(seed, [
      `${yearTag}아군 영토 한복판에 고립된 ${ownerFac.name}의 잔존 거점입니다. 후방 보급로 교란을 원천 차단하기 위해 ${koJosa(node.name, "을/를")} 포위 압박해 신속히 정리해야 합니다.`,
      `${yearTag}증원선이 끊긴 ${ownerFac.name} 수비대가 ${node.name}에서 버티고 있습니다. 아군 후방을 안정시키기 위한 단기 포위 소탕 작전으로 전개됩니다.`
    ]);
  } else {
    archetypeId = "frontline_assault";
    archetypeLabel = pickBySeed(seed, ["전선 돌파 공세", "요충지 강습전", "보급로 차단 작전", "교두보 확보전"]);
    tone = "emerald";
    const ownerPressure = ownerCount >= Math.ceil(totalNodes * 0.45)
      ? `세력을 크게 불린 ${ownerFac.name}의 공세를 꺾기 위한 핵심 공략지입니다.`
      : `${koJosa(ownerFac.name, "이/가")} ${terrain.terrainNoun}의 이점을 살려 수비 중인 접경 거점입니다.`;
    missionOverview = pickBySeed(seed, [
      `${yearTag}${ownerPressure} ${koJosa(terrain.approach, "으로/로")} ${koJosa(node.name, "을/를")} 확보하면 인접 전선으로 진격로를 크게 열 수 있습니다.`,
      `${yearTag}${koJosa(ownerFac.name, "이/가")} ${node.name}의 ${terrain.feature}에 전진 방어선을 세웠습니다. 적 외곽 보급선을 끊고 주력 거점을 돌파해 다음 공세의 발판을 마련해야 합니다.`,
      `${yearTag}${node.name} 방면에서 ${koJosa(ownerFac.name, "과/와")} 국지전이 격화되고 있습니다. ${koJosa(terrain.approach, "을/를")} 통해 적 수비대를 밀어내고 전선 주도권을 가져오는 작전입니다.`,
      `${yearTag}${ownerFac.name}의 전선 허리를 잇는 ${koJosa(node.name, "을/를")} 노리는 진격 작전입니다. ${koJosa(terrain.feature, "을/를")} 선점해 적의 증원 기동을 차단하며 거점을 함락하십시오.`
    ]);
  }

  // Track eliminated vs remaining rival factions, unless the scenario turns this off (eliminationSummary:
  // false, as Three Kingdoms does). A faction still waiting for its arrival event is not "eliminated" (T079).
  let eliminatedFactionsSummary = "";
  let remainingEnemiesSummary = "";
  let eliminatedLeadSentence = "";
  if (sc.eliminationSummary !== false) {
    const rivalFacs = (sc.factions || []).filter(f => !f.minor && f.id !== playerFacId);
    const eliminatedFacs = rivalFacs.filter(f => !allNodes.some(n => n.owner === f.id) && !isFactionAwaitingArrival(sc, f.id));
    const aliveFacs = rivalFacs.filter(f => allNodes.some(n => n.owner === f.id));
    if (eliminatedFacs.length > 0 && aliveFacs.length > 0) {
      eliminatedFactionsSummary = eliminatedFacs.map(f => f.name).join("·");
      remainingEnemiesSummary = aliveFacs.map(f => f.name).join("·");
      const lastTargetName = remainingEnemiesSummary;
      // The player's storyline may word it for a particular faction gone (eliminationLines, T080).
      const line = ((sl && sl.eliminationLines) || []).find(l => l && eliminatedFacs.some(f => f.id === l.factionId));
      eliminatedLeadSentence = line
        ? `${fillPreviewText(line.text, { ...storyVars, gone: eliminatedFactionsSummary, left: lastTargetName })} `
        : `${koJosa(eliminatedFactionsSummary, "은/는")} 전장에서 완전히 정리되었고, 이제 ${lastTargetName}만 남았습니다. `;
    }
  }

  if (storyMotiveSuffix && !isOwnedByPlayer && !histMatch) {
    missionOverview = `${missionOverview}${storyMotiveSuffix}`;
  }
  if (eliminatedLeadSentence && !isOwnedByPlayer) {
    missionOverview = `${eliminatedLeadSentence}${missionOverview}`;
  }

  return {
    archetypeId,
    archetypeLabel,
    tone,
    regionLore,
    missionOverview,
    historicalYear,
    historicalEvent: histMatch ? histMatch.event : null,
    allianceInfo: (histMatch && histMatch.allianceInfo) || storyAllianceInfo || null,
    eliminatedFactionsSummary,
    remainingEnemiesSummary,
    enemy1Name: e1Fac ? e1Fac.name : ownerFac.name,
    enemy2Name: e2Fac ? e2Fac.name : "",
    playerNodeCount: playerCount,
    totalNodeCount: totalNodes,
    isOwnedByPlayer
  };
}

function getMissionTypeDisplay(missionType) {
  const m = String(missionType || "annihilation").toLowerCase();
  switch (m) {
    case "ally_rescue_defense": return { icon: "🛡️", label: "동맹 구원전" };
    case "timed_raid": return { icon: "⏱️", label: "제한 시간 기습" };
    case "survival": return { icon: "🏰", label: "거점 사수전" };
    case "resource_quota": return { icon: "💎", label: "자원 확보전" };
    case "assassination": return { icon: "🎯", label: "지휘관 암살" };
    case "three_way_choice": return { icon: "⚔️", label: "3파전 선택전" };
    case "commando": return { icon: "🕵️", label: "특수 침투전" };
    default: return { icon: "🔥", label: "전면 섬멸전" };
  }
}
