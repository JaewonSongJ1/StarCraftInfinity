// Screen frame: backdrops, the splash aura, the global help tooltip, showScreen, the about pages,
// toast, modals (busy, info).
// Part of the client split from app.js (T066); all page scripts share one global scope.

function closeSplashLangMenu() {
  const wrap = document.getElementById("splashLangDropdown");
  const menu = document.getElementById("splashLangMenu");
  const trigger = document.getElementById("btnSplashLang");
  if (wrap) wrap.classList.remove("open");
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

// --- DYNAMIC BACKDROP STAGE (Space -> Planet -> Faction Planet Surface) ---
const BG_IMAGES = {
  none: "",
  space: "assets/backgrounds/bg_space.jpg",
  planet: "assets/backgrounds/bg_planet.jpg",
  terran: "assets/backgrounds/bg_terran.jpg",
  zerg: "assets/backgrounds/bg_zerg.jpg",
  protoss: "assets/backgrounds/bg_protoss.jpg"
};

let activeBgKey = "none";
let activeBgSlot = "A";

function getRaceBgKey(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return "terran";
  if (r.includes("protoss")) return "protoss";
  return "zerg";
}

function setBackdrop(bgKey, dimClass = "dim-space") {
  const stage = document.getElementById("backdropStage");
  if (stage) stage.dataset.bg = bgKey || "none";
  const vig = document.getElementById("bgVignette");
  if (vig) vig.className = `bg-vignette ${dimClass}`;

  const layerA = document.getElementById("bgLayerA");
  const layerB = document.getElementById("bgLayerB");
  if (!layerA || !layerB) return;

  if (bgKey === "none" || !BG_IMAGES[bgKey]) {
    activeBgKey = "none";
    layerA.classList.remove("visible");
    layerB.classList.remove("visible");
    return;
  }
  if (activeBgKey === bgKey) return;
  activeBgKey = bgKey;

  const nextSlot = activeBgSlot === "A" ? "B" : "A";
  const nextEl = nextSlot === "A" ? layerA : layerB;
  const prevEl = activeBgSlot === "A" ? layerA : layerB;
  activeBgSlot = nextSlot;

  nextEl.style.backgroundImage = `url("${BG_IMAGES[bgKey]}")`;
  nextEl.classList.toggle("bg-space-boost", bgKey === "space");
  nextEl.classList.remove("visible");
  void nextEl.offsetWidth;
  nextEl.classList.add("visible");
  prevEl.classList.remove("visible");
}

function updateBackdropForScreen(name) {
  if (name === "splash") {
    setBackdrop("none", "dim-space");
  } else if (name === "menu" || name === "about") {
    setBackdrop("space", "dim-space");
  } else if (name === "select") {
    setBackdrop("planet", "dim-planet");
  } else if (name === "intro") {
    setBackdrop(getRaceBgKey(selectedIntroRace), "dim-surface");
  } else if (name === "warroom") {
    const sc = getScenario();
    const pRace = getScenarioRace(sc);
    setBackdrop(getRaceBgKey(pRace), "dim-warroom");
  }
}

// --- BLAZING GREEN & WHITE PLASMA AURA (Opening Splash Canvas) ---
let splashAuraRaf = null;
const splashEmbers = Array.from({ length: 68 }, () => ({
  angle: Math.random() * Math.PI * 2,
  dist: 30 + Math.random() * 260,
  speed: 0.4 + Math.random() * 1.1,
  drift: (Math.random() - 0.5) * 0.015,
  size: 1.2 + Math.random() * 3.0,
  life: Math.random(),
  white: Math.random() > 0.58
}));

function startSplashAura() {
  const canvas = document.getElementById("splashAuraCanvas");
  if (!canvas || splashAuraRaf) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener("resize", resize);
  canvas._resizeFn = resize;

  const render = ts => {
    if (activeScreen !== "splash") {
      stopSplashAura();
      return;
    }
    const tSec = ts * 0.001;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.47;

    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";

    // Layer 1: Wide pulsing emerald-green furnace core behind StarCraft Infinity
    const baseR = Math.min(w, h) * 0.42;
    const pulse = 1 + Math.sin(tSec * 2.6) * 0.06 + Math.sin(tSec * 6.3) * 0.025;
    const gOuter = ctx.createRadialGradient(cx, cy, baseR * 0.04, cx, cy, baseR * 1.25 * pulse);
    gOuter.addColorStop(0, "rgba(255, 255, 255, 0.52)");
    gOuter.addColorStop(0.18, "rgba(180, 255, 195, 0.40)");
    gOuter.addColorStop(0.42, "rgba(62, 245, 96, 0.24)");
    gOuter.addColorStop(0.72, "rgba(16, 140, 48, 0.09)");
    gOuter.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = gOuter;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.25 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Layer 2: Blazing undulating emerald & white plasma tongues
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(tSec * 0.9 + i) * 0.22;
      const flicker = 0.72 + Math.sin(tSec * (3.2 + (i % 4) * 0.7) + i * 1.9) * 0.28;
      const rx = Math.cos(a) * baseR * 0.56 * flicker;
      const ry = Math.sin(a) * baseR * 0.34 * flicker - Math.abs(Math.sin(tSec * 2 + i)) * 22;
      const blobR = baseR * (0.24 + (i % 3) * 0.09) * flicker;

      const gx = cx + rx;
      const gy = cy + ry;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, blobR);
      if (i % 3 === 0) {
        grad.addColorStop(0, "rgba(255, 255, 255, 0.38)");
        grad.addColorStop(0.35, "rgba(165, 255, 185, 0.22)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        grad.addColorStop(0, "rgba(115, 255, 128, 0.32)");
        grad.addColorStop(0.45, "rgba(24, 210, 76, 0.15)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, blobR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 3: Horizontal blazing energy corona flaring behind the title letters
    const flareW = Math.min(w * 0.68, 760) * (0.94 + Math.sin(tSec * 4.5) * 0.06);
    const flareH = 115 * (0.92 + Math.cos(tSec * 5.2) * 0.08);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, flareH / flareW);
    const hGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, flareW * 0.5);
    hGrad.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    hGrad.addColorStop(0.28, "rgba(130, 255, 145, 0.34)");
    hGrad.addColorStop(0.68, "rgba(38, 220, 82, 0.12)");
    hGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.arc(0, 0, flareW * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Layer 4: Rising incandescent green & white plasma sparks/embers
    for (const p of splashEmbers) {
      p.life += 0.008 * p.speed;
      p.angle += p.drift;
      if (p.life >= 1) {
        p.life = 0;
        p.angle = Math.random() * Math.PI * 2;
        p.dist = 24 + Math.random() * 190;
      }
      const spread = p.dist + p.life * 140;
      const ex = cx + Math.cos(p.angle) * spread * 1.45;
      const ey = cy + Math.sin(p.angle) * spread * 0.55 - p.life * 95;
      const alpha = Math.sin(p.life * Math.PI) * 0.85;
      const r = p.size * (1 - p.life * 0.45);

      ctx.fillStyle = p.white
        ? `rgba(245, 255, 248, ${alpha.toFixed(3)})`
        : `rgba(109, 255, 92, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = "source-over";
    splashAuraRaf = requestAnimationFrame(render);
  };
  splashAuraRaf = requestAnimationFrame(render);
}

function stopSplashAura() {
  if (splashAuraRaf) {
    cancelAnimationFrame(splashAuraRaf);
    splashAuraRaf = null;
  }
  const canvas = document.getElementById("splashAuraCanvas");
  if (canvas && canvas._resizeFn) {
    window.removeEventListener("resize", canvas._resizeFn);
    canvas._resizeFn = null;
  }
}

// --- GLOBAL TOP-LAYER HELP TOOLTIP (Never clipped by panels/scrollboxes) ---
let activeHelpTipEl = null;

function positionGlobalTooltip(triggerEl) {
  const tipEl = document.getElementById("globalHelpTooltip");
  if (!tipEl || !triggerEl) return;
  const sourceBox = triggerEl.querySelector(".help-tip-box");
  const text = sourceBox ? sourceBox.textContent.trim() : "";
  if (!text) {
    tipEl.hidden = true;
    return;
  }
  tipEl.textContent = text;
  tipEl.hidden = false;

  const rect = triggerEl.getBoundingClientRect();
  const tw = tipEl.offsetWidth;
  const th = tipEl.offsetHeight;
  const pad = 12;

  let left = rect.left + rect.width / 2 - tw / 2;
  left = Math.max(pad, Math.min(window.innerWidth - tw - pad, left));

  let top = rect.top - th - 10;
  if (top < pad) {
    top = rect.bottom + 10;
  }
  top = Math.max(pad, Math.min(window.innerHeight - th - pad, top));

  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(top)}px`;
}

function hideGlobalTooltip() {
  activeHelpTipEl = null;
  const tipEl = document.getElementById("globalHelpTooltip");
  if (tipEl) tipEl.hidden = true;
}

document.addEventListener("pointerover", e => {
  const tip = e.target.closest(".help-tip");
  if (tip) {
    activeHelpTipEl = tip;
    positionGlobalTooltip(tip);
  }
});

document.addEventListener("pointerout", e => {
  if (!activeHelpTipEl) return;
  const leaving = e.target.closest(".help-tip");
  if (leaving && (!e.relatedTarget || !leaving.contains(e.relatedTarget))) {
    hideGlobalTooltip();
  }
});

document.addEventListener("focusin", e => {
  const tip = e.target.closest(".help-tip");
  if (tip) {
    activeHelpTipEl = tip;
    positionGlobalTooltip(tip);
  }
});

document.addEventListener("focusout", e => {
  if (e.target.closest(".help-tip")) hideGlobalTooltip();
});

window.addEventListener("scroll", hideGlobalTooltip, true);
window.addEventListener("resize", hideGlobalTooltip);

let screenAnimTimer = null;

function activateScreenImmediate(name) {
  hideGlobalTooltip();
  activeScreen = name;
  document.querySelectorAll(".screen").forEach(el => {
    const isTarget = el.id === `screen-${name}`;
    el.classList.toggle("active", isTarget);
    if (!isTarget) {
      el.classList.remove("mech-in", "mech-exiting");
    }
  });
  const langDrop = document.getElementById("splashLangDropdown");
  if (langDrop) langDrop.hidden = name !== "splash";
  if (name !== "splash") closeSplashLangMenu();

  const legalFooter = document.getElementById("globalLegalFooter");
  if (legalFooter) legalFooter.hidden = (name === "warroom");

  const btnTopProfile = document.getElementById("btnTopProfile");
  // Hidden on splash (own sign-in UI) and in the war room (would overlap the inspector panel corner).
  if (btnTopProfile) btnTopProfile.hidden = (name === "splash" || name === "warroom" || location.protocol === "file:");

  if (name === "splash") startSplashAura();
  else stopSplashAura();

  updateBackdropForScreen(name);

  const targetEl = document.getElementById(`screen-${name}`);
  if (targetEl && targetEl.classList.contains("mech-screen")) {
    targetEl.classList.remove("mech-in", "mech-exiting");
    void targetEl.offsetWidth;
    requestAnimationFrame(() => {
      if (activeScreen === name) {
        targetEl.classList.add("mech-in");
        playPanelSlideSfx("in");
      }
    });
  }
}

function showScreen(name) {
  if (screenAnimTimer) {
    clearTimeout(screenAnimTimer);
    screenAnimTimer = null;
  }

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const currentEl = document.getElementById(`screen-${activeScreen}`);

  // Smoothly retract mechanical panels off-screen (zero opacity fade) before switching screens
  if (
    activeScreen !== name &&
    currentEl &&
    currentEl.classList.contains("mech-screen") &&
    currentEl.classList.contains("active") &&
    !reducedMotion
  ) {
    if (currentEl.classList.contains("mech-exiting")) return;
    currentEl.classList.remove("mech-in");
    currentEl.classList.add("mech-exiting");
    playPanelSlideSfx("out");
    screenAnimTimer = setTimeout(() => {
      screenAnimTimer = null;
      activateScreenImmediate(name);
    }, 330);
    return;
  }

  activateScreenImmediate(name);
}

// --- ABOUT / INTRODUCTION (3 Pages) ---
const ABOUT_SLIDES = [
  { img: "assets/about/slide1.jpg", kickerKey: "about_s1_kicker", titleKey: "about_s1_title", descKey: "about_s1_desc" },
  { img: "assets/about/slide2.jpg", kickerKey: "about_s2_kicker", titleKey: "about_s2_title", descKey: "about_s2_desc" },
  { img: "assets/about/slide3.jpg", kickerKey: "about_s3_kicker", titleKey: "about_s3_title", descKey: "about_s3_desc" }
];
let aboutPageIndex = 0;

function renderAboutPage() {
  const total = ABOUT_SLIDES.length;
  aboutPageIndex = Math.max(0, Math.min(total - 1, aboutPageIndex));
  const slide = ABOUT_SLIDES[aboutPageIndex];
  const img = document.getElementById("aboutSlideImg");
  if (img) img.src = slide.img;
  const badge = document.getElementById("aboutPageBadge");
  if (badge) badge.textContent = `${aboutPageIndex + 1} / ${total}`;
  const kicker = document.getElementById("aboutSlideKicker");
  if (kicker) kicker.textContent = t(slide.kickerKey);
  const title = document.getElementById("aboutSlideTitle");
  if (title) title.textContent = t(slide.titleKey);
  const desc = document.getElementById("aboutSlideDesc");
  if (desc) desc.textContent = t(slide.descKey);

  document.querySelectorAll("#aboutDots .about-dot").forEach((dot, i) => {
    dot.classList.toggle("active", i === aboutPageIndex);
    dot.setAttribute("aria-selected", String(i === aboutPageIndex));
  });

  const prevBtn = document.getElementById("btnAboutPrev");
  if (prevBtn) prevBtn.disabled = aboutPageIndex === 0;
  const nextBtn = document.getElementById("btnAboutNext");
  if (nextBtn) nextBtn.textContent = aboutPageIndex === total - 1 ? t("about_done") : t("about_next");
}

function openAboutScreen(page = 0) {
  aboutPageIndex = page;
  renderAboutPage();
  showScreen("about");
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function getFactionModalOrnamentSvg(theme) {
  if (theme === "zerg") {
    // Translucent twisted organic bio-tendrils, creeping chitin thorns & spore veins
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="zTendrilGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#c084fc" stop-opacity="0.72" />
            <stop offset="50%" stop-color="#9333ea" stop-opacity="0.58" />
            <stop offset="100%" stop-color="#e11d48" stop-opacity="0.65" />
          </linearGradient>
          <filter id="zBioGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="b" />
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#zBioGlow)" fill="none" stroke="url(#zTendrilGrad)" stroke-linecap="round">
          <!-- Upper-left twisted creeping vines & chitin horns -->
          <path d="M 38,52 C 12,34 8,10 30,8 C 54,6 68,26 112,24 C 152,22 178,12 222,22" stroke-width="5.5" opacity="0.78" />
          <path d="M 28,96 C 6,72 16,42 44,32 C 62,25 78,34 94,20" stroke-width="3.2" opacity="0.62" />
          <path d="M 16,138 C 4,106 20,84 26,56" stroke-width="2.4" opacity="0.52" />
          <!-- Upper-right twisted creeping vines -->
          <path d="M 482,52 C 508,34 512,10 490,8 C 466,6 452,26 408,24 C 368,22 342,12 298,22" stroke-width="5.5" opacity="0.78" />
          <path d="M 492,96 C 514,72 504,42 476,32 C 458,25 442,34 426,20" stroke-width="3.2" opacity="0.62" />
          <path d="M 504,138 C 516,106 500,84 494,56" stroke-width="2.4" opacity="0.52" />
          <!-- Lower-left creeping roots & thorns -->
          <path d="M 34,264 C 8,284 12,308 38,310 C 66,312 88,292 146,298 C 194,303 218,314 252,300" stroke-width="5" opacity="0.72" />
          <path d="M 22,212 C 6,244 18,268 48,286" stroke-width="2.8" opacity="0.58" />
          <!-- Lower-right creeping roots & thorns -->
          <path d="M 486,264 C 512,284 508,308 482,310 C 454,312 432,292 374,298 C 326,303 302,314 268,300" stroke-width="5" opacity="0.72" />
          <path d="M 498,212 C 514,244 502,268 472,286" stroke-width="2.8" opacity="0.58" />
        </g>
        <!-- Translucent glowing spore nodules -->
        <g fill="#e879f9" opacity="0.65">
          <circle cx="24" cy="24" r="4.5" /><circle cx="496" cy="24" r="4.5" />
          <circle cx="28" cy="296" r="4" /><circle cx="492" cy="296" r="4" />
          <circle cx="14" cy="112" r="2.8" /><circle cx="506" cy="112" r="2.8" />
        </g>
      </svg>
    `;
  }
  if (theme === "terran") {
    // Translucent heavy armored steel corner clamps, bolts, radar ticks & comms antennas
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#60a5fa" stroke-opacity="0.72" stroke-width="2.4">
          <!-- Heavy outer armor corner brackets -->
          <path d="M 14,76 L 14,22 L 32,10 L 118,10" stroke-width="3.2" />
          <path d="M 506,76 L 506,22 L 488,10 L 402,10" stroke-width="3.2" />
          <path d="M 14,244 L 14,298 L 32,310 L 118,310" stroke-width="3.2" />
          <path d="M 506,244 L 506,298 L 488,310 L 402,310" stroke-width="3.2" />
          <!-- Side hydraulic pistons & comms antenna ticks -->
          <line x1="8" y1="118" x2="22" y2="118" stroke="#93c5fd" stroke-width="2" />
          <line x1="8" y1="160" x2="18" y2="160" stroke="#6dff5c" stroke-width="2.4" />
          <line x1="8" y1="202" x2="22" y2="202" stroke="#93c5fd" stroke-width="2" />
          <line x1="512" y1="118" x2="498" y2="118" stroke="#93c5fd" stroke-width="2" />
          <line x1="512" y1="160" x2="502" y2="160" stroke="#6dff5c" stroke-width="2.4" />
          <line x1="512" y1="202" x2="498" y2="202" stroke="#93c5fd" stroke-width="2" />
          <!-- Top tactical range bar -->
          <path d="M 176,10 L 210,10 M 310,10 L 344,10" stroke="#f59e0b" stroke-opacity="0.65" stroke-width="2.5" />
        </g>
        <!-- Translucent steel corner gussets & bolts -->
        <g fill="rgba(59, 130, 246, 0.22)" stroke="rgba(147, 197, 253, 0.65)" stroke-width="1.2">
          <polygon points="14,10 46,10 14,42" />
          <polygon points="506,10 474,10 506,42" />
          <polygon points="14,310 46,310 14,278" />
          <polygon points="506,310 474,310 506,278" />
        </g>
      </svg>
    `;
  }
  if (theme === "protoss") {
    // Translucent golden Khala filigree wings, floating crystal pylons & cyan psionic energy arcs
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="pGoldGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.88" />
            <stop offset="50%" stop-color="#f59e0b" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.65" />
          </linearGradient>
          <filter id="pPsiGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#pPsiGlow)" fill="none" stroke="url(#pGoldGrad)" stroke-linecap="round">
          <!-- Sweeping golden wing filigree top-left & top-right -->
          <path d="M 8,66 L 26,18 L 96,12 L 138,24" stroke-width="3" />
          <path d="M 18,96 L 14,44 L 56,22" stroke-width="1.8" opacity="0.75" />
          <path d="M 512,66 L 494,18 L 424,12 L 382,24" stroke-width="3" />
          <path d="M 502,96 L 506,44 L 464,22" stroke-width="1.8" opacity="0.75" />
          <!-- Bottom sweeping wings -->
          <path d="M 8,254 L 26,302 L 96,308 L 154,296" stroke-width="3" />
          <path d="M 512,254 L 494,302 L 424,308 L 366,296" stroke-width="3" />
          <!-- Cyan psionic energy side arcs -->
          <path d="M 12,118 Q 2,160 12,202" stroke="#38bdf8" stroke-width="2.2" opacity="0.78" />
          <path d="M 508,118 Q 518,160 508,202" stroke="#38bdf8" stroke-width="2.2" opacity="0.78" />
          <!-- Crown apex geometry -->
          <path d="M 218,14 L 260,3 L 302,14" stroke="#fef08a" stroke-width="2.4" opacity="0.88" />
        </g>
        <!-- Translucent floating Khaydarin crystal diamonds at 4 corners -->
        <g fill="rgba(56, 189, 248, 0.58)" stroke="#fef08a" stroke-width="1.2">
          <polygon points="24,14 31,26 24,38 17,26" />
          <polygon points="496,14 503,26 496,38 489,26" />
          <polygon points="24,282 31,294 24,306 17,294" />
          <polygon points="496,282 503,294 496,306 489,294" />
        </g>
      </svg>
    `;
  }
  return "";
}

function showBusyOverlay(title, sub) {
  const ov = document.getElementById("busyOverlay");
  if (!ov) return;
  const titleEl = document.getElementById("busyTitle");
  const subEl = document.getElementById("busySub");
  if (titleEl) titleEl.textContent = title || "연산 중...";
  if (subEl) subEl.textContent = sub || "AI 전황 분석 및 작전 데이터를 처리하고 있습니다. 잠시만 기다려 주세요.";
  ov.hidden = false;
}

function hideBusyOverlay() {
  const ov = document.getElementById("busyOverlay");
  if (ov) ov.hidden = true;
}

function showInfo(title, text, opts = {}) {
  const modalBox = document.getElementById("infoModalBox");
  const ornamentEl = document.getElementById("infoModalOrnament");
  const emblemEl = document.getElementById("infoModalEmblem");
  const bgEl = document.getElementById("infoModalBg");
  const rawTheme = String(opts.theme || "").toLowerCase();
  const theme = (rawTheme === "zerg" || rawTheme === "terran" || rawTheme === "protoss") ? rawTheme : "";
  const rawKind = String(opts.eventKind || "").toLowerCase();
  const eventKind = (rawKind === "arrival" || rawKind === "defeated") ? rawKind : "";

  if (modalBox) {
    modalBox.classList.remove("theme-zerg", "theme-terran", "theme-protoss", "has-event-bg");
    if (theme) modalBox.classList.add(`theme-${theme}`);
  }
  if (bgEl) {
    if (theme && eventKind) {
      bgEl.style.backgroundImage = `url("assets/events/${theme}_${eventKind}.jpg")`;
      bgEl.hidden = false;
      if (modalBox) modalBox.classList.add("has-event-bg");
    } else {
      bgEl.style.backgroundImage = "";
      bgEl.hidden = true;
    }
  }
  if (ornamentEl) {
    ornamentEl.innerHTML = theme ? getFactionModalOrnamentSvg(theme) : "";
  }
  if (emblemEl) {
    if (theme) {
      emblemEl.hidden = false;
      emblemEl.innerHTML = `<img src="${getRaceIcon(theme)}" alt="${theme}" />`;
    } else {
      emblemEl.hidden = true;
      emblemEl.innerHTML = "";
    }
  }

  document.getElementById("infoTitle").textContent = title;
  document.getElementById("infoText").textContent = text;
  document.getElementById("modalInfo").hidden = false;
}
