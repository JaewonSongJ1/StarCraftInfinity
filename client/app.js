// StarCraft Infinity — Complete User Flow Client
// Splash -> Main Menu -> Scenario Select (+ Save Detection Modal) -> Intro -> War Room (Left Sidebar: Map / Heroes)

let activeScreen = "splash";
let activeScenarioId = window.SCENARIOS[0].id;
let activeWrTab = "map";
let selectedNodeId = null;

// --- I18N (Common UI only; scenario/mission content remains in its native language) ---
const LANG_KEY = "sc_infinity_lang_v1";
const I18N = {
  ko: {
    locale_tag: "koKR",
    splash_sub: "시작하려면 클릭하세요",
    menu_scenarios: "시나리오 선택",
    menu_exit: "나가기",
    menu_settings: "환경 설정",
    menu_community: "커뮤니티",
    menu_donation: "도네이션",
    select_title: "시나리오 선택",
    select_download: "유저 시나리오 다운로드",
    select_back: "뒤로 [Esc]",
    select_refresh: "새로고침",
    select_play: "플레이 [Enter]",
    badge_in_progress: "진행 중",
    badge_new: "신규",
    kind_generative: "생성형",
    kind_fixed: "고정형",
    kind_generative_full: "생성형 시나리오",
    kind_fixed_full: "고정 시나리오",
    meta_kind: "유형",
    meta_factions: "세력 수",
    meta_factions_val: "{n}개 세력",
    meta_heroes: "영웅 수",
    meta_heroes_val: "{n}명",
    meta_progress: "진행 상태",
    meta_saved: "저장됨",
    meta_unstarted: "미시작",
    intro_start: "작전 개시 ▶",
    wr_tab_map: "시나리오 지도",
    wr_tab_heroes: "영웅",
    wr_tab_settings: "시나리오 설정",
    wr_settings_title: "시나리오 설정",
    voice_opt_label: "미션 브리핑 음성 생성하기",
    voice_opt_tooltip: "인게임 미션 브리핑 창에서 텍스트와 함께 음성을 생성할지 결정하는 옵션입니다. 음성 생성하기를 선택하면 미션 생성 시간이 좀더 걸립니다.",
    toast_reset_done: "기존 세이브/미션 파일을 삭제하고 처음부터 시작합니다.",
    wr_back: "← 시나리오 목록",
    flashpoint_label: "격전지",
    insp_status: "상태",
    insp_threat: "위협",
    insp_terrain: "지형",
    mission_banner_title: "미션이 생성되었습니다.",
    how_to_play_label: "플레이 방법",
    how_to_play_tip: "StarCraft 를 실행하고 싱글 플레이 > 브루드 워 > 사용자 지정 플레이에 들어간 다음, {folder} 폴더에서 {file} 를 선택하세요.",
    mission_banner_default: "게임에서 승리한 뒤 아래 '전장 상황 업데이트' 버튼을 눌러주세요.",
    mission_banner_created: "게임에서 승리한 뒤 아래 '전장 상황 업데이트' 버튼을 눌러주세요.",
    clock_prefix: " · 시작: {clock}",
    btn_update_battlefield: "전장 상황 업데이트",
    btn_debug_win: "해당 게임 승리",
    btn_next_mission: "다음 미션 생성",
    stat_kills: "누적 킬수",
    hero_kia_label: "후송됨",
    hero_evac_note: "영웅은 사망하지 않습니다. 치명적인 피해를 입을 경우 후방으로 후송되어 해당 미션에서는 더 이상 활약할 수 없고, 다음 미션에서 다시 등장합니다.",
    insp_battlefront: "전선 유형",
    bf_interior_cleanup: "세력권 내부 잔당 소탕",
    bf_border_clash: "접경 지역 공방전",
    bf_three_way: "3종족 교차 결전",
    toast_battlefield_updated: "전장 상황 업데이트 완료! 이제 '다음 미션 생성'을 누르세요.",
    toast_generating: "{race} 미션 생성 중...",
    heroes_title: "영웅 현황",
    heroes_count: "{n}명",
    stat_hp: "HP",
    stat_armor: "방어",
    stat_damage: "공격",
    continue_title: "진행중인 시나리오",
    continue_text: "진행중인 시나리오가 있습니다. 계속 진행하시겠습니까?",
    overwrite_title: "시나리오 덮어쓰기",
    overwrite_text: "기존 시나리오를 덮어쓰고 처음부터 시작하시겠습니까?",
    race_select_label: "시작 종족 선택",
    race_select_tooltip: "시나리오를 시작할 종족을 선택합니다. 종족은 시나리오 진행 중간에도 변경할 수 있습니다.",
    race_terran: "테란",
    race_zerg: "저그",
    race_protoss: "프로토스",
    mission_count_label: "미션 개수를 선택해 주세요.",
    mission_count_tooltip: "시나리오의 엔딩을 보기까지 미션 개수를 선택합니다.",
    bgm_on: "BGM ON",
    bgm_off: "BGM OFF",
    sfx_on: "효과음 ON",
    sfx_off: "효과음 OFF",
    mc_option_n: "{n}개",
    mc_option_inf: "무한",
    mc_hint_n: "{n}개 미션을 모두 달성하면 해당 지역을 정복합니다.",
    mc_hint_inf: "끝없는 치열한 공방전 — 영토 상실 및 반란이 계속 발생합니다.",
    progress_n: "진행도: {done} / {target}",
    progress_inf: "전투: {done}회 · 무한",
    progress_conquered: "정복 완료 ({done} / {target})",
    event_expansion: "영토 확장: [{node}] 확보!",
    event_counterattack: "기습 상실: [{gain}] 확보, 하지만 [{loss}]을(를) 적에게 빼앗겼습니다!",
    event_rebellion: "내부 반란: [{gain}] 확보, 그러나 [{loss}]에서 반란이 일어나 상실했습니다!",
    event_ending: "지역 정복 완료! ({target}개 미션 달성)",
    btn_yes: "예",
    btn_no: "아니오",
    btn_restart: "처음부터",
    settings_title: "환경 설정",
    settings_install: "StarCraft 설치 경로",
    settings_maps: "Maps 폴더",
    settings_replays: "Replays 폴더",
    btn_reset: "기본값",
    btn_cancel: "취소",
    btn_save: "저장",
    info_title: "안내",
    btn_ok: "확인",
    info_community_title: "커뮤니티",
    info_community_text: "추후 GitHub Discussions / Discord 커뮤니티 페이지로 연결될 예정입니다.",
    info_donation_title: "도네이션",
    info_donation_text: "프로젝트 후원을 위한 외부 페이지로 연결될 예정입니다.",
    info_download_title: "유저 시나리오 다운로드",
    info_download_text: "다른 제작자가 만든 시나리오를 내려받는 웹 페이지로 연결될 예정입니다. 다운로드 후 '새로고침'을 누르면 목록에 표시됩니다.",
    toast_exit: "타이틀 화면으로 돌아왔습니다.",
    toast_refreshed: "시나리오 목록을 새로고침했습니다.",
    toast_settings_saved: "환경 설정이 저장되었습니다.",
    toast_settings_save_fail: "서버 저장 실패",
    toast_need_exe: "StarCraftInfinity.exe 로 실행하면 리플레이 자동 분석 및 다음 미션 생성이 작동합니다.",
    toast_analyzing: "LastReplay.rep 분석 및 승리 여부 확인 중...",
    toast_analyze_fail: "리플레이 분석 실패",
    toast_next_done: "다음 미션 생성 완료!",
    toast_server_fail: "로컬 서버 연결 실패"
  },
  en: {
    locale_tag: "enUS",
    splash_sub: "Click to Start",
    menu_scenarios: "Select Scenario",
    menu_exit: "Exit",
    menu_settings: "Settings",
    menu_community: "Community",
    menu_donation: "Donate",
    select_title: "Select Scenario",
    select_download: "Download User Scenarios",
    select_back: "Back [Esc]",
    select_refresh: "Refresh",
    select_play: "Play [Enter]",
    badge_in_progress: "In Progress",
    badge_new: "New",
    kind_generative: "Generative",
    kind_fixed: "Fixed",
    kind_generative_full: "Generative Scenario",
    kind_fixed_full: "Fixed Scenario",
    meta_kind: "Type",
    meta_factions: "Factions",
    meta_factions_val: "{n}",
    meta_heroes: "Heroes",
    meta_heroes_val: "{n}",
    meta_progress: "Progress",
    meta_saved: "Saved",
    meta_unstarted: "New",
    intro_start: "Launch Operation ▶",
    wr_tab_map: "Scenario Map",
    wr_tab_heroes: "Heroes",
    wr_tab_settings: "Scenario Settings",
    wr_settings_title: "Scenario Settings",
    voice_opt_label: "Generate mission briefing voice",
    voice_opt_tooltip: "Controls whether voice audio is generated alongside in-game briefing text. Enabling this increases mission generation time.",
    toast_reset_done: "Previous save/mission files deleted. Starting fresh.",
    wr_back: "← Scenarios",
    flashpoint_label: "Flashpoint",
    insp_status: "Status",
    insp_threat: "Threat",
    insp_terrain: "Terrain",
    mission_banner_title: "Mission Generated.",
    how_to_play_label: "How to Play",
    how_to_play_tip: "Launch StarCraft, go to Single Player > Brood War > Play Custom, open {folder}, and select {file}.",
    mission_banner_default: "After winning the game, click 'Update Battlefield' below.",
    mission_banner_created: "After winning the game, click 'Update Battlefield' below.",
    clock_prefix: " · Start: {clock}",
    btn_update_battlefield: "Update Battlefield",
    btn_debug_win: "Win This Game (Debug)",
    btn_next_mission: "Generate Next Mission",
    stat_kills: "Total Kills",
    hero_kia_label: "Evacuated",
    hero_evac_note: "Heroes never die. If a hero takes fatal damage, they are evacuated to the rear for the rest of that mission and return in the next mission.",
    insp_battlefront: "Battlefront",
    bf_interior_cleanup: "Interior Remnant Cleanup",
    bf_border_clash: "Border Clash",
    bf_three_way: "3-Way Junction",
    toast_battlefield_updated: "Battlefield updated! Click 'Generate Next Mission'.",
    toast_generating: "Generating {race} mission...",
    heroes_title: "Heroes",
    heroes_count: "{n}",
    stat_hp: "HP",
    stat_armor: "Armor",
    stat_damage: "Damage",
    continue_title: "Scenario In Progress",
    continue_text: "You have saved progress for this scenario. Would you like to continue?",
    overwrite_title: "Overwrite Scenario",
    overwrite_text: "Overwrite the existing scenario progress and start from the beginning?",
    race_select_label: "Select Starting Race",
    race_select_tooltip: "Choose the race to start the scenario with. You can change your race later during the campaign.",
    race_terran: "Terran",
    race_zerg: "Zerg",
    race_protoss: "Protoss",
    mission_count_label: "Select number of missions.",
    mission_count_tooltip: "Select how many missions to complete before reaching the scenario ending.",
    bgm_on: "BGM ON",
    bgm_off: "BGM OFF",
    sfx_on: "SFX ON",
    sfx_off: "SFX OFF",
    mc_option_n: "{n} Missions",
    mc_option_inf: "Infinite",
    mc_hint_n: "Complete all {n} missions to conquer this region.",
    mc_hint_inf: "Endless fierce war — territories can be lost to attacks or rebellions.",
    progress_n: "Progress: {done} / {target}",
    progress_inf: "Battles: {done} · Infinite",
    progress_conquered: "Conquered ({done} / {target})",
    event_expansion: "Expanded: Captured [{node}]!",
    event_counterattack: "Counterattack: Captured [{gain}], but lost [{loss}] to rivals!",
    event_rebellion: "Rebellion: Captured [{gain}], but [{loss}] rebelled and was lost!",
    event_ending: "Region Conquered! ({target} missions completed)",
    btn_yes: "Yes",
    btn_no: "No",
    btn_restart: "Restart",
    settings_title: "Settings",
    settings_install: "StarCraft Install Path",
    settings_maps: "Maps Folder",
    settings_replays: "Replays Folder",
    btn_reset: "Reset",
    btn_cancel: "Cancel",
    btn_save: "Save",
    info_title: "Notice",
    btn_ok: "OK",
    info_community_title: "Community",
    info_community_text: "Will link to the GitHub Discussions / Discord community page.",
    info_donation_title: "Donate",
    info_donation_text: "Will link to an external page to support the project.",
    info_download_title: "Download User Scenarios",
    info_download_text: "Will open a web page to download community scenarios. Click 'Refresh' after downloading to see them in the list.",
    toast_exit: "Returned to title screen.",
    toast_refreshed: "Scenario list refreshed.",
    toast_settings_saved: "Settings saved.",
    toast_settings_save_fail: "Failed to save to server",
    toast_need_exe: "Launch via StarCraftInfinity.exe to enable replay analysis and automatic mission generation.",
    toast_analyzing: "Analyzing LastReplay.rep and verifying victory...",
    toast_analyze_fail: "Replay analysis failed",
    toast_next_done: "Next mission generated!",
    toast_server_fail: "Failed to connect to local server"
  }
};

function loadLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch {}
  return "ko";
}

let currentLang = loadLang();

function t(key, vars) {
  let str = (I18N[currentLang] && I18N[currentLang][key]) || I18N.ko[key] || key;
  if (vars) {
    Object.entries(vars).forEach(([k, v]) => {
      str = str.replaceAll(`{${k}}`, v);
    });
  }
  return str;
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "ko";
  try { localStorage.setItem(LANG_KEY, currentLang); } catch {}
  document.documentElement.lang = currentLang;

  document.querySelectorAll(".lang-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.lang === currentLang);
  });

  document.querySelectorAll("[data-i18n]").forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });

  const ver = document.getElementById("menuVersion");
  if (ver) ver.textContent = `v0.1 · StarCraft Infinity | ${t("locale_tag")}`;
  if (typeof updateSoundToggleUi === "function") updateSoundToggleUi();

  if (activeScreen === "select") renderScenarioSelect();
  else if (activeScreen === "intro") {
    renderRacePicker(getScenario());
    renderMissionCountSelect(getScenario());
  }
  else if (activeScreen === "warroom") renderWarRoom(getScenario());
}

function renderRacePicker(sc) {
  document.querySelectorAll("#racePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const fac = (sc.factions || []).find(f => String(f.race).toLowerCase() === r.toLowerCase());
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = fac ? fac.name : getRaceLabel(r);
    if (subEl) subEl.textContent = getRaceLabel(r);
    btn.classList.toggle("active", r === selectedIntroRace);
  });
}

// --- SOUND ENGINE (Separate BGM & SFX Toggles + Custom menu_bgm.mp3 / Synth Fallback) ---
const BGM_KEY = "sc_infinity_bgm_v1";
const SFX_KEY = "sc_infinity_sfx_v1";

let bgmEnabled = (() => {
  try {
    const v = localStorage.getItem(BGM_KEY);
    return v === null ? true : v === "true";
  } catch { return true; }
})();

let sfxEnabled = (() => {
  try {
    const v = localStorage.getItem(SFX_KEY);
    return v === null ? true : v === "true";
  } catch { return true; }
})();

let audioCtx = null;
let bgmGain = null;
let bgmOscs = [];
let bgmAudioEl = null;
let bgmStarted = false;

function ensureAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function runWithAudioCtx(fn) {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().then(() => {
      try { fn(ctx); } catch {}
    }).catch(() => {});
  } else {
    try { fn(ctx); } catch {}
  }
}

let lastHoverSfxMs = 0;
function playUiHover() {
  if (!sfxEnabled) return;
  const nowMs = performance.now();
  if (nowMs - lastHoverSfxMs < 50) return;
  lastHoverSfxMs = nowMs;

  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.022);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  });
}

function triggerClickTransient(ctx, startTime, freq, q, noiseGainAmt, toneStart, toneEnd, dur, toneGainAmt) {
  // Short filtered noise snap (mechanical switch contact)
  const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.2);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;

  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.setValueAtTime(freq, startTime);
  bp.Q.setValueAtTime(q, startTime);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(noiseGainAmt, startTime);
  ng.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

  noise.connect(bp);
  bp.connect(ng);
  ng.connect(ctx.destination);
  noise.start(startTime);
  noise.stop(startTime + dur + 0.004);

  // Tight crisp resonant body tick
  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = "square";
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(freq * 0.85, startTime);
  osc.frequency.setValueAtTime(toneStart, startTime);
  osc.frequency.exponentialRampToValueAtTime(toneEnd, startTime + dur * 1.1);
  og.gain.setValueAtTime(toneGainAmt, startTime);
  og.gain.exponentialRampToValueAtTime(0.001, startTime + dur * 1.15);
  osc.connect(lp);
  lp.connect(og);
  og.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + dur * 1.2 + 0.004);
}

function playUiClick(isPrimary = false) {
  if (!sfxEnabled) return;
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const scale = isPrimary ? 1.12 : 0.92;
    // Double-transient mechanical switch click: "딸" (0ms) + "깍" (20ms)
    triggerClickTransient(ctx, now, 3400, 1.8, 0.52 * scale, 1650, 740, 0.009, 0.18 * scale);
    triggerClickTransient(ctx, now + 0.02, 2050, 1.5, 0.44 * scale, 780, 310, 0.013, 0.2 * scale);
  });
}

function updateHowToPlayTooltip(folder, file) {
  const el = document.getElementById("howToPlayTooltip");
  if (!el) return;
  el.textContent = t("how_to_play_tip", {
    folder: folder || "TarosIV_Campaign",
    file: file || "EP01_M01_Terran_Landing.scx"
  });
}

function startSynthDrone() {
  const ctx = ensureAudioCtx();
  if (!ctx || bgmOscs.length > 0) return;

  bgmGain = ctx.createGain();
  bgmGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  bgmGain.gain.exponentialRampToValueAtTime(0.032, ctx.currentTime + 1.8);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(240, ctx.currentTime);

  const freqs = [55, 82.41, 110.2];
  bgmOscs = freqs.map((f, i) => {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(f, ctx.currentTime);
    osc.detune.setValueAtTime((i - 1) * 6, ctx.currentTime);
    osc.connect(filter);
    osc.start();
    return osc;
  });

  filter.connect(bgmGain);
  bgmGain.connect(ctx.destination);
}

function stopSynthDrone() {
  if (!audioCtx || bgmOscs.length === 0) return;
  try {
    if (bgmGain) bgmGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.25);
    const old = bgmOscs;
    bgmOscs = [];
    setTimeout(() => old.forEach(o => { try { o.stop(); o.disconnect(); } catch {} }), 350);
  } catch {}
}

function ensureBgm() {
  if (!bgmEnabled) {
    if (bgmAudioEl) bgmAudioEl.pause();
    stopSynthDrone();
    return;
  }
  if (!bgmStarted) {
    bgmStarted = true;
    bgmAudioEl = new Audio("assets/audio/menu_bgm.mp3");
    bgmAudioEl.loop = true;
    bgmAudioEl.volume = 0.28;
    bgmAudioEl.play().catch(() => {
      bgmAudioEl = null;
      if (bgmEnabled) startSynthDrone();
    });
    return;
  }
  if (bgmAudioEl) bgmAudioEl.play().catch(() => {});
  else startSynthDrone();
}

function updateSoundToggleUi() {
  const bBtn = document.getElementById("btnBgmToggle");
  const bLbl = document.getElementById("bgmToggleLabel");
  if (bBtn) bBtn.classList.toggle("off", !bgmEnabled);
  if (bLbl) bLbl.textContent = bgmEnabled ? t("bgm_on") : t("bgm_off");

  const sBtn = document.getElementById("btnSfxToggle");
  const sLbl = document.getElementById("sfxToggleLabel");
  if (sBtn) sBtn.classList.toggle("off", !sfxEnabled);
  if (sLbl) sLbl.textContent = sfxEnabled ? t("sfx_on") : t("sfx_off");
}

// Tracks campaign mission target & completed count per scenario
const CAMPAIGN_CFG_KEY = "sc_infinity_campaign_cfg_v1";

function loadCampaignCfgMap() {
  try {
    const raw = localStorage.getItem(CAMPAIGN_CFG_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveCampaignCfgMap(map) {
  try {
    localStorage.setItem(CAMPAIGN_CFG_KEY, JSON.stringify(map));
  } catch {}
}

let campaignCfgMap = loadCampaignCfgMap();

function getScenarioCfg(sc) {
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = campaignCfgMap[sc.id];
  if (cur) return { limit: String(cur.limit || opts[0]), completed: cur.completed || 0, enableVoice: !!cur.enableVoice };
  return { limit: String(opts[0]), completed: 0, enableVoice: false };
}

function formatMissionOption(val) {
  return val === "infinite" ? t("mc_option_inf") : t("mc_option_n", { n: val });
}

function updateMissionCountHint(val) {
  const el = document.getElementById("missionCountHint");
  if (!el) return;
  if (val === "infinite") {
    el.textContent = t("mc_hint_inf");
    el.style.display = "";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function renderMissionCountSelect(sc) {
  const sel = document.getElementById("missionCountSelect");
  if (!sel) return;
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = getScenarioCfg(sc).limit;
  sel.innerHTML = opts.map(v => {
    const sv = String(v);
    return `<option value="${sv}" ${sv === String(cur) ? "selected" : ""}>${formatMissionOption(v)}</option>`;
  }).join("");
  updateMissionCountHint(sel.value);
}

const INFINITE_SECTOR_SIZE = 20;

function renderMissionProgress(sc) {
  const el = document.getElementById("wrMissionProgress");
  if (!el) return;
  const cfg = getScenarioCfg(sc);
  const done = cfg.completed || 0;
  if (cfg.limit === "infinite") {
    const sector = Math.floor(done / INFINITE_SECTOR_SIZE) + 1;
    const inSector = done % INFINITE_SECTOR_SIZE;
    el.textContent = `전장 #${sector} · ${inSector} / ${INFINITE_SECTOR_SIZE} (누적 ${done}승)`;
  } else {
    const target = Number(cfg.limit) || 10;
    el.textContent = done >= target
      ? t("progress_conquered", { done, target })
      : t("progress_n", { done, target });
  }
}

// Snapshot initial scenario maps so "처음부터" resets territory & nodes completely
const INITIAL_SCENARIO_SNAPSHOTS = {};
(window.SCENARIOS || []).forEach(sc => {
  INITIAL_SCENARIO_SNAPSHOTS[sc.id] = {
    territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
    nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint }))
  };
});

function resetScenarioMapData(sc) {
  const snap = INITIAL_SCENARIO_SNAPSHOTS[sc.id];
  if (!snap) return;
  if (snap.territoryMap) sc.territoryMap = JSON.parse(JSON.stringify(snap.territoryMap));
  (sc.nodes || []).forEach(n => {
    const sn = snap.nodes.find(x => x.id === n.id);
    if (sn) {
      n.owner = sn.owner;
      n.flashpoint = sn.flashpoint;
      delete n.lossReason;
    }
  });
  liveActiveHero = null;
  liveFallenHeroes = [];
  liveCampaignPhase = "ready_to_play";
  selectedNodeId = null;
}

function getPlayerFactionId(sc) {
  const race = getScenarioCfg(sc).race || raceMap[sc.id] || "Terran";
  const matched = (sc.factions || []).find(f => String(f.race).toLowerCase() === String(race).toLowerCase());
  return matched ? matched.id : sc.playerFactionId;
}

function getBorderCityPool(sc, factionId) {
  const adj = {};
  (sc.nodes || []).forEach(n => { adj[n.id] = new Set(); });
  (sc.routes || []).forEach(([a, b]) => {
    if (adj[a]) adj[a].add(b);
    if (adj[b]) adj[b].add(a);
  });
  const borderCandidates = (sc.nodes || []).filter(n => {
    if (n.owner === factionId) return false;
    const neighbors = adj[n.id] ? Array.from(adj[n.id]) : [];
    return neighbors.some(nid => {
      const nb = sc.nodes.find(x => x.id === nid);
      return nb && nb.owner === factionId;
    });
  });
  return borderCandidates.length > 0
    ? borderCandidates
    : (sc.nodes || []).filter(n => n.owner !== factionId);
}

function pickRandomBorderCity(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const pool = getBorderCityPool(sc, playerFaction);
  sc.nodes.forEach(n => { n.flashpoint = false; });
  if (pool.length === 0) return null;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  chosen.flashpoint = true;
  selectedNodeId = chosen.id;
  return chosen;
}

function getInteriorEnemyCities(sc, factionId) {
  const borderIds = new Set(getBorderCityPool(sc, factionId).map(n => n.id));
  return (sc.nodes || []).filter(n => n.owner !== factionId && !borderIds.has(n.id));
}

function getSelectableNodeIds(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const cfg = getScenarioCfg(sc);
  const completed = cfg.completed || 0;
  const pool = getBorderCityPool(sc, playerFaction);

  // During gameplay ("ready_to_play"), lock selection to the single active mission city!
  if (!(liveCampaignPhase === "needs_next_mission" && completed >= 1)) {
    const active = (sc.nodes || []).find(n => (n.id === selectedNodeId || n.flashpoint) && n.owner !== playerFaction) || pool[0];
    return active ? new Set([active.id]) : new Set();
  }

  // Right after "전장 상황 업데이트": up to 4 selectable frontier cities (reserve 1 slot for deep-strike if active!)
  const deep = (sc.nodes || []).find(n => n.isDeepStrike && n.owner !== playerFaction);
  const preferred = pool.filter(n => n.id === selectedNodeId || n.flashpoint);
  const others = pool.filter(n => n.id !== selectedNodeId && !n.flashpoint);
  const ordered = [...preferred, ...others];

  const maxNormal = deep ? 3 : 4;
  const chosen = ordered.slice(0, maxNormal).map(n => n.id);
  if (deep && !chosen.includes(deep.id)) chosen.push(deep.id);
  return new Set(chosen);
}

function applyTerritoryShift(sc, serverEvent, isEnding = false, completedCount = null, targetLimit = null) {
  const playerFaction = getPlayerFactionId(sc);
  const playerFactionObj = getFaction(sc, playerFaction);
  const playerRace = String(playerFactionObj?.race || "").toLowerCase();
  const rivalFactions = sc.factions.filter(f => f.id !== playerFaction);

  const rebuildPolygons = () => {
    if (!sc.territoryMap) return;
    // Group cities by regionId (supporting 1 or 2 cities per region!)
    const regionCities = {};
    (sc.nodes || []).forEach(n => {
      const rid = n.regionId || n.id;
      if (!regionCities[rid]) regionCities[rid] = [];
      regionCities[rid].push(n);
    });
    const pickRegionOwner = (cities) => {
      // Majority owner wins; ties keep non-player until ALL cities in the region fall!
      const counts = {};
      cities.forEach(c => { counts[c.owner] = (counts[c.owner] || 0) + 1; });
      const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      if (entries.length > 1 && entries[0][1] === entries[1][1]) {
        const nonPlayer = entries.find(([fid]) => fid !== playerFaction);
        return nonPlayer ? nonPlayer[0] : entries[0][0];
      }
      return entries[0][0];
    };

    const geoFeats = sc.mapBackdrop?.geoKey && window.MAP_GEOJSON ? window.MAP_GEOJSON[sc.mapBackdrop.geoKey] : null;
    if (geoFeats) {
      geoFeats.forEach(feat => {
        if (regionCities[feat.id]) {
          sc.territoryMap[feat.id] = pickRegionOwner(regionCities[feat.id]);
          return;
        }
        const ring = feat.geometry?.type === "MultiPolygon" ? feat.geometry.coordinates[0]?.[0] : feat.geometry?.coordinates?.[0];
        if (!ring || !ring.length) return;
        let sx = 0, sy = 0;
        ring.forEach(p => { sx += p[0]; sy += p[1]; });
        const cx = sx / ring.length, cy = sy / ring.length;
        let nearest = null, bestDist = Infinity;
        (sc.nodes || []).forEach(n => {
          if (typeof n.lon !== "number" || typeof n.lat !== "number") return;
          const d = Math.hypot(cx - n.lon, cy - n.lat);
          if (d < bestDist) { bestDist = d; nearest = n; }
        });
        if (nearest) sc.territoryMap[feat.id] = nearest.owner;
      });
    } else {
      Object.keys(regionCities).forEach(rid => {
        sc.territoryMap[rid] = pickRegionOwner(regionCities[rid]);
      });
    }
  };

  // Full unification when reaching the final mission of a finite campaign!
  if (isEnding) {
    (sc.nodes || []).forEach(n => {
      n.owner = playerFaction;
      n.flashpoint = false;
      delete n.lossReason;
      delete n.isDeepStrike;
      delete n.deepStrikeKind;
    });
    if (sc.territoryMap) {
      Object.keys(sc.territoryMap).forEach(rid => { sc.territoryMap[rid] = playerFaction; });
    }
    return "전 지역을 통일했습니다!";
  }

  const fp = sc.nodes.find(n => n.id === selectedNodeId && n.owner !== playerFaction)
    || sc.nodes.find(n => n.flashpoint && n.owner !== playerFaction)
    || sc.nodes.find(n => n.owner !== playerFaction);
  if (!fp) return null;

  const wasDeepStrike = !!fp.isDeepStrike;
  // Clear previous deep-strike flags across map
  (sc.nodes || []).forEach(n => {
    delete n.isDeepStrike;
    delete n.deepStrikeKind;
  });

  // Never unify the entire map BEFORE the final mission of a finite campaign!
  const currentEnemyCount = sc.nodes.filter(n => n.owner !== playerFaction).length;
  const isFinite = typeof targetLimit === "number" && targetLimit > 0;
  const canCaptureFinalCity = !isFinite || currentEnemyCount > 1;

  if (wasDeepStrike) {
    // Airborne/amphibious raid: only ~30% chance to actually hold & capture the interior city!
    if (canCaptureFinalCity && Math.random() < 0.30) {
      fp.owner = playerFaction;
      delete fp.lossReason;
    }
  } else if (canCaptureFinalCity) {
    fp.owner = playerFaction;
    delete fp.lossReason;
  }
  fp.flashpoint = false;

  // Push-pull event: low probability (~5% total: 3% enemy recapture, 2% same-race rebellion, 95% clean expansion)
  const eventType = serverEvent || (() => {
    const r = Math.random();
    if (r < 0.03) return "counterattack";
    if (r < 0.05) return "rebellion";
    return "expansion";
  })();

  if ((eventType === "counterattack" || eventType === "rebellion") && rivalFactions.length > 0) {
    const playerNodes = sc.nodes.filter(n => n.owner === playerFaction && n.id !== fp.id);
    if (playerNodes.length > 1) {
      const lost = playerNodes[Math.floor(Math.random() * playerNodes.length)];
      const rival = rivalFactions[Math.floor(Math.random() * rivalFactions.length)];
      const isSameRace = String(rival.race || "").toLowerCase() === playerRace;
      lost.owner = rival.id;
      // Same race = "반란", different race = "탈환"
      lost.lossReason = isSameRace
        ? `${rival.name}의 반란이 일어나 상실했습니다. 다시 제압해야 합니다.`
        : `${rival.name}의 기습으로 탈환당했습니다. 다시 확보해야 합니다.`;
    }
  }

  // General Bell-Curve War Momentum Expansion Rule:
  // - M1 & 초반 (p < 0.35): slow, 1 city/region per win (balanced deadlock)
  // - 중반 (0.35 <= p < 0.58): weight 2 (cracks appear, neighboring area starts flipping)
  // - 클라이맥스 결전 (0.58 <= p < 0.80, e.g. M7-M8 of 10): weight 4 (winning the hardest battle sweeps a huge swath!)
  // - 마무리 잔당 소탕 (p >= 0.80, e.g. M9-M10 of 10): weight 1 (clean up remaining pockets)
  // HARD INVARIANT: while !isEnding, NEVER let remaining enemy cities drop below 1!
  if (typeof targetLimit === "number" && targetLimit > 0 && typeof completedCount === "number") {
    const remainingMissions = Math.max(0, targetLimit - completedCount);
    const getWeight = (m) => {
      if (m <= 1) return 1;
      const p = targetLimit <= 2 ? 1.0 : Math.min(1, Math.max(0, (m - 2) / (targetLimit - 2)));
      if (p < 0.35) return 1;
      if (p < 0.58) return 2;
      if (p < 0.80) return 4;
      return 1;
    };

    const myWeight = getWeight(completedCount);
    let futureWeightSum = 0;
    for (let m = completedCount + 1; m <= targetLimit; m++) futureWeightSum += getWeight(m);
    const enemyNow = sc.nodes.filter(n => n.owner !== playerFaction);

    if (remainingMissions >= 1 && enemyNow.length > 1) {
      // Total desired captures this turn = floor(enemyBeforeThisWin * myWeight / (myWeight + futureWeightSum))
      // Since fp was ALREADY captured (or attempted), calculate extra cities to flip.
      const totalDenom = Math.max(1, myWeight + futureWeightSum);
      const desiredTotal = Math.max(1, Math.round((enemyNow.length + 1) * (myWeight / totalDenom)));
      let extraToCapture = Math.max(0, desiredTotal - 1);

      // Early game (weight 1 & p < 0.35): strictly 0 extra captures (1 city = 1 region) unless we have huge surplus
      if (myWeight === 1 && completedCount <= Math.ceil(targetLimit * 0.4)) {
        extraToCapture = 0;
      }

      // Hard clamp: leave at least 1 enemy city alive until the final mission (and at most enemyNow.length - 1)!
      extraToCapture = Math.min(extraToCapture, Math.max(0, enemyNow.length - 1));

      while (extraToCapture > 0) {
        const remainingEnemies = sc.nodes.filter(n => n.owner !== playerFaction);
        if (remainingEnemies.length <= 1) break;
        const borderPool = getBorderCityPool(sc, playerFaction);
        borderPool.sort((a, b) =>
          Math.hypot((a.lon || 0) - (fp.lon || 0), (a.lat || 0) - (fp.lat || 0)) -
          Math.hypot((b.lon || 0) - (fp.lon || 0), (b.lat || 0) - (fp.lat || 0))
        );
        const extra = borderPool[0];
        if (!extra) break;
        extra.owner = playerFaction;
        extra.flashpoint = false;
        delete extra.lossReason;
        extraToCapture--;
      }
    }
  }

  // Independent AI-vs-AI war (~10% chance): two rival factions fight each other and swap a border city!
  if (rivalFactions.length >= 2 && Math.random() < 0.10) {
    const rivalPairs = [];
    (sc.routes || []).forEach(([a, b]) => {
      const na = sc.nodes.find(x => x.id === a);
      const nb = sc.nodes.find(x => x.id === b);
      if (!na || !nb) return;
      if (na.owner !== playerFaction && nb.owner !== playerFaction && na.owner !== nb.owner) {
        rivalPairs.push([na, nb]);
      }
    });
    if (rivalPairs.length > 0) {
      const [cA, cB] = rivalPairs[Math.floor(Math.random() * rivalPairs.length)];
      const [winner, loser] = Math.random() < 0.5 ? [cA, cB] : [cB, cA];
      const winFac = getFaction(sc, winner.owner);
      const loseFac = getFaction(sc, loser.owner);
      loser.owner = winner.owner;
      loser.lossReason = `최근 ${winFac.name}이(가) ${loseFac.name}으로부터 점령했습니다.`;
    }
  }

  rebuildPolygons();

  // Update next selectable frontier cities (randomized pool of up to 2)
  sc.nodes.forEach(n => { n.flashpoint = false; });
  const pool = getBorderCityPool(sc, playerFaction);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const nextFirst = pool[0];
  if (nextFirst) {
    nextFirst.flashpoint = true;
    selectedNodeId = nextFirst.id;
  }

  // ~5% chance: offer a deep-strike airborne / amphibious raid into an interior enemy city!
  const interiorPool = getInteriorEnemyCities(sc, playerFaction);
  if (interiorPool.length > 0 && Math.random() < 0.05) {
    const target = interiorPool[Math.floor(Math.random() * interiorPool.length)];
    target.isDeepStrike = true;
    target.deepStrikeKind = Math.random() < 0.5 ? "특수 침투 · 암살/파괴" : "공수부대 · 상륙작전";
  }

  return "전장 상황이 업데이트되었습니다. 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";
}

// Tracks chosen player race per scenario
const RACE_KEY = "sc_infinity_race_v1";

function loadRaceMap() {
  try {
    const raw = localStorage.getItem(RACE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveRaceMap(map) {
  try {
    localStorage.setItem(RACE_KEY, JSON.stringify(map));
  } catch {}
}

let raceMap = loadRaceMap();

function getRaceIcon(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return "assets/races/terran.png";
  if (r.includes("protoss")) return "assets/races/protoss.png";
  return "assets/races/zerg.png";
}

function getRaceLabel(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return t("race_terran");
  if (r.includes("protoss")) return t("race_protoss");
  return t("race_zerg");
}

function getScenarioRace(sc) {
  if (raceMap[sc.id]) return raceMap[sc.id];
  const pf = sc.factions.find(f => f.id === sc.playerFactionId) || sc.factions[0];
  return pf ? pf.race : "Zerg";
}

let selectedIntroRace = "Zerg";

// Tracks scenarios with existing replay/progress folder (simulated locally via localStorage when offline, synced with /api/state when online)
const PROGRESS_KEY = "sc_infinity_progress_v1";

function loadProgressMap() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  // Default: Taros-IV already has a replay folder/progress to showcase the Continue dialog!
  return { taros_iv: true };
}

function saveProgressMap(map) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {}
}

let progressMap = loadProgressMap();

const getScenario = () => window.SCENARIOS.find(s => s.id === activeScenarioId) || window.SCENARIOS[0];
const getFaction = (sc, id) => sc.factions.find(f => f.id === id) || { name: id, color: "#a49894", race: "-" };

function showScreen(name) {
  activeScreen = name;
  document.querySelectorAll(".screen").forEach(el => {
    el.classList.toggle("active", el.id === `screen-${name}`);
  });
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function showInfo(title, text) {
  document.getElementById("infoTitle").textContent = title;
  document.getElementById("infoText").textContent = text;
  document.getElementById("modalInfo").hidden = false;
}

// --- SCENARIO SELECT ---
function renderScenarioSelect() {
  const list = document.getElementById("scenarioList");
  list.innerHTML = window.SCENARIOS.map(sc => {
    const hasProgress = !!progressMap[sc.id];
    return `
      <button class="scenario-item ${sc.id === activeScenarioId ? "active" : ""}" data-id="${sc.id}">
        <div class="si-top">
          <span>${sc.name}</span>
          <span class="si-badge ${hasProgress ? "" : "draft"}">${hasProgress ? t("badge_in_progress") : t("badge_new")}</span>
        </div>
        <div class="si-sub">${sc.subtitle}</div>
      </button>
    `;
  }).join("");

  list.querySelectorAll(".scenario-item").forEach(btn => {
    btn.addEventListener("click", () => {
      activeScenarioId = btn.dataset.id;
      renderScenarioSelect();
    });
  });

  const sc = getScenario();
  const hasProgress = !!progressMap[sc.id];
  const isFixed = sc.kind === "fixed";
  document.getElementById("scenarioPreview").innerHTML = `
    <div class="prev-arc">${sc.arc}</div>
    <div class="prev-title">${sc.name}</div>
    <p class="prev-desc">${sc.description}</p>
    <div class="prev-meta">
      <div class="prev-chip">
        <div class="k">${t("meta_factions")}</div>
        <div class="v">${t("meta_factions_val", { n: sc.factions.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_heroes")}</div>
        <div class="v">${t("meta_heroes_val", { n: sc.heroes.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_progress")}</div>
        <div class="v" style="color:${hasProgress ? "var(--sc-green)" : "var(--muted)"}">${hasProgress ? t("meta_saved") : t("meta_unstarted")}</div>
      </div>
    </div>
    <div class="prev-kind">${t("meta_kind")}: ${isFixed ? t("kind_fixed_full") : t("kind_generative_full")}</div>
  `;
}

function onSelectPlay() {
  const sc = getScenario();
  if (progressMap[sc.id]) {
    document.getElementById("modalContinue").hidden = false;
  } else {
    openScenarioIntro(sc);
  }
}

function openScenarioIntro(sc) {
  document.getElementById("introArc").textContent = sc.arc;
  document.getElementById("introTitle").textContent = sc.name;
  document.getElementById("introDesc").textContent = sc.description;
  const isFixed = sc.kind === "fixed";
  const raceWrap = document.querySelector(".race-picker-wrap");
  const mcWrap = document.querySelector(".mission-count-wrap");
  if (raceWrap) raceWrap.hidden = isFixed;
  if (mcWrap) mcWrap.hidden = isFixed;
  if (!isFixed) {
    selectedIntroRace = getScenarioRace(sc);
    renderRacePicker(sc);
    renderMissionCountSelect(sc);
    const iv = document.getElementById("chkIntroVoice");
    if (iv) iv.checked = !!getScenarioCfg(sc).enableVoice;
  }
  showScreen("intro");
}

function enterWarRoom() {
  const sc = getScenario();
  const fp = sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  selectedNodeId = fp ? fp.id : null;
  document.getElementById("wrScenarioTitle").textContent = sc.name;
  const pRace = getScenarioRace(sc);
  const raceEl = document.getElementById("wrPlayerRace");
  if (raceEl) {
    raceEl.innerHTML = `<img src="${getRaceIcon(pRace)}" alt="${pRace}" /><span>${getRaceLabel(pRace)}</span>`;
  }
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  renderWarRoom(sc);
  showScreen("warroom");
}

// --- GEOJSON MAP RENDERER ---
function makeProjector(bounds, width = 860, height = 500, pad = 22) {
  const { minLon, maxLon, minLat, maxLat } = bounds;
  const lonSpan = maxLon - minLon;
  const latSpan = maxLat - minLat;
  const scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
  const offX = (width - lonSpan * scale) / 2;
  const offY = (height - latSpan * scale) / 2;
  return (lon, lat) => [offX + (lon - minLon) * scale, offY + (maxLat - lat) * scale];
}

function ringToPath(ring, project) {
  if (!ring || !ring.length) return "";
  let d = "";
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = project(ring[i][0], ring[i][1]);
    d += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  }
  return d + "Z";
}

function geomToPath(geom, project) {
  if (!geom) return "";
  if (geom.type === "Polygon") return geom.coordinates.map(r => ringToPath(r, project)).join(" ");
  if (geom.type === "MultiPolygon") return geom.coordinates.map(p => p.map(r => ringToPath(r, project)).join(" ")).join(" ");
  return "";
}

function renderMap(sc) {
  const svg = document.getElementById("strategicMap");
  const isGeo = sc.mapBackdrop.type === "geojson" && window.MAP_GEOJSON && window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
  const project = isGeo ? makeProjector(sc.mapBackdrop.bounds) : null;

  let backdrop = "";
  if (isGeo) {
    const feats = window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
    const tMap = sc.territoryMap || {};
    backdrop = feats.map(feat => {
      const ownerId = tMap[feat.id];
      const f = ownerId ? getFaction(sc, ownerId) : null;
      const fill = f ? f.color : "#171d27";
      const fillOp = f ? "0.30" : "0.9";
      const stroke = f ? f.color : "#2a313c";
      const strokeOp = f ? "0.55" : "0.9";
      return `<path d="${geomToPath(feat.geometry, project)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-opacity="${strokeOp}" stroke-width="0.9"><title>${feat.name}${f ? " · " + f.name : ""}</title></path>`;
    }).join("");
  }

  const posMap = {};
  sc.nodes.forEach(n => {
    if (isGeo && typeof n.lon === "number" && typeof n.lat === "number") {
      const [x, y] = project(n.lon, n.lat);
      posMap[n.id] = { x, y };
    } else {
      posMap[n.id] = { x: n.x, y: n.y };
    }
  });

  // Dashed route lines removed for cleaner strategic map readability
  const routesSvg = "";

  const playerRace = getScenarioCfg(sc).race || raceMap[sc.id] || "Terran";
  const playerFaction = getFaction(sc, getPlayerFactionId(sc));
  const selectableIds = getSelectableNodeIds(sc);
  if (!selectableIds.has(selectedNodeId)) {
    const firstSel = Array.from(selectableIds)[0];
    if (firstSel) selectedNodeId = firstSel;
  }

  const nodesSvg = sc.nodes.map(n => {
    const p = posMap[n.id];
    const f = getFaction(sc, n.owner);
    const selectable = selectableIds.has(n.id);
    const selected = n.id === selectedNodeId && selectable;
    if (!selectable) {
      // Non-selectable cities render cleanly as small dots with NO cluttering text labels
      return `
        <g class="map-node locked" data-id="${n.id}">
          <title>${n.name} · ${f.name}</title>
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="${f.color}" stroke="#090b10" stroke-width="1.2" />
        </g>
      `;
    }
    const r = selected ? 12.5 : 10.5;
    const iconSize = r * 1.35;
    // Show the attacking/playing race icon inside selectable mission city circles!
    const iconHref = getRaceIcon(playerRace);
    const strokeColor = n.isDeepStrike ? "#38bdf8" : playerFaction.color;
    return `
      <g class="map-node selectable" data-id="${n.id}">
        <circle class="flash-ring" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 5}" fill="none" stroke="${strokeColor}" stroke-width="${selected ? 2.2 : 1.4}" />
        ${selected ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 4}" fill="none" stroke="#ffffff" stroke-width="1.8" />` : ""}
        <circle class="node-core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="rgba(10, 7, 10, 0.92)" stroke="${strokeColor}" stroke-width="2" />
        <image href="${iconHref}" x="${(p.x - iconSize / 2).toFixed(1)}" y="${(p.y - iconSize / 2).toFixed(1)}" width="${iconSize.toFixed(1)}" height="${iconSize.toFixed(1)}" pointer-events="none" />
        <text x="${p.x.toFixed(1)}" y="${(p.y + r + 13).toFixed(1)}" fill="${selected ? '#ffffff' : '#e6e2dc'}" font-size="${selected ? '11.5' : '10.5'}" font-weight="700" text-anchor="middle" style="paint-order:stroke;stroke:#090b10;stroke-width:3px;stroke-linejoin:round;">${n.name}</text>
      </g>
    `;
  }).join("");

  svg.innerHTML = backdrop + routesSvg + nodesSvg;
  svg.querySelectorAll(".map-node.selectable").forEach(el => {
    el.addEventListener("click", () => {
      selectedNodeId = el.dataset.id;
      renderMap(sc);
      renderInspector(sc);
    });
  });

  document.getElementById("mapLegend").innerHTML = sc.factions.map(f =>
    `<span class="legend-item"><img class="legend-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" /><span class="legend-dot" style="background:${f.color}"></span>${f.name}</span>`
  ).join("");

  const fp = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => selectableIds.has(n.id)) || sc.nodes[0];
  document.getElementById("nextLabel").innerHTML = fp ? `${t("flashpoint_label")}: <strong>${fp.name}</strong>` : "";
}

function getNodeBattleContext(sc, node) {
  const playerRace = getScenarioCfg(sc).race || "Terran";
  const playerFaction = (sc.factions || []).find(f => String(f.race).toLowerCase() === playerRace.toLowerCase())
    || getFaction(sc, sc.playerFactionId);
  const playerFacId = playerFaction ? playerFaction.id : sc.playerFactionId;

  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === node.id) adjIds.add(b);
    else if (b === node.id) adjIds.add(a);
  });

  const enemyFacIds = new Set();
  if (node.owner && node.owner !== playerFacId) enemyFacIds.add(node.owner);
  adjIds.forEach(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    if (an && an.owner && an.owner !== playerFacId) enemyFacIds.add(an.owner);
  });

  const enemyRaces = Array.from(enemyFacIds)
    .map(fid => getFaction(sc, fid))
    .filter(Boolean)
    .map(f => f.race);
  const uniqueEnemyRaces = Array.from(new Set(enemyRaces));

  let battleType = "border_clash";
  let labelKey = "bf_border_clash";
  if (node.owner === playerFacId && uniqueEnemyRaces.length === 0) {
    battleType = "interior_cleanup";
    labelKey = "bf_interior_cleanup";
  } else if (uniqueEnemyRaces.length >= 2) {
    battleType = "three_way_junction";
    labelKey = "bf_three_way";
  }
  return {
    battleType,
    label: t(labelKey),
    enemyRace1: uniqueEnemyRaces[0] || "",
    enemyRace2: uniqueEnemyRaces[1] || ""
  };
}

function getCityOwnerBrief(sc, node, faction) {
  const r = String(faction?.race || "").toLowerCase();
  const facName = faction?.name || "적 세력";
  let ownerPrefix = "";
  if (r.includes("terran")) {
    ownerPrefix = `현재 ${facName}의 핵심 자원 거점이자 방어선입니다.`;
  } else if (r.includes("zerg")) {
    ownerPrefix = `현재 ${facName}의 중요한 번식지이자 전선 교두보입니다.`;
  } else {
    ownerPrefix = `현재 ${facName}의 수정 방어 거점이자 전략 요충지입니다.`;
  }
  return node.brief ? `${ownerPrefix} ${node.brief}` : ownerPrefix;
}

function renderInspector(sc) {
  const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  if (!node) return;
  const f = getFaction(sc, node.owner);
  const briefText = getCityOwnerBrief(sc, node, f);
  const lossHtml = node.lossReason ? `<div class="insp-loss-reason">${node.lossReason}</div>` : "";
  const deepHtml = node.isDeepStrike
    ? `<div class="insp-deep-strike"><strong>${node.deepStrikeKind || "공수부대 · 상륙작전"}</strong><br/>적 한복판에 투입되는 특수 작전입니다. 승리 시 목표 달성으로 끝나거나, 드물게 도시를 직접 장악할 수도 있습니다.</div>`
    : "";
  document.getElementById("mapInspector").innerHTML = `
    <div class="insp-title">${node.name}</div>
    <div class="insp-sub-row">
      <img class="insp-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" />
      <div class="insp-sub" style="color:${f.color}">${f.name}</div>
    </div>
    ${deepHtml}
    ${lossHtml}
    <div class="insp-brief">${briefText}</div>
  `;
}

let isDebugMode = false;
let liveActiveHero = null;
let liveFallenHeroes = [];
let liveCampaignPhase = "ready_to_play"; // ready_to_play | needs_next_mission | ending

function getDefaultRaceHero(race) {
  if (race === "Terran") return { id: "terran_hero", name: "사령관 마르쿠스 반", title: "마린 영웅", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 200, armor: 2, damage: 18, kills: 0 };
  if (race === "Protoss") return { id: "protoss_hero", name: "집행관 세라엘", title: "드라군 영웅", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 260, armor: 3, damage: 28, kills: 0 };
  return { id: "zerg_hero", name: "파쇄자 보라크", title: "히드라리스크 영웅", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 220, armor: 2, damage: 22, kills: 0 };
}

function renderHeroes(sc) {
  const playerRace = getScenarioCfg(sc).race || "Terran";
  let active = liveActiveHero && String(liveActiveHero.race).toLowerCase() === playerRace.toLowerCase()
    ? liveActiveHero
    : getDefaultRaceHero(playerRace);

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

  if (liveCampaignPhase === "needs_next_mission") {
    btnUpd.disabled = true;
    btnNext.disabled = false;
    if (btnDbgWin) btnDbgWin.disabled = true;
    if (ctaHead) ctaHead.style.display = "none";
  } else if (liveCampaignPhase === "ending") {
    btnUpd.disabled = true;
    btnNext.disabled = true;
    if (btnDbgWin) btnDbgWin.disabled = true;
    if (ctaHead) ctaHead.style.display = "none";
  } else {
    btnUpd.disabled = false;
    btnNext.disabled = true;
    if (btnDbgWin) btnDbgWin.disabled = false;
    if (ctaHead) ctaHead.style.display = "";
  }
}

function renderWarRoom(sc) {
  renderMap(sc);
  renderInspector(sc);
  renderHeroes(sc);
  renderMissionProgress(sc);
  updateActionButtonsUi();
  const sv = document.getElementById("chkScenarioVoice");
  if (sv) sv.checked = !!getScenarioCfg(sc).enableVoice;
}

// --- LIVE API ---
async function syncState() {
  if (location.protocol === "file:") return;
  try {
    const res = await fetch("/api/state");
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok) {
      isDebugMode = !!data.debug;
      const dbgBadge = document.getElementById("debugModeBadge");
      if (dbgBadge) dbgBadge.hidden = !isDebugMode;
      updateActionButtonsUi();
      if (data.settings) {
        const merged = {
          installDir: data.settings.installDir || DEFAULT_SETTINGS.installDir,
          mapsDir: data.settings.mapsDir || DEFAULT_SETTINGS.mapsDir,
          replaysDir: data.settings.replaysDir || DEFAULT_SETTINGS.replaysDir
        };
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch {}
      }
      if (data.state) {
        if (data.state.activeHero) liveActiveHero = data.state.activeHero;
        if (Array.isArray(data.state.fallenHeroes)) liveFallenHeroes = data.state.fallenHeroes;
        if (data.state.campaignPhase) liveCampaignPhase = data.state.campaignPhase;
        const taros = window.SCENARIOS.find(s => s.id === "taros_iv");
        if (taros && data.state.currentMission?.file) {
          const curFile = data.state.currentMission.file.replace(/^output[\\/]/, "");
          const fp = taros.nodes.find(n => n.flashpoint);
          if (fp) fp.file = curFile;
          updateHowToPlayTooltip(data.settings?.deployFolderName || "TarosIV_Campaign", curFile);
        }
        if (data.lastReplay?.exists) {
          progressMap.taros_iv = true;
          saveProgressMap(progressMap);
        }
      }
    }
  } catch {}
}

async function onDebugWin() {
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnDebugWin");
  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/debug-simulate-win", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast(data.error || t("toast_server_fail"));
      return;
    }
    toast(data.message || "승리 결과가 기록되었습니다. '전장 상황 업데이트'를 눌러주세요.");
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    if (btn) btn.disabled = liveCampaignPhase !== "ready_to_play";
  }
}

async function onUpdateBattlefield() {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);

  if (sc.kind === "fixed") {
    liveCampaignPhase = "needs_next_mission";
    toast("전장 상황이 업데이트되었습니다.");
    renderWarRoom(sc);
    return;
  }
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnUpdateBattlefield");
  if (btn) btn.disabled = true;
  toast(t("toast_analyzing"));
  try {
    const qs = new URLSearchParams({
      outcome: "victory",
      mode: "analyze",
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice)
    });
    const res = await fetch(`/api/complete-mission?${qs.toString()}`, { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast(data.error || t("toast_analyze_fail"));
      return;
    }
    progressMap[activeScenarioId] = true;
    saveProgressMap(progressMap);

    if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
    if (Array.isArray(data.state?.fallenHeroes)) liveFallenHeroes = data.state.fallenHeroes;

    const nextCfg = { ...cfg, completed: (cfg.completed || 0) + 1 };
    campaignCfgMap[activeScenarioId] = nextCfg;
    saveCampaignCfgMap(campaignCfgMap);

    const isInfinite = nextCfg.limit === "infinite";
    const isEnding = !isInfinite && nextCfg.completed >= Number(nextCfg.limit);
    const sectorJustCleared = isInfinite && nextCfg.completed > 0 && (nextCfg.completed % INFINITE_SECTOR_SIZE === 0);
    const numLimit = isInfinite ? INFINITE_SECTOR_SIZE : Number(nextCfg.limit);
    const completedInSector = isInfinite ? (nextCfg.completed % INFINITE_SECTOR_SIZE || INFINITE_SECTOR_SIZE) : nextCfg.completed;

    if (isEnding) {
      liveCampaignPhase = "ending";
      applyTerritoryShift(sc, data.territoryEvent, true, completedInSector, numLimit);
      const endMsg = t("event_ending", { target: nextCfg.limit });
      document.getElementById("missionBannerText").textContent = endMsg;
      showInfo(sc.name, endMsg);
      toast(endMsg);
    } else if (sectorJustCleared) {
      const clearedSector = Math.floor(nextCfg.completed / INFINITE_SECTOR_SIZE);
      const nextSector = clearedSector + 1;
      resetScenarioMapData(sc);
      pickRandomBorderCity(sc);
      liveCampaignPhase = "needs_next_mission";
      const sectorMsg = `전장 #${clearedSector}을 완전히 정복했습니다! 새 전장(#${nextSector})으로 이동합니다. 다음 전장을 선택해 주세요.`;
      document.getElementById("missionBannerText").textContent = sectorMsg;
      showInfo(sc.name, sectorMsg);
      toast(`전장 #${nextSector} 개시!`);
    } else {
      liveCampaignPhase = "needs_next_mission";
      const cleanMsg = applyTerritoryShift(sc, data.territoryEvent, false, completedInSector, numLimit)
        || "전장 상황이 업데이트되었습니다. 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";
      document.getElementById("missionBannerText").textContent = cleanMsg;
      toast("전장 상황이 업데이트되었습니다.");
    }
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    updateActionButtonsUi();
  }
}

async function onNextMission() {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);

  if (sc.kind === "fixed") {
    const missions = sc.missions || [];
    const nextIdx = (cfg.completed || 0) + 1;
    const total = missions.length || Number(cfg.limit) || 1;
    campaignCfgMap[activeScenarioId] = { limit: String(total), completed: nextIdx };
    saveCampaignCfgMap(campaignCfgMap);
    liveCampaignPhase = "ready_to_play";
    const nextMission = missions[nextIdx];
    document.getElementById("missionBannerText").textContent =
      t("mission_banner_created", {
        folder: sc.deployFolder || sc.id,
        file: (nextMission && nextMission.file) || `M${nextIdx + 1}.scx`
      });
    toast(t("toast_next_done"));
    renderWarRoom(sc);
    return;
  }

  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnNextMission");
  btn.disabled = true;
  toast(t("toast_generating", { race: cfg.race || "Terran" }));
  try {
    const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
    const bCtx = node ? getNodeBattleContext(sc, node) : { battleType: "border_clash", enemyRace1: "", enemyRace2: "" };
    const qs = new URLSearchParams({
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice),
      nodeName: node ? node.name : "전선 지역",
      battleType: bCtx.battleType,
      enemyRace1: bCtx.enemyRace1,
      enemyRace2: bCtx.enemyRace2
    });
    const res = await fetch(`/api/generate-next-mission?${qs.toString()}`, { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast(data.error || t("toast_analyze_fail"));
      return;
    }
    liveCampaignPhase = "ready_to_play";
    sc.nodes.forEach(n => { n.flashpoint = (n.id === (node ? node.id : "")); });
    if (node) selectedNodeId = node.id;
    updateHowToPlayTooltip(data.deployFolder || "TarosIV_Campaign", data.fileName || "OK");
    document.getElementById("missionBannerText").textContent = t("mission_banner_created");
    toast("미션이 생성되었습니다.");
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    updateActionButtonsUi();
  }
}

// --- EVENTS ---
document.getElementById("btnBgmToggle").addEventListener("click", e => {
  e.stopPropagation();
  bgmEnabled = !bgmEnabled;
  try { localStorage.setItem(BGM_KEY, String(bgmEnabled)); } catch {}
  updateSoundToggleUi();
  ensureBgm();
  if (sfxEnabled) playUiClick(true);
});

document.getElementById("btnSfxToggle").addEventListener("click", e => {
  e.stopPropagation();
  sfxEnabled = !sfxEnabled;
  try { localStorage.setItem(SFX_KEY, String(sfxEnabled)); } catch {}
  updateSoundToggleUi();
  if (sfxEnabled) playUiClick(true);
});

// StarCraft-style UI click/hover SFX & unlock ambient BGM on first gesture
document.addEventListener("pointerdown", e => {
  if (e.target.closest(".sound-controls")) return;
  if (bgmEnabled) ensureBgm();
  const interactive = e.target.closest("button, .scenario-card, .race-card, .map-node");
  if (interactive) playUiClick(interactive.classList.contains("primary"));
});

let lastHoverTarget = null;
document.addEventListener("pointerover", e => {
  const el = e.target.closest("button, .scenario-card, .race-card, .map-node, .help-tip, .nav-btn, .lang-btn");
  if (el && el !== lastHoverTarget) {
    lastHoverTarget = el;
    playUiHover();
  } else if (!el) {
    lastHoverTarget = null;
  }
});

document.querySelectorAll(".lang-btn").forEach(btn => {
  btn.addEventListener("click", e => {
    e.stopPropagation();
    applyLanguage(btn.dataset.lang);
  });
});

document.getElementById("screen-splash").addEventListener("click", () => showScreen("menu"));

document.getElementById("btnMenuScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});
document.getElementById("btnMenuSettings").addEventListener("click", openSettingsModal);
document.getElementById("btnMenuCommunity").addEventListener("click", () => {
  showInfo(t("info_community_title"), t("info_community_text"));
});
document.getElementById("btnMenuDonation").addEventListener("click", () => {
  showInfo(t("info_donation_title"), t("info_donation_text"));
});
document.getElementById("btnMenuExit").addEventListener("click", () => {
  showScreen("splash");
  toast(t("toast_exit"));
});

// --- SETTINGS (StarCraft install / maps / replays paths) ---
const SETTINGS_KEY = "sc_infinity_settings_v1";
const DEFAULT_SETTINGS = {
  installDir: "C:\\Program Files (x86)\\StarCraft",
  mapsDir: "C:\\Program Files (x86)\\StarCraft\\Maps",
  replaysDir: "C:\\Users\\ds185\\Documents\\StarCraft\\Maps\\Replays"
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

function openSettingsModal() {
  const cfg = loadSettings();
  document.getElementById("cfgInstallDir").value = cfg.installDir;
  document.getElementById("cfgMapsDir").value = cfg.mapsDir;
  document.getElementById("cfgReplaysDir").value = cfg.replaysDir;
  document.getElementById("modalSettings").hidden = false;
}

document.getElementById("cfgInstallDir").addEventListener("input", e => {
  const base = e.target.value.replace(/[\\\/]+$/, "");
  if (base) document.getElementById("cfgMapsDir").value = `${base}\\Maps`;
});

document.getElementById("btnSettingsReset").addEventListener("click", () => {
  document.getElementById("cfgInstallDir").value = DEFAULT_SETTINGS.installDir;
  document.getElementById("cfgMapsDir").value = DEFAULT_SETTINGS.mapsDir;
  document.getElementById("cfgReplaysDir").value = DEFAULT_SETTINGS.replaysDir;
});

document.getElementById("btnSettingsCancel").addEventListener("click", () => {
  document.getElementById("modalSettings").hidden = true;
});

document.getElementById("btnSettingsSave").addEventListener("click", async () => {
  const cfg = {
    installDir: document.getElementById("cfgInstallDir").value.trim() || DEFAULT_SETTINGS.installDir,
    mapsDir: document.getElementById("cfgMapsDir").value.trim() || DEFAULT_SETTINGS.mapsDir,
    replaysDir: document.getElementById("cfgReplaysDir").value.trim() || DEFAULT_SETTINGS.replaysDir
  };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {}
  document.getElementById("modalSettings").hidden = true;
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg)
      });
      const data = await res.json();
      toast(data.ok ? (data.message || t("toast_settings_saved")) : (data.error || t("toast_settings_save_fail")));
      return;
    } catch {}
  }
  toast(t("toast_settings_saved"));
});

document.getElementById("btnSelectBack").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSelectPlay").addEventListener("click", onSelectPlay);
document.getElementById("btnUserDownload").addEventListener("click", () => {
  showInfo(t("info_download_title"), t("info_download_text"));
});
document.getElementById("btnRefreshScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  toast(t("toast_refreshed"));
});

document.getElementById("btnContinueYes").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  enterWarRoom();
});
document.getElementById("btnContinueNo").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
});
document.getElementById("btnContinueRestart").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  document.getElementById("modalOverwriteConfirm").hidden = false;
});
document.getElementById("btnOverwriteNo").addEventListener("click", () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
});
document.getElementById("btnOverwriteYes").addEventListener("click", async () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/reset-campaign", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.ok) {
        toast(data.message || t("toast_reset_done"));
      }
    } catch {}
  }
  delete progressMap[activeScenarioId];
  saveProgressMap(progressMap);
  delete raceMap[activeScenarioId];
  saveRaceMap(raceMap);
  delete campaignCfgMap[activeScenarioId];
  saveCampaignCfgMap(campaignCfgMap);
  resetScenarioMapData(getScenario());
  openScenarioIntro(getScenario());
});

document.getElementById("chkScenarioVoice").addEventListener("change", async e => {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);
  cfg.enableVoice = !!e.target.checked;
  campaignCfgMap[sc.id] = cfg;
  saveCampaignCfgMap(campaignCfgMap);
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/scenario-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enableVoice: cfg.enableVoice })
      });
      const data = await res.json();
      if (res.ok && data.ok) toast(data.message);
    } catch {}
  }
});

document.getElementById("missionCountSelect").addEventListener("change", e => {
  updateMissionCountHint(e.target.value);
});

document.querySelectorAll("#racePicker .race-card").forEach(btn => {
  btn.addEventListener("click", () => {
    selectedIntroRace = btn.dataset.race;
    document.querySelectorAll("#racePicker .race-card").forEach(b => {
      b.classList.toggle("active", b === btn);
    });
  });
});

document.getElementById("btnIntroStart").addEventListener("click", async () => {
  const sc = getScenario();
  const btn = document.getElementById("btnIntroStart");
  const sel = document.getElementById("missionCountSelect");
  const isFixed = sc.kind === "fixed";

  if (isFixed) {
    const missions = sc.missions || [];
    campaignCfgMap[activeScenarioId] = { limit: String(missions.length || 1), completed: 0 };
    saveCampaignCfgMap(campaignCfgMap);
    progressMap[activeScenarioId] = true;
    saveProgressMap(progressMap);
    if (missions[0]?.file) {
      document.getElementById("missionBannerText").textContent =
        t("mission_banner_created", {
          folder: sc.deployFolder || sc.id,
          file: missions[0].file
        });
    }
    enterWarRoom();
    return;
  }

  const limitVal = sel ? sel.value : "10";
  const chkVoice = document.getElementById("chkIntroVoice");
  const enableVoice = !!(chkVoice && chkVoice.checked);

  raceMap[activeScenarioId] = selectedIntroRace;
  saveRaceMap(raceMap);
  campaignCfgMap[activeScenarioId] = { limit: limitVal, completed: 0, enableVoice };
  saveCampaignCfgMap(campaignCfgMap);
  progressMap[activeScenarioId] = true;
  saveProgressMap(progressMap);
  // Pick a random border city adjacent to the chosen race's territory for Mission 1!
  resetScenarioMapData(sc);
  pickRandomBorderCity(sc);

  if (location.protocol !== "file:") {
    btn.disabled = true;
    toast(t("toast_generating", { race: getRaceLabel(selectedIntroRace) }));
    try {
      const res = await fetch("/api/start-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenarioId: activeScenarioId,
          race: selectedIntroRace,
          missionLimit: limitVal,
          enableVoice
        })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        liveCampaignPhase = "ready_to_play";
        if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
        updateHowToPlayTooltip(data.deployFolder || "TarosIV_Campaign", data.fileName);
        document.getElementById("missionBannerText").textContent = t("mission_banner_created");
        toast(data.message || t("toast_next_done"));
      } else {
        showInfo(
          t("info_title"),
          `${data.error || t("toast_server_fail")}\n(HTTP ${res.status})`
        );
        return;
      }
    } catch {
      showInfo(t("info_title"), t("toast_server_fail"));
      return;
    } finally {
      btn.disabled = false;
    }
  }
  enterWarRoom();
});

document.getElementById("btnWrBack").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    activeWrTab = btn.dataset.wrTab;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === `wr-view-${activeWrTab}`));
  });
});

document.getElementById("btnUpdateBattlefield").addEventListener("click", onUpdateBattlefield);
document.getElementById("btnDebugWin").addEventListener("click", onDebugWin);
document.getElementById("btnNextMission").addEventListener("click", onNextMission);
document.getElementById("btnInfoClose").addEventListener("click", () => {
  document.getElementById("modalInfo").hidden = true;
});

// Keyboard shortcuts matching StarCraft menu!
document.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT") return;
  const k = e.key.toLowerCase();
  if (activeScreen === "splash" && (k === "enter" || k === " ")) {
    showScreen("menu");
  } else if (activeScreen === "menu") {
    if (k === "s") { renderScenarioSelect(); showScreen("select"); }
    else if (k === "o") openSettingsModal();
    else if (k === "c") document.getElementById("btnMenuCommunity").click();
    else if (k === "d") document.getElementById("btnMenuDonation").click();
    else if (k === "x") document.getElementById("btnMenuExit").click();
  } else if (activeScreen === "select") {
    if (k === "escape") showScreen("menu");
    else if (k === "enter" && document.getElementById("modalContinue").hidden) onSelectPlay();
  }
});

applyLanguage(currentLang);
updateSoundToggleUi();
syncState();
