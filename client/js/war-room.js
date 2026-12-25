// War room panels: the situation banner, chronicle and diplomacy, conquest complete, the city
// inspector and AI preview, heroes, action buttons, renderWarRoom.
// Part of the client split from app.js (T066); all page scripts share one global scope.

// The server shortens a long event title to a fixed length (T053: TurnDirector cuts the major-event
// line at 34 characters), which can stop inside "[...]", e.g. "… 다음 원정지 [". When the summary starts
// with the same line, the whole sentence is shown from it; otherwise the title ends before the open
// bracket with "…". Titles without an open bracket are shown as they are.
function tidyWorldSituationTitle(title, summary) {
  const text = String(title || "").trim();
  const opens = s => (s.split("[").length - s.split("]").length) + (s.split("(").length - s.split(")").length);
  if (!text || opens(text) <= 0) return text;
  const sum = String(summary || "").trim();
  if (sum.startsWith(text)) {
    const rest = /^[^!?。\n]*[!?。]?/.exec(sum.slice(text.length));
    const full = (text + (rest ? rest[0] : "")).trim();
    if (opens(full) === 0 && full.length <= 90) return full;
  }
  const cut = Math.max(text.lastIndexOf("["), text.lastIndexOf("("));
  return text.slice(0, cut).replace(/[\s—–\-·:,]+$/u, "") + "…";
}

function renderTurnSituationBanner(sc) {
  const banner = document.getElementById("turnSituationBanner");
  if (!banner) return;
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const ws = bundle?.worldState;

  if (!plan || !plan.worldSituationSummary) {
    banner.hidden = true;
    return;
  }

  // The banner slides in with the other war room panels (mech-from-top). When it only appears after
  // the panels have docked (the turn plan arrives late), it drops in on its own (T097).
  const appearsLate = banner.hidden && !!banner.closest(".mech-screen.mech-in");
  banner.hidden = false;
  banner.classList.remove("tsb-drop-in");
  if (appearsLate) {
    void banner.offsetWidth;
    banner.classList.add("tsb-drop-in");
  }
  banner.classList.remove("theme-zerg", "theme-terran", "theme-protoss", "theme-neutral");
  banner.classList.add(`theme-${plan.worldSituationTheme || "neutral"}`);

  const kickerEl = document.getElementById("tsbKicker");
  const yrStr = plan.historicalYear ? ` · 서기 ${plan.historicalYear}년` : "";
  if (kickerEl) kickerEl.textContent = `TURN ${plan.turnNumber || ws?.turnNumber || 1}${yrStr} · 세계 정세`;

  const titleEl = document.getElementById("tsbTitle");
  if (titleEl) titleEl.textContent = tidyWorldSituationTitle(plan.worldSituationTitle, plan.worldSituationSummary);

  const aiPill = document.getElementById("tsbAiPill");
  if (aiPill) aiPill.hidden = true;

  const sumEl = document.getElementById("tsbSummary");
  if (sumEl) sumEl.textContent = plan.worldSituationSummary || "";

  const effStrip = document.getElementById("activeEffectsStrip");
  if (effStrip) {
    effStrip.hidden = true;
    effStrip.innerHTML = "";
  }
}

// The chronicle's date when the server sends none: the scenario's chronicleCalendar (T080). A dated
// calendar (startDate, stepDays) moves stepDays per turn; a yearly one (startYear, yearStep) moves
// yearStep years per turn, or takes the turn's historical year, with a month and day spread by turn.
const DEFAULT_CHRONICLE_CALENDAR = { era: "성력", startDate: "2514-04-08", stepDays: 14 };

function formatFallbackChronicleDate(sc, turn) {
  if (turn && turn.inGameDate) return turn.inGameDate;
  const tNum = Number(turn?.turn || 0);
  const cal = (sc && sc.chronicleCalendar) || DEFAULT_CHRONICLE_CALENDAR;
  if (cal.startYear) {
    const yr = turn?.historicalYear || (cal.startYear + tNum * (cal.yearStep || 1));
    const m = 1 + ((tNum * 5 + 2) % 12);
    const d = 1 + ((tNum * 9 + 11) % 28);
    return `${cal.era} ${yr}년 ${m}월 ${d}일`;
  }
  const [y, mo, day] = String(cal.startDate || DEFAULT_CHRONICLE_CALENDAR.startDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, day + tNum * (cal.stepDays || 0)));
  return `${cal.era} ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
}

function renderChronicleAndDiplomacy(sc) {
  const histEl = document.getElementById("warChronicleList");
  const metaEl = document.getElementById("chronicleTurnMeta");
  if (!histEl) return;

  const bundle = getServerScenarioBundle(sc.id);
  const ws = bundle?.worldState;
  const eraSummaries = bundle?.chronicle?.eraSummaries || [];
  const recentTurns = bundle?.chronicle?.recentTurns || [];

  if (metaEl) {
    metaEl.textContent = ws ? `완료 미션 ${ws.completedMissions}회` : "로컬 오프라인 모드";
  }

  if (eraSummaries.length === 0 && recentTurns.length === 0) {
    histEl.innerHTML = `<div class="empty-note">전쟁 연대기가 아직 비어 있습니다. 미션을 완료하면 각 세력의 주요 활동과 플레이어의 작전 기록이 연대기 순으로 기록됩니다.</div>`;
    return;
  }

  const eraHtml = eraSummaries.map(era => `
    <div class="era-summary-card">
      <div class="log-meta"><span>📜 ${era.title}</span></div>
      <div class="log-body">${era.summary}</div>
    </div>
  `).join("");

  const recentHtml = recentTurns.slice().reverse().map(turn => {
    const dateLabel = formatFallbackChronicleDate(sc, turn);
    const hasMission = !!turn.missionTitle;
    const durationLabel = turn.missionDuration ? `수행 시간 ${turn.missionDuration}` : "";

    const missionBoxHtml = hasMission
      ? `
        <div class="chronicle-mission-box">
          <div class="chronicle-mission-head">
            <span class="chronicle-mission-title">⚔️ ${turn.missionTitle}</span>
            ${durationLabel ? `<span class="chronicle-mission-time">⏱ ${durationLabel}</span>` : ""}
          </div>
          <div class="log-body">${turn.playerActionSummary || ""}</div>
        </div>
      `
      : `<div class="log-body">${turn.playerActionSummary || ""}</div>`;

    const factionActs = Array.isArray(turn.factionActivities) && turn.factionActivities.length > 0
      ? turn.factionActivities.map(act => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${act.date || dateLabel}]</span>
            <span>${act.summary}</span>
          </div>
        `).join("")
      : (turn.aiWarEvents || []).map(a => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${dateLabel}]</span>
            <span>${a}</span>
          </div>
        `).join("");

    const worldEvHtml = (turn.worldEvents || [])
      .filter(w => !String(w).startsWith("캠페인 개시 ("))
      .map(w => `<div class="log-sub world-ev">⚡ ${w}</div>`)
      .join("");

    return `
      <div class="turn-log-item">
        <div class="log-meta">
          <span class="chronicle-date-pill">${dateLabel}</span>
        </div>
        ${missionBoxHtml}
        ${worldEvHtml}
        ${factionActs}
      </div>
    `;
  }).join("");

  histEl.innerHTML = recentHtml + eraHtml;
}

// Right panel once the campaign is won (T034): no city or mission preview is left, only the result.
function renderConquestCompleteHtml(sc) {
  const el = document.getElementById("mapInspector");
  if (!el) return;
  const endInfo = getScenarioEndingInfo(sc);
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  const victor = getFaction(sc, getPlayerFactionId(sc));
  const cfg = getScenarioCfg(sc);
  const wins = getScenarioWinCount(sc);
  const fought = Math.max(wins, Array.isArray(ws?.history) ? ws.history.length : 0);
  const owned = sc.nodes.filter(n => n.owner === victor.id).length;
  el.innerHTML = `
    <div class="insp-complete" id="conquestCompletePanel">
      <div class="insp-complete-kicker">${t("insp_complete_kicker")}</div>
      <div class="insp-title insp-complete-title">${endInfo.headline}</div>
      <div class="insp-sub-row">
        <img class="insp-race-icon" src="${getRaceIcon(victor.race)}" alt="${victor.race}" />
        <div class="insp-sub"><span class="insp-owner-label">${t("insp_complete_victor")} : </span><span style="color:${victor.color}">${victor.name}</span></div>
      </div>
      <div class="insp-section insp-complete-result">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_result_label")}</span></div>
        <div class="insp-row"><span>${t("insp_complete_missions")}</span><span>${t("insp_complete_missions_value", { n: fought, w: wins })}</span></div>
        <div class="insp-row"><span>${t("insp_complete_territory")}</span><span>${owned} / ${sc.nodes.length}</span></div>
        ${endInfo.desc ? `<div class="insp-overview-text insp-complete-desc">${endInfo.desc}</div>` : ""}
      </div>
      <div class="insp-section insp-complete-next">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_next_label")}</span></div>
        <div class="insp-overview-text">${t("insp_complete_next_text")}</div>
        <button class="sc-btn insp-complete-btn" id="btnConquestToSelect">${t("insp_complete_to_select")}</button>
      </div>
    </div>
  `;
  document.getElementById("btnConquestToSelect")?.addEventListener("click", () => {
    renderScenarioSelect();
    showScreen("select");
  });
}

function renderInspectorHtml(sc, node, preview, aiStatus) {
  // A late mission preview (e.g. an AI answer) must not bring a city back after the campaign is won.
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const f = getFaction(sc, node.owner);
  const isAnalyzing = aiStatus === "loading";
  const histBadgeHtml = preview.historicalEvent
    ? `<span class="insp-history-badge">📜 ${preview.historicalEvent.title}${preview.historicalYear ? ` (${preview.historicalYear}년)` : ""}</span>`
    : (preview.historicalYear ? `<span class="insp-history-badge">🗓️ 서기 ${preview.historicalYear}년</span>` : "");

  const mTypeInfo = preview.missionType ? getMissionTypeDisplay(preview.missionType) : null;
  const mTypeBadgeHtml = !isAnalyzing && mTypeInfo
    ? `<span class="insp-mtype-badge mtype-${preview.missionType}">${mTypeInfo.icon} ${mTypeInfo.label}</span>`
    : "";

  const allianceHtml = !isAnalyzing && preview.allianceInfo
    ? `<div class="insp-alliance-pill">⚔️ 연합 구도: ${preview.allianceInfo.label}</div>`
    : "";

  // Global Rule: NEVER display numeric diplomacy deltas, mechanical spoiler pills, or internal AI engine status tags!
  const previewBodyHtml = isAnalyzing
    ? `<div class="insp-analyzing-box"><span class="insp-scan-dot"></span><span class="insp-analyzing-text">전황 분석중...</span></div>`
    : `
      <div class="insp-overview-text">${preview.missionOverview}</div>
      ${allianceHtml}
    `;

  const badgesHtml = isAnalyzing
    ? (histBadgeHtml ? `<span class="insp-badges-row">${histBadgeHtml}</span>` : "")
    : `<span class="insp-badges-row">${mTypeBadgeHtml}${histBadgeHtml}<span class="insp-archetype-badge">${preview.archetypeLabel}</span></span>`;

  document.getElementById("mapInspector").innerHTML = `
    <div class="insp-title">${node.name}</div>
    <div class="insp-sub-row">
      <img class="insp-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" />
      <div class="insp-sub"><span class="insp-owner-label">${t("insp_owner_prefix")} : </span><span style="color:${f.color}">${f.name}</span></div>
    </div>
    <div class="insp-section insp-lore">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_region_label")}</span>
      </div>
      <div class="insp-lore-text">${preview.regionLore}</div>
    </div>
    <div class="insp-section insp-mission-preview tone-${isAnalyzing ? "muted" : preview.tone}">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_mission_preview_label")}</span>
        ${badgesHtml}
      </div>
      ${previewBodyHtml}
    </div>
  `;
}

async function fetchAiMissionPreviewIfEnabled(sc, node, basePreview) {
  if (location.protocol === "file:") return;
  // The player's own key (T108) makes the preview possible even when the server has no AI of its own.
  if (!serverAiInfo.available && !getActiveAiKey()) return;

  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  const reqSeq = ++aiPreviewReqSeq;
  renderInspectorHtml(sc, node, basePreview, "loading");

  try {
    const playerFac = getFaction(sc, getPlayerFactionId(sc));
    const ownerFac = getFaction(sc, node.owner);
    const res = await fetch("/api/preview-mission", {
      method: "POST",
      headers: getAiApiJsonHeaders(),
      body: JSON.stringify({
        scenarioId: sc.id,
        scenarioName: sc.name,
        nodeId: node.id,
        nodeName: node.name,
        tileset: node.tileset || "",
        regionLore: basePreview.regionLore,
        ownerFactionName: ownerFac ? ownerFac.name : "",
        playerFactionName: playerFac ? playerFac.name : "",
        playerRace: getScenarioRace(sc),
        isOwnedByPlayer: basePreview.isOwnedByPlayer,
        archetypeId: basePreview.archetypeId,
        archetypeLabel: basePreview.archetypeLabel,
        playerNodeCount: basePreview.playerNodeCount,
        totalNodeCount: basePreview.totalNodeCount,
        enemy1FactionName: basePreview.enemy1Name,
        enemy2FactionName: basePreview.enemy2Name,
        lossReason: node.lossReason || "",
        historicalYear: basePreview.historicalYear,
        historicalEventTitle: basePreview.historicalEvent ? basePreview.historicalEvent.title : "",
        historicalEventSummary: basePreview.historicalEvent ? basePreview.historicalEvent.summary : "",
        allianceLabel: basePreview.allianceInfo ? basePreview.allianceInfo.label : "",
        eliminatedFactionsSummary: basePreview.eliminatedFactionsSummary || "",
        remainingEnemiesSummary: basePreview.remainingEnemiesSummary || ""
      })
    });
    if (reqSeq !== aiPreviewReqSeq) return; // User clicked another city in the meantime
    if (!res.ok) {
      await noteIfAuthUnavailable(res);
      if (reqSeq !== aiPreviewReqSeq) return;
      renderInspectorHtml(sc, node, basePreview, "none");
      return;
    }
    const data = await res.json();
    if (reqSeq !== aiPreviewReqSeq) return;
    if (data.ok && data.usedAi && data.overview) {
      aiPreviewCache.set(cacheKey, {
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        overview: data.overview
      });
      renderInspectorHtml(sc, node, {
        ...basePreview,
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        missionOverview: data.overview
      }, "ready");
    } else {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  } catch {
    if (reqSeq === aiPreviewReqSeq) {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  }
}

function getEffectiveMissionPreview(sc, node) {
  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    return {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    };
  }
  return basePreview;
}

function renderInspector(sc) {
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  if (!node) return;

  // Instantaneous 0ms render from pre-generated Server Turn Director MissionOffers!
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const offer = Array.isArray(plan?.missionOffers)
    ? plan.missionOffers.find(o => o.nodeId === node.id)
    : null;
  if (offer) {
    const regionLore = node.brief || `${koJosa(node.name, "은/는")} ${node.tileset || "전략"} 지형에 자리한 주요 전략 거점입니다.`;
    const offerPreview = {
      archetypeId: offer.archetypeId || offer.missionType,
      archetypeLabel: offer.archetypeLabel || offer.missionTypeLabel,
      missionType: offer.missionType || "annihilation",
      tone: offer.tone || "emerald",
      regionLore,
      missionOverview: offer.overview || "",
      diplomacyPreview: offer.diplomacyPreview || "",
      effectPreview: offer.effectPreview || "",
      historicalYear: offer.historicalYear || plan.historicalYear || null,
      historicalEvent: offer.historicalEventTitle ? { title: offer.historicalEventTitle } : null,
      allianceInfo: offer.allianceLabel ? { label: offer.allianceLabel } : null
    };
    renderInspectorHtml(sc, node, offerPreview, plan.usedAi ? "ready" : "none");
    return;
  }

  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  // The server's own AI, or the player's own key (T108).
  const aiEnabled = location.protocol !== "file:" && (serverAiInfo.available || !!getActiveAiKey());
  if (aiEnabled) {
    fetchAiMissionPreviewIfEnabled(sc, node, basePreview);
  } else {
    renderInspectorHtml(sc, node, basePreview, "none");
  }
}

let isDebugMode = false;
let liveActiveHero = null;
let liveFallenHeroes = [];
let liveCampaignPhase = "ready_to_play"; // ready_to_play | needs_next_mission | ending

// The hero unit and its stats are game rules, the same in every scenario (the server's HeroDefaults).
const HERO_UNIT_BY_RACE = {
  Terran: { title: "마린 영웅", hp: 200, armor: 2, damage: 18 },
  Protoss: { title: "드라군 영웅", hp: 260, armor: 3, damage: 28 },
  Zerg: { title: "히드라리스크 영웅", hp: 220, armor: 2, damage: 22 }
};

// The player's field hero before the server has sent one (T069): name and title from the player
// faction's fieldHero in the scenario data, else "{faction} 영웅" with the unit's title, as the
// server's HeroDefaults.For does. Before, every scenario showed the Taros IV heroes.
function getDefaultRaceHero(race, sc) {
  const key = race === "Terran" || race === "Protoss" ? race : "Zerg";
  const unit = HERO_UNIT_BY_RACE[key];
  const facId = sc ? getPlayerFactionId(sc) : "";
  const fac = sc ? (sc.factions || []).find(f => f.id === facId) : null;
  const fh = fac && fac.fieldHero;
  const shortName = String((fac && fac.name) || "").replace(/\s*[([（].*?[)\]）]\s*/g, " ").trim();
  const name = String((fh && fh.name) || "").trim() || (shortName ? `${shortName} 영웅` : unit.title);
  const title = String((fh && fh.title) || "").trim() || unit.title;
  return { id: `${key.toLowerCase()}_hero`, name, title, race: key, status: "Alive", level: 1, xp: 0, nextXp: 60, hp: unit.hp, armor: unit.armor, damage: unit.damage, kills: 0 };
}

function renderHeroes(sc) {
  const playerRace = getScenarioRace(sc);
  let active = liveActiveHero && String(liveActiveHero.race).toLowerCase() === playerRace.toLowerCase()
    ? liveActiveHero
    : getDefaultRaceHero(playerRace, sc);

  // Hero death system removed: always display the single active hero for the player's race.
  const cards = [active];

  document.getElementById("heroCount").textContent = t("heroes_count", { n: cards.length });
  document.getElementById("heroList").innerHTML = cards.map(h => {
    const nextXp = h.nextXp || 60;
    const xp = h.xp || 0;
    const pct = nextXp > 0 ? Math.min(100, Math.round((xp / nextXp) * 100)) : 0;
    return `
      <div class="hero-card">
        <div class="hero-top">
          <div class="hero-avatar"><img class="hero-race-icon" src="${getRaceIcon(h.race)}" alt="${h.race}" /></div>
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-role">${h.title || h.race}</div>
          </div>
          <span class="tag">Lv.${h.level || 1}</span>
        </div>
        <div class="stats">
          <div class="stat"><div class="k">${t("stat_hp")}</div><div class="v">${h.hp}</div></div>
          <div class="stat"><div class="k">${t("stat_damage")}</div><div class="v">${h.damage || 0}</div></div>
          <div class="stat"><div class="k">${t("stat_armor")}</div><div class="v">${h.armor}</div></div>
          <div class="stat"><div class="k">${t("stat_kills")}</div><div class="v">${h.kills || 0}</div></div>
        </div>
        <div class="xp-meta"><span>XP</span><span>${xp} / ${nextXp}</span></div>
        <div class="bar"><div style="width:${pct}%"></div></div>
      </div>
    `;
  }).join("");
}

function updateActionButtonsUi() {
  const btnUpd = document.getElementById("btnUpdateBattlefield");
  const btnDbgWin = document.getElementById("btnDebugWin");
  const btnNext = document.getElementById("btnNextMission");
  const ctaHead = document.querySelector(".mission-cta-head");
  const dbgBadge = document.getElementById("debugModeBadge");
  if (dbgBadge) dbgBadge.hidden = !isDebugMode;
  if (!btnUpd || !btnNext) return;

  // Always keep both "전장 상황 업데이트" and "다음 미션 생성" visible; toggle disabled state.
  btnUpd.hidden = false;
  btnNext.hidden = false;
  if (btnDbgWin) btnDbgWin.hidden = !isDebugMode;

  const btnSwitchRace = document.getElementById("btnWrSwitchRace");
  const scCur = getScenario();
  if (btnSwitchRace) {
    btnSwitchRace.disabled = isScenarioCompleted(scCur) || liveCampaignPhase === "ending";
  }

  if (liveCampaignPhase === "ending" || isConquestComplete(scCur)) {
    // The campaign is won (T034): no next mission and nothing to update, so the buttons go away.
    btnUpd.disabled = true;
    btnNext.disabled = true;
    btnUpd.hidden = true;
    btnNext.hidden = true;
    if (btnDbgWin) { btnDbgWin.disabled = true; btnDbgWin.hidden = true; }
    if (ctaHead) ctaHead.style.display = "none";
  } else if (liveCampaignPhase === "needs_next_mission") {
    btnUpd.disabled = true;
    btnNext.disabled = false;
    if (btnDbgWin) btnDbgWin.disabled = true;
    if (ctaHead) ctaHead.style.display = "none";
  } else {
    btnUpd.disabled = false;
    btnNext.disabled = true;
    if (btnDbgWin) btnDbgWin.disabled = false;
    if (ctaHead) ctaHead.style.display = "";
  }
  if (typeof syncNewStartsButton === "function") syncNewStartsButton(scCur);
}

function renderWarRoom(sc) {
  // A tournament draws its own room (T153); a war scenario puts the war room back first.
  if (isTournamentScenario(sc)) { renderTournamentRoom(sc); return; }
  setWarRoomTournamentMode(false);
  const ctaPanel = document.getElementById("missionCtaPanel");
  if (ctaPanel) ctaPanel.hidden = false;
  renderTurnSituationBanner(sc);
  renderMap(sc);
  renderInspector(sc);
  renderHeroes(sc);
  renderChronicleAndDiplomacy(sc);
  renderMissionProgress(sc);
  renderAiStatus();
  updateActionButtonsUi();
  // Keep the ending text under the map (a language switch re-applies the default banner text).
  if (isConquestComplete(sc)) {
    const bannerEl = document.getElementById("missionBannerText");
    if (bannerEl) bannerEl.textContent = getScenarioEndingInfo(sc).fullBanner;
  }
  const sv = document.getElementById("chkScenarioVoice");
  if (sv) sv.checked = !!getScenarioCfg(sc).enableVoice;
}
