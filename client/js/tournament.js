// T153: the tournament scenario type (docs/TOURNAMENT_SCENARIO.md 13) in the game screens.
// The war room stays as it is: only the map's place shows a plain bracket (docs/DESIGN_GUIDE.md 7),
// the inspector and the mission panel change their words, and a won tournament shows the champion scene
// (js/champion-scene.js) in the same place. All page scripts share one global scope.
//
// Everything the server sends is put in as text: names and ids carry characters such as ` [ ) < &.

const TOURNAMENT_RACE_COLOR = { Terran: "#3b82f6", Zerg: "#a855f7", Protoss: "#f59e0b" };
const TOURNAMENT_RACE_LETTER = { Terran: "T", Zerg: "Z", Protoss: "P" };

// scenarioId -> the last `tournament` object the server sent (13.2)
const tournamentCache = new Map();
// scenarioId -> "ending" | "bracket": what the map's place shows once the tournament is won
const tournamentChampionView = new Map();
// a win report waiting for the replay file the picker asked for (online, no LastReplay.rep)
let pendingTournamentReport = false;
// One start, report or rebuild at a time: a second click before the answer would make a second mission
// (T144 검수 기록 2).
let tournamentRequestBusy = false;

// T162: a tournament match calls no AI, so nothing about AI limits or keys is asked; only a sign-in about to run out
// is refreshed before the request goes (as confirmAiForNextMission does for a war mission).
async function refreshTournamentSignIn() {
  if (window.AuthClient && typeof window.AuthClient.ensureFresh === "function") {
    try { await window.AuthClient.ensureFresh(); } catch {}
  }
}

// Runs fn unless another tournament request is still waiting for its answer.
async function runTournamentRequest(fn) {
  if (tournamentRequestBusy) return false;
  tournamentRequestBusy = true;
  try { await fn(); } finally { tournamentRequestBusy = false; }
  return true;
}

// HTML escaping: the one in champion-scene.js (loaded before this file).
const tnEsc = ChampionScene.esc;

function isTournamentScenario(sc) {
  return !!sc && sc.type === "tournament";
}

// The /api/scenarios entry of a tournament (13.1) carries no definition: this is the scenario object the
// select screen and the war room read. No nodes or factions, so the war code paths find nothing to draw.
function tournamentScenarioFromListEntry(s) {
  return {
    id: s.id,
    type: "tournament",
    kind: "tournament",
    name: String(s.name || s.id),
    arc: String(s.subtitle || ""),
    description: String(s.description || ""),
    selectNote: s.selectNote || null,
    status: s.status || "",
    playableRaces: Array.isArray(s.playableRaces) ? s.playableRaces.slice() : [],
    matchCount: Number(s.matchCount) || 0,
    nodes: [],
    factions: [],
    heroes: []
  };
}

function getTournament(scId) {
  return tournamentCache.get(scId) || null;
}

function rememberTournament(scId, tour) {
  if (!scId || !tour || typeof tour !== "object") return null;
  tournamentCache.set(scId, tour);
  const p = tour.progress;
  if (p) {
    progressMap[scId] = p.phase === "champion" ? "completed" : true;
    if (p.race) raceMap[scId] = p.race;
  } else {
    delete progressMap[scId];
  }
  saveProgressMap(progressMap);
  saveRaceMap(raceMap);
  return tour;
}

function forgetTournament(scId) {
  tournamentCache.delete(scId);
  tournamentChampionView.delete(scId);
}

async function fetchTournamentState(scId) {
  if (location.protocol === "file:") return null;
  try {
    const res = await fetch(`/api/tournament/state?scenarioId=${encodeURIComponent(scId)}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) { await noteIfAuthUnavailable(res); return null; }
    const data = await res.json();
    if (!data || !data.ok || !data.tournament) return null;
    return rememberTournament(scId, data.tournament);
  } catch {
    return null;
  }
}

// --- names, races, labels ---

// A name's race: the server's entrants when it sends them, else what the progress already names.
function tournamentRaceOf(tour, name) {
  if (!tour || !name) return null;
  const e = Array.isArray(tour.entrants) ? tour.entrants.find(x => x && x.name === name) : null;
  if (e) return e.race || null;
  for (const r of Object.values(tour.races || {})) {
    if (r && r.player && r.player.name === name) return r.player.race || null;
  }
  const p = tour.progress;
  if (p) {
    if (p.player && p.player.name === name) return p.player.race || p.race || null;
    if (p.currentMatch && p.currentMatch.opponent && p.currentMatch.opponent.name === name) return p.currentMatch.opponent.race || null;
    const m = (p.matches || []).find(x => x && x.opponent && x.opponent.name === name);
    if (m) return m.opponent.race || null;
  }
  return null;
}

// "(T)" / "(P)" / "(Z)" after a player's name (T197), the one race mark on the bracket and the match panel. "" when
// the race is not known.
function tournamentRaceTag(tour, name) {
  const r = tournamentRaceOf(tour, name);
  return r && TOURNAMENT_RACE_LETTER[r] ? `(${TOURNAMENT_RACE_LETTER[r]})` : "";
}

function tournamentNameWithRace(tour, name) {
  return name ? `${name}${tournamentRaceTag(tour, name)}` : "";
}

// A name with its race mark as HTML, the name in its race's colour.
function tnNameRaceHtml(tour, name) {
  if (!name) return "";
  const color = TOURNAMENT_RACE_COLOR[tournamentRaceOf(tour, name)] || "inherit";
  return `<span class="tn-name" style="color:${color}">${tnEsc(tournamentNameWithRace(tour, name))}</span>`;
}

// The two players of the current match in the bracket's order (a, b), else the player and the opponent.
function tournamentCurrentPair(tour) {
  const p = tour && tour.progress;
  const cm = p && p.currentMatch;
  if (!cm) return [];
  const me = p.player ? p.player.name : "";
  const opp = cm.opponent ? cm.opponent.name : "";
  const fits = x => x && x.a && x.b && [x.a, x.b].includes(me) && (!opp || [x.a, x.b].includes(opp));
  for (const st of ((tour.bracket && tour.bracket.stages) || [])) {
    for (const g of (st.groups || [])) {
      const games = [...(g.games || []), ...((g.rematch && g.rematch.games) || [])];
      const cur = games.find(x => x && x.status === "current" && fits(x));
      if (cur) return [cur.a, cur.b];
    }
    for (const s of (st.series || [])) {
      if (fits(s) && (s.status === "current" || (s.sets || []).some(x => x && x.status === "current"))) return [s.a, s.b];
    }
  }
  return [me, opp].filter(Boolean);
}

function tournamentIsExcluded(tour, name) {
  if (!tour || !name || !Array.isArray(tour.entrants)) return false;
  const e = tour.entrants.find(x => x && x.name === name);
  return !!(e && e.excluded);
}

function tournamentStage(tour, id) {
  return ((tour && tour.bracket && tour.bracket.stages) || []).find(s => s && s.id === id) || null;
}

function tournamentStageName(tour, id) {
  const s = ((tour && tour.info && tour.info.stages) || []).find(x => x && x.id === id);
  return s && s.name ? String(s.name) : id;
}

// The set the current match plays: its own set, else the s<n> of the current cell (4강 plays one set).
function tournamentCurrentSet(tour) {
  const cm = tour && tour.progress && tour.progress.currentMatch;
  if (!cm) return null;
  if (cm.set) return cm.set;
  for (const st of ((tour.bracket && tour.bracket.stages) || [])) {
    for (const s of (st.series || [])) {
      const cur = (s.sets || []).find(x => x && x.status === "current");
      if (cur) return cur.set || null;
    }
  }
  return null;
}

function tournamentMatchLabel(tour) {
  const cm = tour && tour.progress && tour.progress.currentMatch;
  if (!cm) return "";
  const set = tournamentCurrentSet(tour);
  return set ? t("tn_set", { label: cm.stageName || "", n: set }) : String(cm.stageName || "");
}

function tournamentYmd(d) {
  return d ? String(d).replace(/-/g, ".") : "";
}

// The Maps folder the server copied the mission into: the folder part of deployPath (local), else the usual.
function tournamentDeployFolder(sc, mission) {
  const path = mission && typeof mission.deployPath === "string" ? mission.deployPath : "";
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return getScenarioDeployFolder(sc);
}

// --- bracket picture (takes #strategicMap's place): one 860 x 500 SVG ---

const TN_BW = 860, TN_BH = 500;
const TN_COL = { ro16: { x: 12, w: 176 }, ro8: { x: 252, w: 176 }, semi: { x: 492, w: 160 }, final: { x: 688, w: 160 } };
const TN_ROW_H = 21, TN_HD_H = 20;
const tnBoxH = n => TN_HD_H + n * TN_ROW_H + 5;
const tnRowMid = (box, k) => box.y + TN_HD_H + k * TN_ROW_H + TN_ROW_H / 2 - 0.5;

// The race mark after a name in the bracket (T197, in place of the coloured square before it): "(T)" in the race's colour.
function tnRaceTagSvg(tour, name) {
  const tag = tournamentRaceTag(tour, name);
  if (!tag) return "";
  const color = tournamentIsExcluded(tour, name) ? "#7d6f6b" : TOURNAMENT_RACE_COLOR[tournamentRaceOf(tour, name)];
  return `<tspan class="rc" fill="${color}">${tag}</tspan>`;
}

function tnBoxSvg(tour, b) {
  const h = tnBoxH(b.names.length);
  let s = `<rect class="box${b.now ? " now" : ""}" x="${b.x}" y="${b.y}" width="${b.w}" height="${h}" rx="3"/>`;
  s += `<text class="box-hd" x="${b.x + 9}" y="${b.y + 14}">${tnEsc(b.title)}</text>`;
  if (b.now) {
    s += `<g class="now-tag"><rect x="${b.x + b.w - 40}" y="${b.y + 4}" width="32" height="13" rx="2"/><text x="${b.x + b.w - 24}" y="${b.y + 14}" text-anchor="middle">${tnEsc(t("tn_now"))}</text></g>`;
  }
  b.names.forEach((n, k) => {
    const ry = b.y + TN_HD_H + k * TN_ROW_H;
    if (!n) {
      s += `<g class="row empty"><rect class="slot" x="${b.x + 5}" y="${ry + 1}" width="${b.w - 10}" height="${TN_ROW_H - 3}" rx="2"/></g>`;
      return;
    }
    s += `<g class="row ${b.rowCls(n)}"><rect class="row-bg" x="${b.x + 4}" y="${ry}" width="${b.w - 8}" height="${TN_ROW_H - 1}" rx="2"/>`
      + `<text class="nm" x="${b.x + 11}" y="${ry + 14.5}">${tnEsc(n)}${tnRaceTagSvg(tour, n)}</text>`
      + (b.score && b.score[k] != null ? `<text class="nm sc" x="${b.x + b.w - 12}" y="${ry + 14.5}" text-anchor="end">${tnEsc(b.score[k])}</text>` : "")
      + `</g>`;
  });
  return s;
}

function tnLink(x1, y1, x2, y2, me) {
  const mx = (x1 + x2) / 2;
  return `<path class="link${me ? " me" : ""}" d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}"/>`;
}

const TN_TROPHY = c => `<path d="M12 6 H28 V14 C28 20 24 24 20 24 C16 24 12 20 12 14 Z" fill="${c}"/><path d="M12 9 H7 C7 15 9 17 12 17 M28 9 H33 C33 15 31 17 28 17" fill="none" stroke="${c}" stroke-width="2"/><rect x="18" y="24" width="4" height="6" fill="${c}"/><rect x="13" y="30" width="14" height="4" rx="1" fill="${c}"/>`;

// The server already hid what must not be seen yet (13.6: seated, status, winner): drawn as it comes.
function buildTournamentBracketSvg(tour) {
  const p = tour && tour.progress;
  const P = p && p.player ? p.player.name : null;
  const champion = !!(p && p.phase === "champion");
  const oppNow = !champion && p && p.currentMatch && p.currentMatch.opponent ? p.currentMatch.opponent.name : null;
  const boxes = { ro16: [], ro8: [], semi: [], final: [] };
  const hasCurrent = games => (games || []).some(g => g && g.status === "current");

  const groupBox = (g, stage, y) => ({
    stage, x: TN_COL[stage].x, w: TN_COL[stage].w, y,
    title: t("tn_group", { id: g.id }),
    names: Array.isArray(g.members) && g.members.length ? g.members.slice() : [null, null, null, null],
    decided: Array.isArray(g.advanced) && g.advanced.length ? g.advanced : null,
    now: hasCurrent(g.games)
  });

  const g16 = (tournamentStage(tour, "ro16") || {}).groups || [];
  const h16 = tnBoxH(4), top = 28;
  const gap16 = g16.length > 1 ? (TN_BH - top - 6 - g16.length * h16) / (g16.length - 1) : 0;
  g16.forEach((g, i) => boxes.ro16.push(groupBox(g, "ro16", top + i * (h16 + gap16))));

  const centre = (a, b) => (a.y + tnBoxH(a.names.length) / 2 + b.y + tnBoxH(b.names.length) / 2) / 2;
  ((tournamentStage(tour, "ro8") || {}).groups || []).forEach((g, i) => {
    const a = boxes.ro16[i * 2], b = boxes.ro16[i * 2 + 1];
    const c = a && b ? centre(a, b) : top + h16 / 2 + i * (h16 + gap16) * 2;
    boxes.ro8.push(groupBox(g, "ro8", c - h16 / 2));
  });

  const seriesBox = (s, stage, c, title) => {
    const names = [s.a || null, s.b || null];
    const shown = (s.sets || []).some(x => x && x.winner);
    // A decided series with a set that is not shown (no record, T154) would read as a short score ("1 : 0"): no score then.
    const shortOfSets = !!s.winner && (s.sets || []).some(x => !x || !x.winner);
    return {
      stage, x: TN_COL[stage].x, w: TN_COL[stage].w, y: c - tnBoxH(2) / 2, title, names,
      decided: s.winner ? [s.winner] : null,
      now: hasCurrent(s.sets) || s.status === "current",
      score: shown && !shortOfSets && Array.isArray(s.score) && (s.a || s.b) ? s.score : null
    };
  };
  const semiName = tournamentStageName(tour, "semi");
  ((tournamentStage(tour, "semi") || {}).series || []).forEach((s, i) => {
    const b8 = boxes.ro8[i];
    const c = b8 ? b8.y + tnBoxH(4) / 2 : TN_BH / 4 + i * TN_BH / 2;
    boxes.semi.push(seriesBox(s, "semi", c, `${semiName} ${s.id}`));
  });
  const fin = ((tournamentStage(tour, "final") || {}).series || [])[0] || null;
  if (fin) boxes.final.push(seriesBox(fin, "final", TN_BH / 2 + 34, tournamentStageName(tour, "final")));

  let svg = "";
  for (const k of Object.keys(TN_COL)) {
    svg += `<text class="stage-lb" x="${TN_COL[k].x + 2}" y="16">${tnEsc(tournamentStageName(tour, k))}</text>`;
  }
  const order = ["ro16", "ro8", "semi", "final"];
  let links = "", meLinks = "";
  for (let si = 0; si < order.length - 1; si++) {
    for (const b of boxes[order[si]]) {
      if (!b.decided) continue;
      for (const n of b.decided) {
        const k = b.names.indexOf(n);
        if (k < 0) continue;
        for (const nb of boxes[order[si + 1]]) {
          const k2 = nb.names.indexOf(n);
          if (k2 < 0) continue;
          const l = tnLink(b.x + b.w, tnRowMid(b, k), nb.x, tnRowMid(nb, k2), n === P);
          if (n === P) meLinks += l; else links += l;
        }
      }
    }
  }
  svg += links + meLinks;
  for (const st of order) {
    for (const b of boxes[st]) {
      b.rowCls = n => [
        n === P ? "me" : "",
        b.now && n === oppNow ? "opp" : "",
        tournamentIsExcluded(tour, n) ? "x" : "",
        b.decided && !b.decided.includes(n) ? "out" : ""
      ].filter(Boolean).join(" ");
      svg += tnBoxSvg(tour, b);
    }
  }
  const fb = boxes.final[0];
  if (fb) {
    const champ = fin && fin.winner ? fin.winner : null;
    const cx = fb.x + fb.w / 2, ty = fb.y - 92;
    svg += `<g class="trophy" transform="translate(${cx - 20} ${ty})">${TN_TROPHY(champ ? "#e6c675" : "#4a2f2c")}</g>`;
    svg += `<text class="champ-lb" x="${cx}" y="${ty + 54}" text-anchor="middle">${tnEsc(t("tn_champion_label"))}</text>`;
    svg += champ
      ? `<text class="champ-nm" x="${cx}" y="${ty + 74}" text-anchor="middle">${tnEsc(champ)}${tnRaceTagSvg(tour, champ)}</text>`
      : `<rect class="champ-slot" x="${cx - 46}" y="${ty + 60}" width="92" height="18" rx="2"/>`;
    if (champ) svg += `<path class="link${champ === P ? " me" : ""}" d="M${cx} ${fb.y} V${ty + 80}"/>`;
  }
  return `<svg id="bracketMap" viewBox="0 0 ${TN_BW} ${TN_BH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${tnEsc(t("tn_tab_bracket"))}">${svg}</svg>`;
}

// 16 -> 8 -> 4 -> 2 -> 1 lines only, in the select screen's 206 x 126 thumbnail frame.
function buildTournamentThumbSvg() {
  let s = "";
  const xs = [14, 62, 110, 158];
  const lv = [Array.from({ length: 16 }, (_, i) => 10 + i * 7)];
  for (let l = 1; l < 5; l++) {
    const prev = lv[l - 1], next = [];
    for (let i = 0; i < prev.length; i += 2) next.push((prev[i] + prev[i + 1]) / 2);
    lv.push(next);
  }
  for (let l = 0; l < 4; l++) {
    lv[l].forEach((y, i) => {
      const x = xs[l], ny = lv[l + 1][Math.floor(i / 2)];
      s += `<path d="M${x} ${y} H${x + 30} V${ny} H${x + 48}" fill="none" stroke="#6b2e29" stroke-width="1"/>`;
    });
  }
  s += `<circle cx="192" cy="${lv[4][0]}" r="5" fill="#e6c675"/>`;
  return `<svg class="preview-map-thumb bracket-thumb" viewBox="0 0 206 126" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${s}</svg>`;
}

// --- select screen ---

function tournamentEntrantCount(tour) {
  if (!tour) return 0;
  if (Array.isArray(tour.entrants) && tour.entrants.length) return tour.entrants.length;
  const g16 = (tournamentStage(tour, "ro16") || {}).groups || [];
  return g16.reduce((n, g) => n + (Array.isArray(g.members) ? g.members.length : 0), 0);
}

function renderTournamentSelectPreview(sc) {
  const tour = getTournament(sc.id);
  if (!tour) {
    fetchTournamentState(sc.id).then(got => {
      if (got && activeScreen === "select" && activeScenarioId === sc.id) renderScenarioSelect();
    });
  }
  const completed = isScenarioCompleted(sc);
  const hasProgress = !!progressMap[sc.id];
  const statusColor = completed ? "#facc15" : (hasProgress ? "var(--sc-green)" : "var(--muted)");
  const statusText = completed ? t("meta_completed") : (hasProgress ? t("meta_saved") : t("meta_unstarted"));
  const entrants = tournamentEntrantCount(tour);
  const matches = sc.matchCount || (tour && tour.progress ? tour.progress.totalMatches : 0);
  const note = sc.selectNote || (tour && tour.selectNote) || "";
  return `
    <div class="prev-head-row">
      <div>
        <div class="prev-arc">${tnEsc(sc.arc)}</div>
        <div class="prev-title">${tnEsc(sc.name)}</div>
      </div>
      <div class="prev-map-thumb-wrap">${buildTournamentThumbSvg()}</div>
    </div>
    <p class="prev-desc">${tnEsc(sc.description)}</p>
    <div class="prev-meta">
      <div class="prev-chip">
        <div class="k">${t("tn_meta_entrants")}</div>
        <div class="v">${entrants ? tnEsc(t("tn_meta_entrants_val", { n: entrants })) : "–"}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("tn_meta_matches")}</div>
        <div class="v">${matches ? tnEsc(t("tn_meta_matches_val", { n: matches })) : "–"}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_progress")}</div>
        <div class="v" style="color:${statusColor}">${statusText}</div>
      </div>
    </div>
    ${note ? `<div class="prev-select-note">${tnEsc(note)}</div>` : ""}
  `;
}

// The intro's race cards name each race's player (never the route's story, T144 기록만 4).
function renderTournamentRacePicker(sc) {
  const tour = getTournament(sc.id);
  const playable = sc.playableRaces && sc.playableRaces.length ? sc.playableRaces : ["Terran", "Zerg", "Protoss"];
  if (!playable.includes(selectedIntroRace)) selectedIntroRace = playable[0];
  document.querySelectorAll("#racePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const info = tour && tour.races ? tour.races[r] : null;
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = info && info.player && info.player.name ? info.player.name : getRaceLabel(r);
    if (subEl) subEl.textContent = getRaceLabel(r);
    btn.hidden = !playable.includes(r);
    btn.classList.toggle("active", r === selectedIntroRace);
  });
  setIntroTournamentWords(true);
}

// The intro's words for a tournament ("선수 선택", "대회 시작"), or back to their own data-i18n words.
const INTRO_TOURNAMENT_WORDS = [["#screen-intro .race-picker-label[data-i18n=\"race_select_label\"]", "tn_intro_pick_label"], ["#btnIntroStart", "tn_intro_start"]];
function setIntroTournamentWords(on) {
  for (const [sel, key] of INTRO_TOURNAMENT_WORDS) {
    const el = document.querySelector(sel);
    if (el) el.textContent = on ? t(key) : t(el.dataset.i18n);
  }
}

// Puts the intro screen in tournament form (or back): no mission count or voice option, the player names.
function setIntroTournamentMode(sc) {
  const on = isTournamentScenario(sc);
  const screen = document.getElementById("screen-intro");
  if (screen) screen.classList.toggle("is-tournament", on);
  if (!on) {
    document.querySelectorAll("#racePicker .race-card").forEach(btn => { btn.hidden = false; });
    setIntroTournamentWords(false);
    return;
  }
  renderTournamentRacePicker(sc);
  if (!getTournament(sc.id)) {
    fetchTournamentState(sc.id).then(got => {
      if (got && activeScreen === "intro" && activeScenarioId === sc.id) renderTournamentRacePicker(sc);
    });
  }
}

// --- confirm and result dialogs ---

function askTournamentConfirm(title, text) {
  return new Promise(resolve => {
    const modal = document.getElementById("modalTournamentConfirm");
    if (!modal) { resolve(true); return; }
    document.getElementById("tournamentConfirmTitle").textContent = title;
    document.getElementById("tournamentConfirmText").textContent = text;
    const yes = document.getElementById("btnTournamentConfirmYes");
    const no = document.getElementById("btnTournamentConfirmNo");
    const done = v => {
      modal.hidden = true;
      yes.removeEventListener("click", onYes);
      no.removeEventListener("click", onNo);
      resolve(v);
    };
    const onYes = () => done(true);
    const onNo = () => done(false);
    yes.addEventListener("click", onYes);
    no.addEventListener("click", onNo);
    modal.hidden = false;
  });
}


// --- start ---

function startTournamentFromIntro(sc, btn) {
  return runTournamentRequest(() => startTournamentNow(sc, btn));
}

async function startTournamentNow(sc, btn) {
  if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  // The server starts over without asking (T144 기록만 1), so a tournament in progress is asked about here.
  if (progressMap[sc.id]) {
    if (!(await askTournamentConfirm(t("tn_restart_title"), t("tn_restart_text")))) return;
  }
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  if (!ensureSignedInForOnlinePlay()) return;
  await refreshTournamentSignIn();
  if (!(await ensureMissionFolderReady(btn))) return;
  const race = selectedIntroRace;
  if (btn) btn.disabled = true;
  showBusyOverlay(t("tn_busy_start_title"), t("tn_busy_start_text"));
  try {
    const res = await fetch("/api/tournament/start", {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({ scenarioId: sc.id, race })
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (isLoginRequiredReply(res, data)) {
      openLoginRequiredModal();
      return;
    }
    if (!res.ok || !data || !data.ok || !data.tournament) {
      if (noteRequestInProgress(res, data)) return;
      showInfo(t("info_title"), `${serverReplyErrorText(res, data, t("toast_server_fail"))}\n(HTTP ${res.status})`);
      return;
    }
    tournamentChampionView.delete(sc.id);
    rememberTournament(sc.id, data.tournament);
    raceMap[sc.id] = race;
    saveRaceMap(raceMap);
    const mission = data.tournament.progress && data.tournament.progress.currentMatch ? data.tournament.progress.currentMatch.mission : null;
    await deployTournamentMission(sc, mission);
  } catch (err) {
    console.error("[tournament start] error:", err);
    showInfo(t("info_title"), t("toast_server_fail"));
    return;
  } finally {
    hideBusyOverlay();
    if (btn) btn.disabled = false;
  }
  await enterTournamentRoom(sc);
}

async function deployTournamentMission(sc, mission) {
  if (!mission || !mission.fileName) return;
  const folder = tournamentDeployFolder(sc, mission);
  rememberDeployFolder(sc.id, folder);
  updateHowToPlayTooltip(folder, mission.fileName);
  await tryAutoDeployMissionToLocalFolder({
    downloadUrl: mission.downloadUrl,
    fileName: mission.fileName,
    deployFolder: folder,
    deployWarning: mission.deployWarning
  }, sc.id);
}

// --- war room ---

async function enterTournamentRoom(sc) {
  if (!getTournament(sc.id) || !getTournament(sc.id).progress) {
    showBusyOverlay(t("tn_busy_load_title"), t("tn_busy_load_text"));
    let tour = null;
    try { tour = await fetchTournamentState(sc.id); } finally { hideBusyOverlay(); }
    if (activeScenarioId !== sc.id) return;
    if (!tour) {
      showInfo(t("info_title"), t("tn_load_fail"));
      return;
    }
    if (!tour.progress) {
      renderScenarioSelect();
      openScenarioIntro(sc);
      return;
    }
  }
  document.getElementById("wrScenarioTitle").textContent = sc.name;
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  renderTournamentRoom(sc);
  showScreen("warroom");
  // The server's word on the progress (another browser may have played on).
  fetchTournamentState(sc.id).then(got => {
    if (got && activeScreen === "warroom" && activeScenarioId === sc.id) renderTournamentRoom(sc);
  });
}

// War room in tournament form or back (the war code calls this with false before it draws).
function setWarRoomTournamentMode(on, race) {
  const screen = document.getElementById("screen-warroom");
  if (!screen) return;
  const wasOn = screen.classList.contains("is-tournament");
  screen.classList.toggle("is-tournament", !!on);
  // Back to a war scenario: the mission panel's words are the war ones again.
  if (wasOn && !on) {
    for (const id of ["missionBannerTitle", "missionBannerText"]) {
      const el = document.getElementById(id);
      if (el && el.dataset.i18n) el.textContent = t(el.dataset.i18n);
    }
  }
  if (on && TOURNAMENT_RACE_COLOR[race]) screen.style.setProperty("--pc", TOURNAMENT_RACE_COLOR[race]);
  else screen.style.removeProperty("--pc");
  if (!on) {
    const box = document.getElementById("tournamentMap");
    if (box) box.innerHTML = "";
  }
}

function renderTournamentRoom(sc) {
  const tour = getTournament(sc.id);
  const p = tour && tour.progress;
  const race = (p && p.race) || getScenarioRace(sc);
  setWarRoomTournamentMode(true, race);
  const champion = !!(p && p.phase === "champion");
  if (champion && !tournamentChampionView.has(sc.id)) tournamentChampionView.set(sc.id, "ending");
  const showEnding = champion && tournamentChampionView.get(sc.id) === "ending";

  // left: player, progress line, race change (a new start, asked first)
  const raceEl = document.getElementById("wrPlayerRace");
  if (raceEl) {
    raceEl.innerHTML = `<img src="${getRaceIcon(race)}" alt="" /><span>${tnEsc(p && p.player ? p.player.name : getRaceLabel(race))}</span>`;
  }
  const progEl = document.getElementById("wrMissionProgress");
  if (progEl) {
    progEl.textContent = p ? t("tn_progress", { date: tournamentYmd(p.today), wins: p.wins || 0, total: p.totalMatches || 0 }) : "";
  }
  const switchBtn = document.getElementById("btnWrSwitchRace");
  if (switchBtn) {
    switchBtn.hidden = false;
    switchBtn.disabled = false;
  }

  // the map's place
  const box = document.getElementById("tournamentMap");
  if (box) {
    if (showEnding && window.ChampionScene) {
      window.ChampionScene.injectCss();
      box.innerHTML = window.ChampionScene.html(TOURNAMENT_RACE_COLOR[race] ? race : "Terran", p.player ? p.player.name : "");
    } else {
      box.innerHTML = tour ? buildTournamentBracketSvg(tour) : "";
    }
  }

  renderTournamentInspector(sc, tour, showEnding);
  renderTournamentCta(sc, tour);
  syncVictoryCodeUi();
  renderAiStatus();
}

function renderTournamentInspector(sc, tour, showEnding) {
  const el = document.getElementById("mapInspector");
  if (!el) return;
  const p = tour && tour.progress;
  if (!p) { el.innerHTML = ""; return; }
  const race = p.race;
  if (p.phase === "champion") {
    const ending = p.ending || {};
    const info = tour.info || {};
    el.innerHTML = `
      <div class="insp-complete" id="tournamentChampionPanel">
        <div class="insp-complete-kicker">${tnEsc(t("tn_champion_kicker"))}</div>
        <div class="insp-title insp-complete-title">${tnEsc(t("tn_champion_title", { name: info.endingName || info.name || sc.name }))}</div>
        <div class="insp-sub-row">
          <div class="insp-sub"><span class="insp-owner-label">${tnEsc(t("tn_champion_who"))} : </span><span style="color:${TOURNAMENT_RACE_COLOR[race] || "inherit"}">${tnEsc(p.player ? tournamentNameWithRace(tour, p.player.name) : "")}</span></div>
        </div>
        <div class="insp-section insp-complete-result">
          <div class="insp-section-head"><span class="insp-section-label">${tnEsc(t("tn_result_label"))}</span></div>
          <div class="insp-row"><span>${tnEsc(t("tn_played"))}</span><span>${tnEsc(t("tn_played_value", { n: p.totalMatches || 0, w: p.wins || 0 }))}</span></div>
          ${ending.text ? `<div class="insp-overview-text insp-complete-desc">${tnEsc(ending.text)}</div>` : ""}
        </div>
        <div class="insp-section insp-complete-next">
          <div class="insp-section-head"><span class="insp-section-label">${tnEsc(t("tn_next_label"))}</span></div>
          <button class="sc-btn insp-complete-btn" id="btnTournamentToggleView">${tnEsc(showEnding ? t("tn_btn_view_bracket") : t("tn_btn_view_ending"))}</button>
          <button class="sc-btn insp-complete-btn" id="btnTournamentToSelect">${tnEsc(t("insp_complete_to_select"))}</button>
        </div>
      </div>`;
    document.getElementById("btnTournamentToggleView")?.addEventListener("click", () => {
      tournamentChampionView.set(sc.id, showEnding ? "bracket" : "ending");
      renderTournamentRoom(sc);
    });
    document.getElementById("btnTournamentToSelect")?.addEventListener("click", () => {
      renderScenarioSelect();
      showScreen("select");
    });
    return;
  }
  const cm = p.currentMatch;
  if (!cm) {
    el.innerHTML = `<div class="insp-title">${tnEsc(t("tn_mission_missing_title"))}</div>`;
    return;
  }
  // The match as the bracket has it (T197): "조정현(T) vs 홍진호(Z)".
  const pair = tournamentCurrentPair(tour);
  el.innerHTML = `
    <div class="insp-title">${tnEsc(tournamentMatchLabel(tour))}</div>
    <div class="insp-sub-row">
      <div class="insp-sub tn-match-pair" id="tournamentMatchPair">${pair.map(n => tnNameRaceHtml(tour, n)).join(" <span class=\"tn-vs\">vs</span> ")}</div>
    </div>
    <div class="insp-section insp-lore">
      <div class="insp-section-head"><span class="insp-section-label">${tnEsc(t("tn_match_info"))}</span></div>
      <div class="insp-row"><span>${tnEsc(t("tn_date"))}</span><span>${tnEsc(tournamentYmd(cm.date))}</span></div>
      <div class="insp-row"><span>${tnEsc(t("tn_map"))}</span><span>${tnEsc(cm.map && cm.map.name)}</span></div>
    </div>`;
}

function renderTournamentCta(sc, tour) {
  const panel = document.getElementById("missionCtaPanel");
  const p = tour && tour.progress;
  const champion = !!(p && p.phase === "champion");
  if (panel) panel.hidden = champion || !p;
  if (!p || champion) return;
  const head = panel ? panel.querySelector(".mission-cta-head") : null;
  if (head) head.style.display = "";
  const titleEl = document.getElementById("missionBannerTitle");
  const textEl = document.getElementById("missionBannerText");
  const reportBtn = document.getElementById("btnTournamentReport");
  const buildBtn = document.getElementById("btnTournamentBuild");
  const cm = p.currentMatch;
  const mission = cm && cm.mission;
  const missing = p.phase === "needs_mission" || !cm || !mission || !mission.fileName;
  if (reportBtn) reportBtn.hidden = missing;
  if (buildBtn) buildBtn.hidden = !missing;
  if (missing) {
    if (titleEl) titleEl.textContent = cm ? t("tn_mission_missing_title_match", { label: tournamentMatchLabel(tour) }) : t("tn_mission_missing_title");
    if (textEl) textEl.textContent = t("tn_mission_missing_text");
    if (buildBtn) buildBtn.disabled = false;
    return;
  }
  // No "(n번째 도전)" (T185): a lost match is just played again; an attempt count kept in older progress is not shown.
  if (titleEl) titleEl.textContent = t("tn_mission_title", { label: tournamentMatchLabel(tour) });
  const folder = tournamentDeployFolder(sc, mission);
  // A match with a victory code says so (T193); the "?" by the box has the longer words.
  if (textEl) textEl.textContent = t(mission.needsVictoryCode === true ? "tn_mission_text_code" : "tn_mission_text", { folder, file: mission.fileName });
  updateHowToPlayTooltip(folder, mission.fileName);
  if (reportBtn) reportBtn.disabled = false;
}

// --- result ---

// "경기 결과 업데이트" reports a won match (T185), as "전장 상황 업데이트" does for a war mission: outcome "victory" only.
// A lost match is not reported; the player plays the same file again. The checks are the war's: no replay found
// (the picker opens online), a replay older than the match file (not played yet).
function onTournamentReport(uploadedReplay = null) {
  return runTournamentRequest(() => reportTournamentNow(uploadedReplay));
}

async function reportTournamentNow(uploadedReplay) {
  const sc = getScenario();
  if (!isTournamentScenario(sc)) return;
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const tour = getTournament(sc.id);
  const cm = tour && tour.progress && tour.progress.currentMatch;
  let replay = uploadedReplay;
  // As the war missions: with a connected Maps folder, read Replays/LastReplay.rep from it.
  if ((!replay || !replay.replayBase64) && !isDebugMode && window.LocalFolderBridge?.getStatus().connected) {
    const readRes = await window.LocalFolderBridge.readLastReplay();
    if (readRes && readRes.ok) {
      const genAtMs = cm && cm.mission && cm.mission.generatedAtUtc ? Date.parse(cm.mission.generatedAtUtc) : 0;
      if (genAtMs > 0 && readRes.lastModified && readRes.lastModified < genAtMs - 1500) {
        toast(t("tn_toast_not_played"));
        return;
      }
      replay = { replayBase64: readRes.replayBase64, replayFileName: readRes.fileName };
    } else if (readRes && readRes.needsReauth) {
      toast("Maps 폴더 권한이 만료되었습니다. 하단의 '권한 재승인'을 눌러주세요.");
      return;
    }
  }
  const hasUpload = !!(replay && replay.replayBase64);
  const btn = document.getElementById("btnTournamentReport");
  if (btn) btn.disabled = true;
  showBusyOverlay(t("tn_busy_report_title"), t("tn_busy_report_text"));
  try {
    const body = { scenarioId: sc.id, outcome: "victory" };
    if (hasUpload) {
      body.replayBase64 = replay.replayBase64;
      body.replayFileName = replay.replayFileName || "LastReplay.rep";
    }
    const victoryCode = victoryCodeForSend();
    if (victoryCode) body.victoryCode = victoryCode;
    const qs = isDebugMode ? "?debugWin=true" : "";
    const res = await fetch(`/api/tournament/report${qs}`, {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (isLoginRequiredReply(res, data)) {
      openLoginRequiredModal();
      return;
    }
    if (!res.ok || !data || !data.ok) {
      if (data && data.tournament) rememberTournament(sc.id, data.tournament);
      if (handleVictoryCodeReply(data)) return;
      if (noteRequestInProgress(res, data)) return;
      // Online there is no LastReplay.rep on the server: ask for the file, then report again with it.
      if (res.status === 404 && !hasUpload && !isDebugMode && !(data && data.code)) {
        pendingTournamentReport = true;
        toast(t("tn_toast_pick_replay"));
        document.getElementById("inputUploadReplay")?.click();
        return;
      }
      toast(serverReplyErrorText(res, data, t("toast_analyze_fail")));
      // A win is kept even when the next match's mission could not be made (needs_mission): show what the server has.
      if (!(data && data.tournament)) await fetchTournamentState(sc.id);
      if (activeScreen === "warroom" && activeScenarioId === sc.id) renderTournamentRoom(sc);
      return;
    }
    clearVictoryCode();
    rememberTournament(sc.id, data.tournament);
    const p = data.tournament.progress;
    if (data.action === "champion") {
      tournamentChampionView.set(sc.id, "ending");
      toast(t("tn_toast_champion", { name: p && p.player ? p.player.name : "" }));
    } else {
      toast(t("tn_toast_next"));
      await deployTournamentMission(sc, p && p.currentMatch ? p.currentMatch.mission : null);
    }
    if (activeScreen === "warroom" && activeScenarioId === sc.id) renderTournamentRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    const cur = getTournament(sc.id);
    if (btn) btn.disabled = !(cur && cur.progress && cur.progress.currentMatch && cur.progress.currentMatch.mission);
  }
}

// "경기 다시 만들기" (13.5): the current match's mission and briefing again, only when there is none.
function onTournamentBuild() {
  return runTournamentRequest(() => buildTournamentNow());
}

async function buildTournamentNow() {
  const sc = getScenario();
  if (!isTournamentScenario(sc)) return;
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnTournamentBuild");
  if (!ensureSignedInForOnlinePlay()) return;
  await refreshTournamentSignIn();
  if (!(await ensureMissionFolderReady(btn))) return;
  if (btn) btn.disabled = true;
  showBusyOverlay(t("tn_busy_build_title"), t("tn_busy_build_text"));
  try {
    const res = await fetch("/api/tournament/build", {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({ scenarioId: sc.id })
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (isLoginRequiredReply(res, data)) {
      openLoginRequiredModal();
      return;
    }
    if (data && data.tournament) rememberTournament(sc.id, data.tournament);
    if (!res.ok || !data || !data.ok) {
      if (noteRequestInProgress(res, data)) return;
      showInfo(t("info_title"), `${serverReplyErrorText(res, data, t("toast_server_fail"))}\n(HTTP ${res.status})`);
      if (!(data && data.tournament)) await fetchTournamentState(sc.id);
      return;
    }
    const p = data.tournament && data.tournament.progress;
    await deployTournamentMission(sc, p && p.currentMatch ? p.currentMatch.mission : null);
    toast(t("tn_toast_next"));
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    if (btn) btn.disabled = false;
    if (activeScreen === "warroom" && activeScenarioId === sc.id) renderTournamentRoom(sc);
  }
}

// A replay file picked after the server asked for one: true when a win report is waiting for it.
function takePendingTournamentReport() {
  const waiting = pendingTournamentReport;
  pendingTournamentReport = false;
  return waiting;
}

// "플레이 종족 변경" in a tournament: another race is a new start, chosen on the intro screen.
function openTournamentRaceChange(sc) {
  const cur = getScenarioRace(sc);
  const playable = sc.playableRaces && sc.playableRaces.length ? sc.playableRaces : ["Terran", "Zerg", "Protoss"];
  openScenarioIntro(sc);
  selectedIntroRace = playable.find(r => r !== cur) || cur;
  renderTournamentRacePicker(sc);
}
