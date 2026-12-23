// Sound: interface effects, menu music and the synth drone, the sound toggles' state.
// Part of the client split from app.js (T066); all page scripts share one global scope.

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
  if (nowMs - lastHoverSfxMs < 65) return;
  lastHoverSfxMs = nowMs;

  // Matte, dark tactical micro-tick (no high-pitched "뾱" blip)
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const dur = 0.014;
    const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 3.0);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(760, now);
    bp.Q.setValueAtTime(1.4, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.065, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.004);
  });
}

function triggerHeavySwitchTransient(ctx, startTime, filterFreq, noiseGainAmt, subStart, subEnd, dur, subGainAmt) {
  // Damped metallic console contact burst
  const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.8);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(filterFreq, startTime);
  lp.Q.setValueAtTime(0.9, startTime);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(noiseGainAmt, startTime);
  ng.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

  noise.connect(lp);
  lp.connect(ng);
  ng.connect(ctx.destination);
  noise.start(startTime);
  noise.stop(startTime + dur + 0.005);

  // Weighty sub-bass mechanical switch thump (serious armored feel, zero cartoon pitch blip)
  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(subStart, startTime);
  osc.frequency.exponentialRampToValueAtTime(subEnd, startTime + dur * 1.4);
  og.gain.setValueAtTime(subGainAmt, startTime);
  og.gain.exponentialRampToValueAtTime(0.001, startTime + dur * 1.6);
  osc.connect(og);
  og.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + dur * 1.7 + 0.005);
}

function playUiClick(isPrimary = false) {
  if (!sfxEnabled) return;
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const scale = isPrimary ? 1.18 : 0.92;
    // Heavy armored console latch: low metallic clack + deep detent thump
    triggerHeavySwitchTransient(ctx, now, 980, 0.24 * scale, 138, 52, 0.018, 0.26 * scale);
    triggerHeavySwitchTransient(ctx, now + 0.022, 620, 0.16 * scale, 96, 42, 0.022, 0.18 * scale);
  });
}

function playPanelSlideSfx(direction = "in") {
  if (!sfxEnabled) return;
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const dur = direction === "in" ? 0.40 : 0.30;

    // Layer 1: Deep pressurized air / heavy bulkhead rail slide ("슈우웅-")
    const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    // Pink-ish weighted noise for warm, weighty industrial acoustics
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      const pink = (b0 + b1 + b2 + white * 0.1848) * 0.22;
      const env = Math.sin((i / bufSize) * Math.PI);
      data[i] = Math.max(-1, Math.min(1, pink)) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;

    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.Q.setValueAtTime(1.15, now);
    if (direction === "in") {
      lp.frequency.setValueAtTime(175, now);
      lp.frequency.exponentialRampToValueAtTime(540, now + dur * 0.58);
      lp.frequency.exponentialRampToValueAtTime(210, now + dur);
    } else {
      lp.frequency.setValueAtTime(480, now);
      lp.frequency.exponentialRampToValueAtTime(145, now + dur);
    }

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(direction === "in" ? 0.42 : 0.34, now + 0.055);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(lp);
    lp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // Layer 2: Deep low-end hydraulic rail rumble (60Hz ~ 115Hz — weighty, NOT shrill)
    const rumbleOsc = ctx.createOscillator();
    const rumbleFilter = ctx.createBiquadFilter();
    const rumbleGain = ctx.createGain();
    rumbleOsc.type = "triangle";
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.setValueAtTime(220, now);
    if (direction === "in") {
      rumbleOsc.frequency.setValueAtTime(64, now);
      rumbleOsc.frequency.exponentialRampToValueAtTime(112, now + dur * 0.62);
      rumbleOsc.frequency.exponentialRampToValueAtTime(74, now + dur);
    } else {
      rumbleOsc.frequency.setValueAtTime(104, now);
      rumbleOsc.frequency.exponentialRampToValueAtTime(54, now + dur);
    }
    rumbleGain.gain.setValueAtTime(0.001, now);
    rumbleGain.gain.linearRampToValueAtTime(direction === "in" ? 0.16 : 0.12, now + 0.05);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.96);

    rumbleOsc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(ctx.destination);
    rumbleOsc.start(now);
    rumbleOsc.stop(now + dur + 0.02);

    // Layer 3: Heavy steel blast-door docking lock ("텅!") on slide-in completion
    if (direction === "in") {
      const lockTime = now + dur * 0.84;
      triggerHeavySwitchTransient(ctx, lockTime, 520, 0.22, 94, 38, 0.048, 0.30);
    }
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
  const bgmText = bgmEnabled ? t("bgm_on") : t("bgm_off");
  const sfxText = sfxEnabled ? t("sfx_on") : t("sfx_off");

  const bgmBtn = document.getElementById("btnBgmToggle");
  if (bgmBtn) bgmBtn.classList.toggle("off", !bgmEnabled);
  const bgmLbl = document.getElementById("bgmToggleLabel");
  if (bgmLbl) bgmLbl.textContent = bgmText;

  const sfxBtn = document.getElementById("btnSfxToggle");
  if (sfxBtn) sfxBtn.classList.toggle("off", !sfxEnabled);
  const sfxLbl = document.getElementById("sfxToggleLabel");
  if (sfxLbl) sfxLbl.textContent = sfxText;
}
