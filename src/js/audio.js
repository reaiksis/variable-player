// Звуковой движок: <audio> → предусилитель → 10 полос EQ → анализатор → выход. Плюс визуализатор.
import { S, clamp, hexToRgb, currentAccents, isLight } from './core.js';

export const audio = new Audio();
audio.preload = 'auto';
audio.crossOrigin = 'anonymous';

export const FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS = {
  flat: ['Ровно', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  bass: ['Бас', [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
  treble: ['Верха', [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]],
  vocal: ['Вокал', [-2, -2, -1, 1, 3, 4, 3, 2, 0, -1]],
  rock: ['Рок', [5, 4, 2, 0, -1, 0, 2, 3, 4, 4]],
  electro: ['Электроника', [5, 4, 1, 0, -2, 1, 1, 3, 4, 5]],
  pop: ['Поп', [-1, 0, 2, 3, 4, 3, 1, 0, -1, -1]],
  jazz: ['Джаз', [3, 2, 1, 2, -1, -1, 0, 1, 2, 3]],
  classic: ['Классика', [4, 3, 2, 1, -1, -1, 0, 2, 3, 4]],
  night: ['Ночь', [-4, -2, 0, 1, 2, 2, 1, 0, -2, -4]],
};

let ctx = null, preamp = null, analyser = null, filters = [];
export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new AudioContext({ latencyHint: 'playback' });
  const src = ctx.createMediaElementSource(audio);
  preamp = ctx.createGain();
  filters = FREQS.map((f, i) => {
    const n = ctx.createBiquadFilter();
    n.type = i === 0 ? 'lowshelf' : i === FREQS.length - 1 ? 'highshelf' : 'peaking';
    n.frequency.value = f; n.Q.value = 1.1; return n;
  });
  analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.minDecibels = -88; analyser.maxDecibels = -18;
  [src, preamp, ...filters, analyser, ctx.destination].reduce((a, b) => (a.connect(b), b));
  applyEQ();
}
export function applyEQ() {
  if (!ctx) return;
  const eq = S.settings.eq, t = ctx.currentTime;
  filters.forEach((f, i) => f.gain.setTargetAtTime(eq.enabled ? clamp(eq.gains[i] || 0, -12, 12) : 0, t, 0.03));
  preamp.gain.setTargetAtTime(eq.enabled ? 10 ** (clamp(eq.preamp || 0, -12, 12) / 20) : 1, t, 0.03);
}

// ---------- визуализатор ----------
const targets = []; // { canvas, kind, g }
let raf = 0, freq = null, wave = null, levels = new Float32Array(0), idle = 0;
let colors = { a: [255, 180, 100], b: [90, 220, 210], fg: [255, 255, 255] };
export const vizState = { bass: 0, onBass: null };

export function addVizTarget(canvas, kind) { targets.push({ canvas, kind, g: canvas.getContext('2d'), w: 0, h: 0 }); }
export function refreshVizColors() {
  const { accent, accent2 } = currentAccents();
  colors = { a: hexToRgb(accent), b: hexToRgb(accent2), fg: isLight() ? [20, 26, 36] : [255, 255, 255] };
}
export function kickViz() { idle = 0; if (!raf) raf = requestAnimationFrame(frame); }

function activeTargets() {
  const v = S.settings.viz;
  if (!v.enabled) return [];
  return targets.filter((t) => {
    if (t.kind === 'main' && !v.inMain) return false;
    if (t.kind === 'np' && !v.inNP) return false;
    return t.canvas.offsetParent !== null;
  });
}
function fit(t) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), r = t.canvas.getBoundingClientRect();
  const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
  if (w !== t.canvas.width || h !== t.canvas.height) { t.canvas.width = w; t.canvas.height = h; }
  t.w = w; t.h = h; t.dpr = dpr;
  return w > 0 && h > 0;
}
function computeLevels(n) {
  const v = S.settings.viz;
  if (levels.length !== n) levels = new Float32Array(n);
  if (!analyser) { for (let i = 0; i < n; i++) levels[i] *= 0.9; return; }
  analyser.smoothingTimeConstant = clamp(v.smooth, 0, 0.97);
  analyser.getByteFrequencyData(freq);
  const nyq = ctx.sampleRate / 2, bins = freq.length, lo = 36, hi = 15000;
  for (let i = 0; i < n; i++) {
    const f0 = lo * (hi / lo) ** (i / n), f1 = lo * (hi / lo) ** ((i + 1) / n);
    const b0 = Math.max(1, Math.floor((f0 / nyq) * bins)), b1 = Math.max(b0 + 1, Math.ceil((f1 / nyq) * bins));
    let m = 0; for (let b = b0; b < b1 && b < bins; b++) m = Math.max(m, freq[b]);
    let val = (m / 255) * (0.75 + (i / n) * 0.7) * v.sens;
    val = Math.min(1, val * val * 1.15);
    levels[i] = val > levels[i] ? val : Math.max(val, levels[i] * 0.93 - 0.004);
  }
  let bs = 0; const bn = Math.max(2, Math.floor(n * 0.12)); for (let i = 0; i < bn; i++) bs += levels[i];
  vizState.bass += (bs / bn - vizState.bass) * 0.35;
}
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const lerpC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function colorAt(t, mode) {
  if (mode === 'rainbow') return `hsl(${(t * 300 + 180) % 360} 90% 66%)`;
  if (mode === 'mono') return rgba(colors.fg, 0.9);
  return rgba(lerpC(colors.a, colors.b, t), 1);
}
function gradient(g, x0, y0, x1, y1, mode, alpha0 = 1, alpha1 = 1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  if (mode === 'rainbow') for (let i = 0; i <= 6; i++) gr.addColorStop(i / 6, `hsla(${(i / 6 * 300 + 180) % 360},90%,66%,${alpha0})`);
  else if (mode === 'mono') { gr.addColorStop(0, rgba(colors.fg, 0.9 * alpha0)); gr.addColorStop(1, rgba(colors.fg, 0.55 * alpha1)); }
  else { gr.addColorStop(0, rgba(colors.a, alpha0)); gr.addColorStop(1, rgba(colors.b, alpha1)); }
  return gr;
}

function drawBars(t, n, mode, mirror) {
  const { g, w, h } = t, step = w / n, bw = Math.max(1.5, step * 0.62), rad = Math.min(bw / 2, 5 * t.dpr);
  g.fillStyle = gradient(g, 0, 0, w, 0, mode);
  g.beginPath();
  for (let i = 0; i < n; i++) {
    if (levels[i] < 0.012) continue;
    const bh = Math.max(bw * 0.5, levels[i] * h * (mirror ? 0.5 : 0.96));
    const x = i * step + (step - bw) / 2;
    if (mirror) g.roundRect(x, h / 2 - bh, bw, bh * 2, rad);
    else g.roundRect(x, h - bh, bw, bh + rad, [rad, rad, 0, 0]);
  }
  g.fill();
}
function drawWave(t, n, mode) {
  const { g, w, h } = t, pts = [];
  const m = Math.min(n, 48);
  for (let i = 0; i <= m; i++) {
    const a = levels[Math.min(n - 1, Math.floor((i / m) * n))], b = levels[Math.min(n - 1, Math.floor((i / m) * n) + 1)] ?? a;
    pts.push([(i / m) * w, h - ((a + b) / 2) * h * 0.92 - 2 * t.dpr]);
  }
  const path = () => {
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.lineTo(w, pts[pts.length - 1][1]);
  };
  const fillG = g.createLinearGradient(0, 0, 0, h);
  const top = mode === 'mono' ? colors.fg : mode === 'rainbow' ? [120, 200, 255] : lerpC(colors.a, colors.b, 0.5);
  fillG.addColorStop(0, rgba(top, 0.5)); fillG.addColorStop(1, rgba(top, 0));
  g.beginPath(); path(); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fillStyle = fillG; g.fill();
  g.beginPath(); path(); g.lineWidth = 2.2 * t.dpr; g.lineJoin = 'round'; g.strokeStyle = gradient(g, 0, 0, w, 0, mode); g.stroke();
}
function drawOsc(t, mode) {
  const { g, w, h } = t;
  if (!analyser || !wave) return;
  analyser.getByteTimeDomainData(wave);
  const sens = S.settings.viz.sens, N = 256, stepI = Math.floor(wave.length / N);
  g.beginPath();
  for (let i = 0; i < N; i++) {
    const v = analyser ? (wave[i * stepI] - 128) / 128 : 0, x = (i / (N - 1)) * w, y = h / 2 + v * h * 0.46 * Math.min(2.2, sens * 1.3);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.lineWidth = 2.4 * t.dpr; g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = gradient(g, 0, 0, w, 0, mode); g.stroke();
}
function drawRadial(t, n, mode) {
  const { g, w, h } = t;
  // центр и радиус берём у обложки каждый кадр: стиль, раскладка или анимация открытия могли её сдвинуть
  const geo = t.geo?.(); if (geo) { t.cx = geo.cx; t.cy = geo.cy; t.radius = geo.r; }
  const cx = t.cx != null ? t.cx * t.dpr : w / 2, cy = t.cy != null ? t.cy * t.dpr : h / 2;
  const r0 = (t.radius ? t.radius * t.dpr : Math.min(w, h) * 0.26) + 10 * t.dpr;
  const len = Math.min(Math.min(w, h) * 0.2, 92 * t.dpr);
  const m = Math.min(n, 96), lw = Math.max(2, (2 * Math.PI * r0) / (m * 2) * 0.62);
  g.lineCap = 'round'; g.lineWidth = lw;
  for (let i = 0; i < m * 2; i++) {
    const k = i < m ? i : m * 2 - 1 - i; // симметрия слева/справа
    const lv = levels[Math.floor((k / m) * n)], a = (i / (m * 2)) * Math.PI * 2 - Math.PI / 2;
    const r1 = r0 + Math.max(lw * 0.2, lv * len);
    g.strokeStyle = colorAt(k / m, mode);
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
  }
}

function frame() {
  raf = 0;
  if (document.hidden) return; // окно свёрнуто или в трее — не рисуем
  const v = S.settings.viz, list = activeTargets();
  const playing = !audio.paused && !audio.ended;
  if (analyser && !freq) { freq = new Uint8Array(analyser.frequencyBinCount); wave = new Uint8Array(analyser.fftSize); }
  const n = clamp(Math.round(v.bars), 8, 160);
  if (list.length || (v.coverPulse && vizState.onBass)) computeLevels(n);
  // выключенные/скрытые холсты стираем, иначе на них застывает последний кадр
  for (const t of targets) if (t.drawn && !list.includes(t)) { t.g.clearRect(0, 0, t.canvas.width, t.canvas.height); t.drawn = false; }
  for (const t of list) {
    if (!fit(t)) continue;
    const { g } = t; g.clearRect(0, 0, t.w, t.h); t.drawn = true;
    g.globalAlpha = t.kind === 'main' ? clamp(v.opacity, 0.05, 1) : t.kind === 'mini' ? 0.35 : Math.min(1, clamp(v.opacity, 0.05, 1) + 0.25);
    let style = v.style;
    if (style === 'radial' && t.kind !== 'np') style = 'bars';
    if (style === 'bars') drawBars(t, n, v.color, false);
    else if (style === 'mirror') drawBars(t, n, v.color, true);
    else if (style === 'wave') drawWave(t, n, v.color);
    else if (style === 'osc') drawOsc(t, v.color);
    else if (style === 'radial') drawRadial(t, n, v.color);
  }
  if (vizState.onBass) vizState.onBass(v.enabled && v.coverPulse ? vizState.bass : 0);
  let energy = 0; for (let i = 0; i < levels.length; i++) energy += levels[i];
  idle = playing || energy > 0.02 ? 0 : idle + 1;
  if (idle < 20 && (list.length || vizState.bass > 0.01)) raf = requestAnimationFrame(frame);
  else { vizState.bass = 0; if (vizState.onBass) vizState.onBass(0); for (const t of targets) t.g.clearRect(0, 0, t.canvas.width, t.canvas.height); }
}
export function setNPGeometry(fn) { const t = targets.find((x) => x.kind === 'np'); if (t) t.geo = fn; }
