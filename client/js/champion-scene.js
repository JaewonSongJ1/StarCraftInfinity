// T151 champion scene: one self-contained file for the client (T153).
// Draws the tournament ending in the war room's map box: truss and plain banner, the champion lifting
// the trophy (red-orange suit, silver shoulder pieces, black sleeves and strap, backlit head with no face),
// fountain fireworks along the stage front, the crowd in silhouette, confetti, and a "우승 + 이름" band.
// All drawn here with SVG and CSS: no photo, no logos, no real person's face.
//
// Use:
//   ChampionScene.injectCss();                       // once, adds a <style id="champion-scene-css">
//   el.innerHTML = ChampionScene.html("Zerg", "홍진호");   // race: "Terran" | "Zerg" | "Protoss"
// The box keeps an 860:500 ratio (like #strategicMap) and fills its parent's width.
// prefers-reduced-motion: fireworks, sparks, smoke and confetti stand still.
(function (global) {
  "use strict";
  const RACE = { Terran: { color: "#3b82f6" }, Zerg: { color: "#a855f7" }, Protoss: { color: "#f59e0b" } };
  // HTML text and attribute escaping, shared with tournament.js (tnEsc).
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  const CSS = `
.cs-stage { position: relative; width: 100%; aspect-ratio: 860 / 500; max-height: 76vh; overflow: hidden; border-radius: 4px; background: #000; container-type: size; }
.cs-stage svg.cs-scene { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.cs-confetti { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.cs-confetti i { position: absolute; top: -6%; display: block; border-radius: 1px; opacity: 0.95; animation: csFall linear infinite; }
@keyframes csFall { 0% { transform: translate3d(0, 0, 0) rotate(0deg); } 100% { transform: translate3d(var(--dx, 20px), 118cqh, 0) rotate(var(--rot, 540deg)); } }
@media (prefers-reduced-motion: reduce) { .cs-confetti i { animation: none; } }
.cs-lower-third { position: absolute; left: 5%; bottom: 7%; display: flex; align-items: stretch; font-size: clamp(10px, 2cqw, 16px); filter: drop-shadow(0 4px 10px rgba(0,0,0,0.7)); }
.cs-lt-tag { background: linear-gradient(180deg, #f6e3a1, #c99a2e); color: #2a1a00; font-weight: 900; letter-spacing: 0.18em; display: flex; align-items: center; padding: 0 0.9em; }
.cs-lt-name { background: linear-gradient(90deg, color-mix(in srgb, var(--cs-pc) 85%, #000), rgba(0,0,0,0.75)); border-top: 2px solid rgba(255,255,255,0.55);
  padding: 0.35em 1.4em 0.45em 0.9em; font-size: 2em; font-weight: 900; color: #fff; line-height: 1.15; }

/* T151: fountain fireworks rise and settle slowly; sparks drift up; smoke spreads upward */
.cs-fx-col { transform-box: fill-box; transform-origin: 50% 100%; animation: csFxBurst 3.6s ease-in-out infinite; }
@keyframes csFxBurst { 0% { transform: scaleY(0.4); opacity: 0.8; } 22% { transform: scaleY(1); opacity: 1; } 60% { transform: scaleY(0.82); opacity: 0.95; } 100% { transform: scaleY(0.4); opacity: 0.8; } }
.cs-fx-spark { animation: csFxSpark 1.8s linear infinite; }
@keyframes csFxSpark { 0% { transform: translate(0, 0); opacity: 0; } 15% { opacity: 1; } 100% { transform: translate(var(--dx, 0px), -26px); opacity: 0; } }
.cs-fx-smoke { transform-box: fill-box; transform-origin: 50% 100%; animation: csFxSmoke 7.2s ease-out infinite; }
@keyframes csFxSmoke { 0% { transform: translateY(10px) scale(0.7); opacity: 0.2; } 40% { opacity: 0.9; } 100% { transform: translateY(-34px) scale(1.5); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .cs-fx-col, .cs-fx-spark, .cs-fx-smoke { animation: none; } .cs-fx-smoke { opacity: 0.6; } }
@media (prefers-reduced-motion: reduce) { .cs-confetti i { animation: none; } }
`;

  // original race emblems for the banner (not game logos)
  function emblem(race, color, cls = "emb") {
    const c = color || RACE[race].color;
    if (race === "Terran") return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 4 L56 14 V32 C56 46 45 56 32 60 C19 56 8 46 8 32 V14 Z" fill="none" stroke="${c}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M18 30 L32 21 L46 30" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="square"/>
      <path d="M18 40 L32 31 L46 40" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="square"/>
      <rect x="22" y="46" width="20" height="3.5" fill="${c}"/></svg>`;
    if (race === "Zerg") return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 8 C44 16 48 28 46 40 C44 50 38 56 32 58 C26 56 20 50 18 40 C16 28 20 16 32 8 Z" fill="none" stroke="${c}" stroke-width="3.5"/>
      <path d="M24 26 Q32 22 40 26 M22 35 Q32 31 42 35 M24 44 Q32 41 40 44" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M18 40 C10 38 6 30 8 22 M46 40 C54 38 58 30 56 22" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/></svg>`;
    return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" fill="none" stroke="${c}" stroke-width="2.5" stroke-dasharray="30 10"/>
      <path d="M32 10 L41 24 V42 L32 54 L23 42 V24 Z" fill="none" stroke="${c}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M32 10 V54 M23 24 L32 30 L41 24" fill="none" stroke="${c}" stroke-width="2" opacity="0.8"/>
      <path d="M10 18 l4 -5 l2 6 z M54 18 l-4 -5 l-2 6 z M32 61 l-3 -4 h6 z" fill="${c}"/></svg>`;
  }

  // T151: the champion on stage. All drawn here (no photo, no logos, no real face).
  // Truss frame and a plain banner at the back, the player in the middle lifting the trophy,
  // fountain fireworks along the stage front, the crowd in silhouette in front.
  // Seen through the 860:500 box (slice), so y below about 54 and above about 426 is cut off.
  function sceneSvg(race) {
    const c = RACE[race].color;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // crowd silhouettes (no faces)
    let crowd = "";
    for (let row = 0; row < 3; row++) {
      const y = 372 + row * 24, s = 0.85 + row * 0.18;
      for (let x = -10; x < 660; x += 22 * s) {
        const jx = x + rnd() * 6, hy = y - rnd() * 5;
        crowd += `<ellipse cx="${jx.toFixed(1)}" cy="${(hy + 14 * s).toFixed(1)}" rx="${(11 * s).toFixed(1)}" ry="${(9 * s).toFixed(1)}" fill="#07050a" stroke="${c}" stroke-opacity="0.3" stroke-width="0.8"/>`;
        crowd += `<circle cx="${jx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${(6.5 * s).toFixed(1)}" fill="#0a070d" stroke="#ffcf7a" stroke-opacity="0.35" stroke-width="0.8"/>`;
        if (rnd() < 0.10) crowd += `<path d="M${(jx + 7 * s).toFixed(1)} ${(hy + 6).toFixed(1)} l${(5 * s).toFixed(1)} ${(-20 * s).toFixed(1)}" stroke="#0a070d" stroke-width="${(4 * s).toFixed(1)}" stroke-linecap="round"/>`;
      }
    }
    // truss: square tube drawn as two rails with an X lattice
    const truss = (x1, y1, x2, y2, w) => {
      const horiz = y1 === y2; let d = "";
      const len = horiz ? x2 - x1 : y2 - y1, n = Math.round(len / w);
      for (let i = 0; i < n; i++) {
        if (horiz) { const a = x1 + i * w, b = a + w; d += `M${a} ${y1} L${b} ${y1 + w} M${a} ${y1 + w} L${b} ${y1}`; }
        else { const a = y1 + i * w, b = a + w; d += `M${x1} ${a} L${x1 + w} ${b} M${x1 + w} ${a} L${x1} ${b}`; }
      }
      const rails = horiz ? `M${x1} ${y1} H${x2} M${x1} ${y1 + w} H${x2}` : `M${x1} ${y1} V${y2} M${x1 + w} ${y1} V${y2}`;
      return `<path d="${rails}" stroke="#b9b4bd" stroke-width="2" fill="none"/><path d="${d}" stroke="#8d8892" stroke-width="1" fill="none"/>`;
    };
    // fountain fireworks along the stage front (centre left open for the player)
    const FX = [58, 150, 236, 404, 490, 582];
    let fx = "";
    FX.forEach((x, i) => {
      const base = 352, h = 120 + (i % 3) * 16, delay = (-(i * 0.55)).toFixed(2);
      let sparks = "";
      for (let k = 0; k < 9; k++) {
        const sx = x + (rnd() - 0.5) * 18, sy = base - 20 - rnd() * (h - 30);
        sparks += `<circle class="cs-fx-spark" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${(0.9 + rnd() * 1.3).toFixed(1)}" fill="${rnd() < 0.5 ? "#fff6d8" : "#ffc957"}" style="--dx:${((rnd() - 0.5) * 30).toFixed(0)}px;animation-delay:${(-rnd() * 1.8).toFixed(2)}s"/>`;
      }
      fx += `<g class="cs-fx">
        <ellipse class="cs-fx-smoke" cx="${x}" cy="${base - h - 6}" rx="44" ry="30" fill="url(#cs-smoke)" style="animation-delay:${delay}s"/>
        <ellipse cx="${x}" cy="${base - 4}" rx="26" ry="8" fill="#ffd27a" opacity="0.35" filter="url(#cs-glow)"/>
        <g class="cs-fx-col" style="animation-delay:${delay}s">
          <path d="M${x - 7} ${base} C${x - 14} ${base - h * 0.5} ${x - 5} ${base - h * 0.85} ${x} ${base - h} C${x + 5} ${base - h * 0.85} ${x + 14} ${base - h * 0.5} ${x + 7} ${base} Z" fill="url(#cs-fxcol)" filter="url(#cs-soft)"/>
          <path d="M${x - 2} ${base} C${x - 3} ${base - h * 0.5} ${x - 1} ${base - h * 0.8} ${x} ${base - h * 0.92} C${x + 1} ${base - h * 0.8} ${x + 3} ${base - h * 0.5} ${x + 2} ${base} Z" fill="#fffdf2"/>
        </g>
        ${sparks}
        <rect x="${x - 12}" y="${base}" width="24" height="9" rx="1.5" fill="#141016" stroke="#3a3238"/>
      </g>`;
    });
    const emb = emblem(race, c, "e").replace(/<svg[^>]*>|<\/svg>/g, "");
    // trophy (original shape), drawn around (0,0) = top centre of the cup
    const trophy = `
      <path d="M-34 10 C-44 10 -52 20 -50 32 C-48 46 -36 52 -24 52" fill="none" stroke="url(#cs-gold)" stroke-width="7"/>
      <path d="M34 10 C44 10 52 20 50 32 C48 46 36 52 24 52" fill="none" stroke="url(#cs-gold)" stroke-width="7"/>
      <path d="M-32 0 H32 V20 C32 48 18 64 0 66 C-18 64 -32 48 -32 20 Z" fill="url(#cs-gold)"/>
      <path d="M-24 6 V24 C-24 40 -16 52 -8 56" fill="none" stroke="#fff8dd" stroke-width="3" opacity="0.7"/>
      <rect x="-6" y="66" width="12" height="16" fill="url(#cs-gold)"/>
      <path d="M-18 82 H18 L23 96 H-23 Z" fill="url(#cs-gold)"/>
      <circle cx="0" cy="28" r="9" fill="none" stroke="#8a611a" stroke-width="2"/>
      <path d="M0 21 l2.2 4.6 5 .7 -3.6 3.5 .9 5 -4.5 -2.4 -4.5 2.4 .9 -5 -3.6 -3.5 5 -.7 z" fill="#8a611a"/>`;
    // the player: celebrating. Drawn around the feet at (0, 0), up is negative y, then placed on the stage.
    // Wide stance with the weight on the right leg, body leaning back, right hand holds the trophy high,
    // left fist thrown up and out. Red-orange suit with folds and a waist line, black short sleeves,
    // black strap across the body, wide silver shoulder plates from the neck out past the shoulders.
    // Backlit: the head is a plain dark shape with a rim of race-colour light, no face or hair drawn.
    const arm = (pts, sleeveTo) => {
      const d = "M" + pts.map(p => p.join(" ")).join(" L");
      const s = "M" + pts[0].join(" ") + " L" + sleeveTo.join(" ");
      return `<path d="${d}" stroke="${c}" stroke-opacity="0.7" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="${d}" stroke="#2e211e" stroke-width="10.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="${s}" stroke="#0d0a0c" stroke-width="15" fill="none" stroke-linecap="round"/>`;
    };
    const leg = pts => {
      const d = "M" + pts.map(p => p.join(" ")).join(" L");
      return `<path d="${d}" stroke="${c}" stroke-opacity="0.45" stroke-width="22" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="${d}" stroke="#c4421c" stroke-width="19" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="${d}" stroke="#e0602d" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" transform="translate(-4 0)"/>`;
    };
    const player = `
    <g class="cs-champ" transform="translate(320 300) scale(0.98)">
      <ellipse cx="0" cy="0" rx="70" ry="9" fill="#000" opacity="0.55"/>
      <!-- legs: left one stretched out, weight on the right -->
      ${leg([[-9, -70], [-22, -36], [-34, -6]])}
      ${leg([[11, -70], [16, -36], [22, -6]])}
      <path d="M-20 -46 q6 4 10 0 M-28 -22 q5 4 9 1 M13 -50 q5 4 9 0 M16 -24 q4 3 8 0" stroke="#5e1a0b" stroke-width="1.6" fill="none"/>
      <path d="M-46 1 Q-34 -9 -24 -1 Z" fill="#0b0809"/><path d="M12 1 Q24 -9 36 -1 Z" fill="#0b0809"/>
      <!-- left arm: fist thrown up and out -->
      ${arm([[-22, -128], [-48, -148], [-54, -180]], [-36, -139])}
      <circle cx="-54" cy="-183" r="6" fill="#2e211e" stroke="${c}" stroke-opacity="0.6" stroke-width="1.5"/>
      <!-- right arm: trophy held high -->
      ${arm([[16, -130], [28, -158], [22, -186]], [23, -146])}
      <!-- body: hips, waist, chest leaning back -->
      <path d="M-21 -80 L16 -80 L19 -62 Q0 -58 -20 -62 Z" fill="#b53b19"/>
      <path d="M-21 -78 C-25 -98 -31 -116 -28 -131 Q-4 -138 20 -133 C23 -116 19 -98 16 -78 Q-2 -74 -21 -78 Z" fill="url(#cs-suit)" stroke="${c}" stroke-opacity="0.5" stroke-width="1.4"/>
      <path d="M-14 -112 q4 8 2 18 M6 -116 q-3 9 0 20 M-6 -100 q2 6 0 12" stroke="#6e1f0d" stroke-width="1.5" fill="none" opacity="0.9"/>
      <!-- waist cord and the strap across the body -->
      <path d="M-22 -80 Q-3 -73 17 -80" stroke="#0d0a0c" stroke-width="3" fill="none"/>
      <path d="M-20 -128 C-8 -112 6 -96 17 -82" stroke="#0d0a0c" stroke-width="5.5" fill="none" stroke-linecap="round"/>
      <path d="M-20 -128 C-8 -112 6 -96 17 -82" stroke="#3a2a2c" stroke-width="1.2" fill="none" transform="translate(-1.5 -1)"/>
      <!-- neck and head, tipped back, backlit -->
      <path d="M-9 -134 L-11 -142 L-1 -143 L1 -135 Z" fill="#1a1214"/>
      <g transform="rotate(-14 -8 -154)">
        <ellipse cx="-8" cy="-154" rx="12.5" ry="14.5" fill="#120c10"/>
        <path d="M-19 -160 A12.5 14.5 0 0 1 3 -160" stroke="${c}" stroke-width="2" fill="none" opacity="0.9"/>
      </g>
      <!-- wide silver shoulder plates: from beside the neck out past each shoulder, outer ends rising -->
      <path d="M-11 -137 L-24 -140 L-46 -153 L-52 -144 L-44 -128 L-30 -121 L-14 -127 Z" fill="url(#cs-silver)" stroke="#55525b" stroke-width="1"/>
      <path d="M2 -137 L16 -140 L40 -156 L46 -146 L38 -129 L24 -121 L5 -127 Z" fill="url(#cs-silver)" stroke="#55525b" stroke-width="1"/>
      <path d="M-24 -138 L-46 -150 M16 -138 L40 -153" stroke="#fff" stroke-width="1.4" opacity="0.75"/>
      <path d="M-44 -129 L-30 -122 L-14 -128 M38 -130 L24 -122 L5 -128" stroke="#3b3940" stroke-width="1.6" fill="none"/>
      <!-- trophy in the right hand -->
      <circle cx="22" cy="-189" r="5.5" fill="#2e211e" stroke="${c}" stroke-opacity="0.6" stroke-width="1.5"/>
      <g transform="translate(22 -244) rotate(6) scale(0.56)">
        <ellipse cx="0" cy="40" rx="70" ry="70" fill="#fff4c8" opacity="0.14" filter="url(#cs-glow)"/>
        ${trophy}
      </g>
    </g>`;
    const beams = [[110, 0.16], [230, 0.12], [410, 0.12], [530, 0.16]].map(([x, o], i) =>
      `<polygon points="${x - 12},60 ${x + 12},60 ${320 + (i - 1.5) * 60 + 54},300 ${320 + (i - 1.5) * 60 - 54},300" fill="url(#cs-beam)" opacity="${o}"/>`).join("");
    return `<svg class="cs-scene" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice" aria-label="우승 장면: 트로피를 들어 올린 선수, 무대 앞 분수 불꽃, 관중석">
    <defs>
      <radialGradient id="cs-sky" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="${c}" stop-opacity="0.45"/><stop offset="0.5" stop-color="#170c14"/><stop offset="1" stop-color="#030205"/></radialGradient>
      <linearGradient id="cs-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>
      <linearGradient id="cs-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff4c8"/><stop offset="0.35" stop-color="#e6c675"/><stop offset="0.7" stop-color="#a8781f"/><stop offset="1" stop-color="#f3d98a"/></linearGradient>
      <linearGradient id="cs-suit" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8f2a14"/><stop offset="0.45" stop-color="#d9481f"/><stop offset="1" stop-color="#7a2010"/></linearGradient>
      <linearGradient id="cs-silver" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f4f7"/><stop offset="0.5" stop-color="#a9a7b0"/><stop offset="1" stop-color="#6c6a73"/></linearGradient>
      <linearGradient id="cs-banner" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d1620"/><stop offset="1" stop-color="#0c080e"/></linearGradient>
      <linearGradient id="cs-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#21151a"/><stop offset="1" stop-color="#060407"/></linearGradient>
      <linearGradient id="cs-fxcol" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff8e0"/><stop offset="0.45" stop-color="#ffd36b"/><stop offset="1" stop-color="#ff9d2e" stop-opacity="0"/></linearGradient>
      <radialGradient id="cs-smoke"><stop offset="0" stop-color="#ffb46a" stop-opacity="0.6"/><stop offset="1" stop-color="#ffb46a" stop-opacity="0"/></radialGradient>
      <filter id="cs-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
      <filter id="cs-soft" x="-100%" y="-20%" width="300%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>
      <filter id="cs-grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.08 0"/></filter>
    </defs>
    <rect width="640" height="480" fill="url(#cs-sky)"/>
    <!-- banner inside the truss: plain cloth, race emblems, no words or logos -->
    <rect x="168" y="86" width="304" height="196" fill="url(#cs-banner)"/>
    <rect x="168" y="86" width="304" height="196" fill="none" stroke="${c}" stroke-opacity="0.35"/>
    <path d="M168 120 H472 M168 248 H472" stroke="${c}" stroke-opacity="0.25" stroke-width="6"/>
    ${[186, 398].map(x => `<g transform="translate(${x} 150) scale(0.9)" opacity="0.5">${emb}</g>`).join("")}
    ${truss(150, 64, 490, 64, 16)}${truss(150, 80, 150, 300, 16)}${truss(474, 80, 474, 300, 16)}
    <rect x="146" y="60" width="24" height="24" fill="none" stroke="#d6d1d9" stroke-width="2"/><rect x="470" y="60" width="24" height="24" fill="none" stroke="#d6d1d9" stroke-width="2"/>
    ${beams}
    <ellipse cx="320" cy="150" rx="110" ry="120" fill="${c}" opacity="0.22" filter="url(#cs-glow)"/>
    <!-- stage -->
    <path d="M90 300 L550 300 L620 356 L20 356 Z" fill="url(#cs-floor)"/>
    <path d="M90 300 L550 300" stroke="${c}" stroke-width="3" opacity="0.85"/>
    <path d="M20 356 L620 356" stroke="${c}" stroke-width="2" opacity="0.45"/>
    <ellipse cx="320" cy="302" rx="110" ry="12" fill="${c}" opacity="0.35" filter="url(#cs-glow)"/>
    ${player}
    ${fx}
    <ellipse cx="320" cy="372" rx="360" ry="50" fill="#ffb456" opacity="0.10" filter="url(#cs-glow)"/>
    ${crowd}
    <rect width="640" height="480" filter="url(#cs-grain)"/>
  </svg>`;
  }
  

  function html(race, playerName, label) {
    const c = RACE[race].color, colors = [c, "#e6c675", "#ffffff", c, "#fff1b8"];
    let conf = "", seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
      const w = 4 + rnd() * 6, h = 6 + rnd() * 8;
      conf += `<i style="left:${(rnd() * 100).toFixed(1)}%;width:${w.toFixed(0)}px;height:${h.toFixed(0)}px;background:${colors[i % colors.length]};animation-duration:${(4 + rnd() * 5).toFixed(1)}s;animation-delay:${(-rnd() * 9).toFixed(1)}s;--dx:${((rnd() - 0.5) * 120).toFixed(0)}px;--rot:${(360 + rnd() * 720).toFixed(0)}deg;top:${(-10 + rnd() * 100).toFixed(0)}%"></i>`;
    }
    return `<div class="cs-stage" style="--cs-pc:${c}">${sceneSvg(race)}<div class="cs-confetti">${conf}</div>
      <div class="cs-lower-third"><div class="cs-lt-tag">${esc(label || "우승")}</div><div class="cs-lt-name">${esc(playerName)}</div></div></div>`;
  }

  function injectCss() {
    if (document.getElementById("champion-scene-css")) return;
    const st = document.createElement("style");
    st.id = "champion-scene-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  global.ChampionScene = { html, injectCss, css: CSS, esc };
})(typeof window !== "undefined" ? window : globalThis);
