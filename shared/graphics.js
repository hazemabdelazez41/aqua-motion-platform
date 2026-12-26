/* Bespoke Calm Luxury-Blue SVG Graphics for Aqua Motion */
window.AquaGraphics = {
  logoMark(size = 28) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="amWaveGrad" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#e0f2fe"/>
            <stop offset="48%" stop-color="#38bdf8"/>
            <stop offset="100%" stop-color="#1d4ed8"/>
          </linearGradient>
        </defs>
        <circle cx="24" cy="24" r="20" stroke="url(#amWaveGrad)" stroke-width="2" stroke-opacity="0.45"/>
        <path d="M9 28C13.5 22 18.5 22 23 28C27.5 34 33 34 39 27" stroke="url(#amWaveGrad)" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M12 20.5C16.5 15.5 21 15.5 25 20.5C29 25.5 33.5 25.5 37 21" stroke="#bae6fd" stroke-width="2.2" stroke-linecap="round" opacity="0.88"/>
        <circle cx="31.5" cy="13.5" r="2.6" fill="#e0f2fe"/>
      </svg>`;
  },

  heroIllustration() {
    return `
      <svg viewBox="0 0 520 420" fill="none" xmlns="http://www.w3.org/2000/svg" class="hero-svg" aria-label="Aqua Motion Luxury Wave Graphic">
        <defs>
          <linearGradient id="poolBg" x1="0" y1="0" x2="520" y2="420" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#072244"/>
            <stop offset="52%" stop-color="#0a3260"/>
            <stop offset="100%" stop-color="#031226"/>
          </linearGradient>
          <radialGradient id="sunCaustic" cx="0.65" cy="0.22" r="0.68">
            <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.42"/>
            <stop offset="45%" stop-color="#0ea5e9" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#020814" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="waveL1" x1="0" y1="0" x2="520" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#1d4ed8" stop-opacity="0.5"/>
            <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.68"/>
            <stop offset="100%" stop-color="#0284c7" stop-opacity="0.5"/>
          </linearGradient>
          <linearGradient id="waveL2" x1="520" y1="0" x2="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#bae6fd" stop-opacity="0.32"/>
            <stop offset="50%" stop-color="#0ea5e9" stop-opacity="0.48"/>
            <stop offset="100%" stop-color="#1e40af" stop-opacity="0.35"/>
          </linearGradient>
          <linearGradient id="ringGlow" x1="120" y1="80" x2="400" y2="310" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.85"/>
            <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.5"/>
            <stop offset="100%" stop-color="#2563eb" stop-opacity="0.15"/>
          </linearGradient>
          <filter id="softBlur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="8"/>
          </filter>
        </defs>

        <rect width="520" height="420" rx="28" fill="url(#poolBg)"/>
        <rect width="520" height="420" rx="28" fill="url(#sunCaustic)"/>

        <!-- Subtle Olympic Pool Lane Perspective Lines -->
        <g stroke="#7dd3fc" stroke-opacity="0.12" stroke-width="1.2">
          <line x1="80" y1="420" x2="210" y2="120"/>
          <line x1="195" y1="420" x2="255" y2="120"/>
          <line x1="325" y1="420" x2="295" y2="120"/>
          <line x1="440" y1="420" x2="340" y2="120"/>
        </g>

        <!-- Glowing Water Ripple Rings -->
        <circle cx="260" cy="176" r="118" stroke="url(#ringGlow)" stroke-width="1.4" stroke-opacity="0.45"/>
        <circle cx="260" cy="176" r="88" stroke="#bae6fd" stroke-width="1" stroke-opacity="0.32" stroke-dasharray="6 8"/>
        <circle cx="260" cy="176" r="56" fill="#0ea5e9" fill-opacity="0.14" filter="url(#softBlur)"/>

        <!-- Stylized Calm Swimmer Silhouette / Arc -->
        <path d="M180 198 C210 162, 260 156, 304 176 C322 184, 336 184, 348 175" stroke="#e0f2fe" stroke-width="4" stroke-linecap="round"/>
        <path d="M214 178 C236 150, 266 138, 298 148" stroke="#7dd3fc" stroke-width="2.8" stroke-linecap="round" opacity="0.9"/>
        <circle cx="318" cy="156" r="10.5" fill="url(#waveL1)" stroke="#e0f2fe" stroke-width="2"/>

        <!-- Layered Calm Flowing Ocean Waves -->
        <path d="M0 280 C90 248, 175 306, 265 274 C355 242, 435 294, 520 264 L520 420 L0 420 Z" fill="url(#waveL2)"/>
        <path d="M0 318 C110 284, 210 342, 320 306 C410 278, 470 318, 520 302 L520 420 L0 420 Z" fill="url(#waveL1)"/>
        <path d="M0 356 C125 332, 240 374, 360 348 C430 332, 480 356, 520 344 L520 420 L0 420 Z" fill="#031329" fill-opacity="0.62"/>

        <!-- Subtle floating light droplets -->
        <g fill="#e0f2fe">
          <circle cx="132" cy="118" r="3" opacity="0.6"/>
          <circle cx="388" cy="108" r="4" opacity="0.45"/>
          <circle cx="416" cy="222" r="2.5" opacity="0.55"/>
          <circle cx="102" cy="226" r="2.2" opacity="0.45"/>
          <circle cx="268" cy="76" r="2.6" opacity="0.5"/>
        </g>

        <!-- Minimal Brand Wordmark inside graphic -->
        <text x="260" y="384" text-anchor="middle" fill="#e0f2fe" font-family="Cairo, sans-serif" font-size="16" font-weight="800" letter-spacing="4" opacity="0.9">AQUA MOTION</text>
        <text x="260" y="402" text-anchor="middle" fill="#7dd3fc" font-family="Cairo, sans-serif" font-size="9.5" font-weight="700" letter-spacing="3.5" opacity="0.78">SWIM BEYOND YOUR LIMITS</text>
      </svg>`;
  },

  waveDivider() {
    return `
      <div class="wave-divider" aria-hidden="true">
        <svg viewBox="0 0 1440 60" preserveAspectRatio="none">
          <path d="M0,30 C180,58 360,2 540,30 C720,58 900,2 1080,30 C1260,58 1440,2 1440,30 L1440,60 L0,60 Z" fill="rgba(56,189,248,0.08)"/>
          <path d="M0,38 C180,14 360,58 540,38 C720,14 900,58 1080,38 C1260,14 1440,58 1440,38" fill="none" stroke="rgba(125,211,252,0.28)" stroke-width="1.4"/>
        </svg>
      </div>`;
  },

  levelIcon(step = 1) {
    const waves = [
      `<path d="M6 20 Q12 16 18 20 T30 20" stroke="#7dd3fc" stroke-width="2.4" stroke-linecap="round"/>`,
      `<path d="M6 17 Q12 12 18 17 T30 17" stroke="#bae6fd" stroke-width="2.2" stroke-linecap="round"/><path d="M6 23 Q12 18 18 23 T30 23" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round"/>`,
      `<path d="M6 20 Q12 14 18 20 T30 20" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/><path d="M18 7 L20.4 11.8 L25.6 12.5 L21.8 16.1 L22.7 21.2 L18 18.7 L13.3 21.2 L14.2 16.1 L10.4 12.5 L15.6 11.8 Z" fill="rgba(186,230,253,0.18)" stroke="#bae6fd" stroke-width="1.6"/>`,
      `<path d="M11 26 H25 M14 22 H22 M13 10 H23 V15 C23 18.2 20.8 20 18 20 C15.2 20 13 18.2 13 15 V10 Z" stroke="#e0f2fe" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 12 H10 C10 15 11.2 16.5 13 16.5 M23 12 H26 C26 15 24.8 16.5 23 16.5" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>`
    ];
    return `<svg width="32" height="32" viewBox="0 0 36 36" fill="none">${waves[Math.min(3, Math.max(0, step - 1))]}</svg>`;
  },

  progressRing(used = 0, total = 8, size = 168) {
    const safeTotal = Math.max(1, Number(total) || 1);
    const ratio = Math.min(1, Math.max(0, Number(used) / safeTotal));
    const r = 64;
    const circ = 2 * Math.PI * r;
    const offset = circ * (1 - ratio);
    const pct = Math.round(ratio * 100);
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 160 160" aria-label="نسبة إنجاز الباقة ${pct}%">
        <defs>
          <linearGradient id="progGrad" x1="0" y1="0" x2="160" y2="160" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#bae6fd"/>
            <stop offset="50%" stop-color="#38bdf8"/>
            <stop offset="100%" stop-color="#2563eb"/>
          </linearGradient>
        </defs>
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="rgba(148,197,248,0.14)" stroke-width="11"/>
        <circle cx="80" cy="80" r="${r}" fill="none" stroke="url(#progGrad)" stroke-width="11"
          stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"
          transform="rotate(-90 80 80)" style="transition:stroke-dashoffset 1s cubic-bezier(.22,1,.36,1)"/>
        <text x="80" y="75" text-anchor="middle" fill="#f0f8ff" font-size="30" font-weight="900" font-family="Cairo,sans-serif">${pct}%</text>
        <text x="80" y="99" text-anchor="middle" fill="#8fb1cf" font-size="12" font-weight="700" font-family="Cairo,sans-serif">${used} من ${total} حصة</text>
      </svg>`;
  },

  areaChart(points = [], height = 165) {
    if (!points.length) return `<p class="muted small">لا توجد بيانات للرسم حاليًا.</p>`;
    const w = 540;
    const h = height;
    const padX = 28;
    const padTop = 22;
    const padBot = 30;
    const maxVal = Math.max(4, ...points.map(p => Number(p.count || 0)));
    const stepX = points.length > 1 ? (w - padX * 2) / (points.length - 1) : 0;

    const coords = points.map((p, i) => ({
      x: padX + i * stepX,
      y: padTop + (h - padTop - padBot) * (1 - Number(p.count || 0) / maxVal),
      label: p.label || p.date || '',
      count: Number(p.count || 0)
    }));

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(h - padBot).toFixed(1)} L${coords[0].x.toFixed(1)},${(h - padBot).toFixed(1)} Z`;

    return `
      <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;display:block" aria-label="مخطط الحضور الأسبوعي">
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="#0284c7" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <line x1="${padX}" y1="${h - padBot}" x2="${w - padX}" y2="${h - padBot}" stroke="rgba(148,197,248,0.16)" stroke-width="1"/>
        <path d="${areaPath}" fill="url(#areaFill)"/>
        <path d="${linePath}" fill="none" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
        ${coords.map(c => `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.2" fill="#e0f2fe" stroke="#0ea5e9" stroke-width="2"/>
          <text x="${c.x.toFixed(1)}" y="${(c.y - 10).toFixed(1)}" text-anchor="middle" fill="#bae6fd" font-size="11" font-weight="700" font-family="Cairo,sans-serif">${c.count}</text>
          <text x="${c.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#8fb1cf" font-size="10.5" font-family="Cairo,sans-serif">${c.label}</text>
        `).join('')}
      </svg>`;
  },

  barRow(label, value, max, color = 'linear-gradient(90deg,#0284c7,#38bdf8)', suffix = '') {
    const pct = max > 0 ? Math.min(100, Math.round((Number(value) / max) * 100)) : 0;
    return `
      <div style="margin-bottom:12px">
        <div class="row between small" style="margin-bottom:5px">
          <span style="font-weight:700;color:var(--text-soft)">${label}</span>
          <span class="muted">${Number(value).toLocaleString('ar-EG')}${suffix}</span>
        </div>
        <div style="height:8px;border-radius:999px;background:rgba(148,197,248,0.12);overflow:hidden">
          <div style="height:100%;width:${pct}%;border-radius:999px;background:${color};transition:width .9s cubic-bezier(.22,1,.36,1)"></div>
        </div>
      </div>`;
  }
};
