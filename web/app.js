// StarCraft Infinity — Complete User Flow Client
// Splash -> Main Menu -> Scenario Select (+ Save Detection Modal) -> Intro -> War Room (Left Sidebar: Map / Heroes)

let activeScreen = "splash";
let activeScenarioId = window.SCENARIOS[0].id;
let activeWrTab = "map";
let selectedNodeId = null;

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
          <span class="si-badge ${hasProgress ? "" : "draft"}">${hasProgress ? "진행 중" : "신규"}</span>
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
  document.getElementById("scenarioPreview").innerHTML = `
    <div class="prev-arc">${sc.arc}</div>
    <div class="prev-title">${sc.name}</div>
    <p class="prev-desc">${sc.description}</p>
    <div class="prev-meta">
      <div class="prev-chip">
        <div class="k">세력 수</div>
        <div class="v">${sc.factions.length}개 세력</div>
      </div>
      <div class="prev-chip">
        <div class="k">영웅 수</div>
        <div class="v">${sc.heroes.length}명</div>
      </div>
      <div class="prev-chip">
        <div class="k">진행 상태</div>
        <div class="v" style="color:${hasProgress ? "var(--sc-green)" : "var(--muted)"}">${hasProgress ? "저장됨" : "미시작"}</div>
      </div>
    </div>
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
  showScreen("intro");
}

function enterWarRoom() {
  const sc = getScenario();
  const fp = sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  selectedNodeId = fp ? fp.id : null;
  document.getElementById("wrScenarioTitle").textContent = sc.name;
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

  const routesSvg = sc.routes.map(([a, b]) => {
    const pa = posMap[a], pb = posMap[b];
    if (!pa || !pb) return "";
    return `<line x1="${pa.x.toFixed(1)}" y1="${pa.y.toFixed(1)}" x2="${pb.x.toFixed(1)}" y2="${pb.y.toFixed(1)}" stroke="rgba(230,226,220,0.32)" stroke-width="1.2" stroke-dasharray="3 3" />`;
  }).join("");

  const nodesSvg = sc.nodes.map(n => {
    const p = posMap[n.id];
    const f = getFaction(sc, n.owner);
    const selected = n.id === selectedNodeId;
    const r = n.flashpoint ? 8.5 : 5.5;
    return `
      <g class="map-node" data-id="${n.id}">
        ${n.flashpoint ? `<circle class="flash-ring" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 5}" fill="none" stroke="${f.color}" stroke-width="2" />` : ""}
        ${selected ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 4}" fill="none" stroke="#ffffff" stroke-width="1.6" />` : ""}
        <circle class="node-core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${f.color}" stroke="#0b0e14" stroke-width="1.5" />
        <text x="${p.x.toFixed(1)}" y="${(p.y + r + 13).toFixed(1)}" fill="${selected ? '#ffffff' : '#e6e2dc'}" font-size="${n.flashpoint ? '11.5' : '10'}" font-weight="${selected || n.flashpoint ? '700' : '500'}" text-anchor="middle" style="paint-order:stroke;stroke:#090b10;stroke-width:3px;stroke-linejoin:round;">${n.name}</text>
      </g>
    `;
  }).join("");

  svg.innerHTML = backdrop + routesSvg + nodesSvg;
  svg.querySelectorAll(".map-node").forEach(el => {
    el.addEventListener("click", () => {
      selectedNodeId = el.dataset.id;
      renderMap(sc);
      renderInspector(sc);
    });
  });

  document.getElementById("mapLegend").innerHTML = sc.factions.map(f =>
    `<span class="legend-item"><span class="legend-dot" style="background:${f.color}"></span>${f.name}</span>`
  ).join("");

  const fp = sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  document.getElementById("nextLabel").innerHTML = fp ? `격전지: <strong>${fp.name}</strong>` : "";
}

function renderInspector(sc) {
  const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  if (!node) return;
  const f = getFaction(sc, node.owner);
  document.getElementById("mapInspector").innerHTML = `
    <div class="insp-title">${node.name}</div>
    <div class="insp-sub" style="color:${f.color}">${f.name}</div>
    <div class="insp-row"><span>상태</span><span>${node.mission}</span></div>
    <div class="insp-row"><span>위협</span><span>${node.strength}</span></div>
    <div class="insp-row"><span>지형</span><span>${node.tileset}</span></div>
  `;
}

function renderHeroes(sc) {
  document.getElementById("heroCount").textContent = `${sc.heroes.length}명`;
  document.getElementById("heroList").innerHTML = sc.heroes.map(h => {
    const isKia = h.status !== "Alive";
    const pct = h.nextXp > 0 ? Math.min(100, Math.round((h.xp / h.nextXp) * 100)) : 0;
    return `
      <div class="hero-card ${isKia ? "kia" : ""}">
        <div class="hero-top">
          <div class="hero-avatar">${h.avatar}</div>
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-role">${h.title}</div>
          </div>
          <span class="tag ${isKia ? "kia" : ""}">${isKia ? "KIA" : "Lv." + h.level}</span>
        </div>
        <div class="stats">
          <div class="stat"><div class="k">HP</div><div class="v">${h.hp}</div></div>
          <div class="stat"><div class="k">방어</div><div class="v">${h.armor}</div></div>
          <div class="stat"><div class="k">공격</div><div class="v">${h.damage || "-"}</div></div>
        </div>
        <div class="xp-meta"><span>XP</span><span>${h.xp} / ${h.nextXp}</span></div>
        <div class="bar"><div style="width:${pct}%"></div></div>
      </div>
    `;
  }).join("");
}

function renderWarRoom(sc) {
  renderMap(sc);
  renderInspector(sc);
  renderHeroes(sc);
}

// --- LIVE API ---
async function syncState() {
  if (location.protocol === "file:") return;
  try {
    const res = await fetch("/api/state");
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok) {
      if (data.settings) {
        const merged = {
          installDir: data.settings.installDir || DEFAULT_SETTINGS.installDir,
          mapsDir: data.settings.mapsDir || DEFAULT_SETTINGS.mapsDir,
          replaysDir: data.settings.replaysDir || DEFAULT_SETTINGS.replaysDir
        };
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch {}
      }
      if (data.state) {
        const taros = window.SCENARIOS.find(s => s.id === "taros_iv");
        if (taros && data.state.currentMission?.file) {
          const fp = taros.nodes.find(n => n.flashpoint);
          if (fp) fp.file = data.state.currentMission.file.replace(/^output[\\/]/, "");
        }
        if (data.lastReplay?.exists) {
          progressMap.taros_iv = true;
          saveProgressMap(progressMap);
        }
      }
    }
  } catch {}
}

async function onNextMission() {
  if (location.protocol === "file:") {
    toast("starcraft_infinity.bat 으로 실행하면 리플레이 자동 분석 및 다음 미션 생성이 작동합니다.");
    return;
  }
  const btn = document.getElementById("btnNextMission");
  btn.disabled = true;
  toast("LastReplay.rep 분석 및 승리 여부 확인 중...");
  try {
    const res = await fetch("/api/complete-mission?outcome=victory", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      toast(data.error || "리플레이 분석 실패");
      return;
    }
    progressMap[activeScenarioId] = true;
    saveProgressMap(progressMap);
    const clockInfo = data.startClock ? ` · 시작: ${data.startClock}` : "";
    document.getElementById("missionBannerText").textContent =
      `미션이 생성되었습니다 (${data.fileName || "완료"}${clockInfo}). 게임에서 승리한 뒤 아래 '다음 미션' 버튼을 클릭해 주세요.`;
    toast(data.message || "다음 미션 생성 완료!");
    renderWarRoom(getScenario());
  } catch {
    toast("로컬 서버 연결 실패");
  } finally {
    btn.disabled = false;
  }
}

// --- EVENTS ---
document.getElementById("screen-splash").addEventListener("click", () => showScreen("menu"));

document.getElementById("btnMenuScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});
document.getElementById("btnMenuSettings").addEventListener("click", openSettingsModal);
document.getElementById("btnMenuCommunity").addEventListener("click", () => {
  showInfo("커뮤니티", "추후 GitHub Discussions / Discord 커뮤니티 페이지로 연결될 예정입니다.");
});
document.getElementById("btnMenuDonation").addEventListener("click", () => {
  showInfo("도네이션", "프로젝트 후원을 위한 외부 페이지로 연결될 예정입니다.");
});
document.getElementById("btnMenuExit").addEventListener("click", () => {
  showScreen("splash");
  toast("타이틀 화면으로 돌아왔습니다.");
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
      toast(data.ok ? (data.message || "서버 환경 설정이 저장되었습니다.") : (data.error || "서버 저장 실패"));
      return;
    } catch {}
  }
  toast("환경 설정이 저장되었습니다.");
});

document.getElementById("btnSelectBack").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSelectPlay").addEventListener("click", onSelectPlay);
document.getElementById("btnUserDownload").addEventListener("click", () => {
  showInfo("유저 시나리오 다운로드", "다른 제작자가 만든 시나리오를 내려받는 웹 페이지로 연결될 예정입니다. 다운로드 후 '새로고침'을 누르면 목록에 표시됩니다.");
});
document.getElementById("btnRefreshScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  toast("시나리오 목록을 새로고침했습니다.");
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
  delete progressMap[activeScenarioId];
  saveProgressMap(progressMap);
  openScenarioIntro(getScenario());
});

document.getElementById("btnIntroStart").addEventListener("click", () => {
  progressMap[activeScenarioId] = true;
  saveProgressMap(progressMap);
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

syncState();
