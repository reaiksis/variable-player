// Общие утилиты, состояние, темы
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const mediaURL = (p) => 'app://media/?p=' + encodeURIComponent(p);
export const coverURL = (c) => (c ? 'app://cover/' + c : '');
export function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
export function fmtTotal(sec) {
  const m = Math.round(sec / 60);
  if (sec < 60) return `${Math.round(sec)} сек`;
  if (m < 60) return `${m} мин`;
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  return `${n} ${a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many}`;
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const getPath = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
export function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; }

// ---- события ----
const subs = {};
export const on = (e, fn) => { (subs[e] ||= []).push(fn); };
export const emit = (e, d) => { (subs[e] || []).forEach((fn) => fn(d)); };

// ---- состояние ----
export const IS_MAC = /Mac/.test(navigator.platform);
// главный модификатор платформы: ⌘ на маке, Ctrl на Windows
export const mod = (e) => (IS_MAC ? e.metaKey : e.ctrlKey);
export const S = { settings: null, defaults: null, lib: null, live: { accent: null, accent2: null }, failedHotkeys: [] };
const pushSettings = debounce(async () => {
  const r = await window.api.saveSettings(S.settings);
  if (r && JSON.stringify(r.failed) !== JSON.stringify(S.failedHotkeys)) { S.failedHotkeys = r.failed; emit('hotkeys-failed'); }
}, 250);
export function saveSettings(what) { pushSettings(); if (what) emit('settings', what); }
export const saveLibrary = debounce(() => window.api.saveLibrary(S.lib), 500);

// ---- цвет ----
export function hexToRgb(hex) {
  const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return [h, s, l];
}
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
export function luminance([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

// Достаём из обложки самый «живой» цвет и второй, отличающийся по тону
const colorCache = new Map();
export function coverColors(url, light) {
  const key = url + (light ? 'L' : 'D');
  if (colorCache.has(key)) return Promise.resolve(colorCache.get(key));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 36;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 36, 36);
        const d = g.getImageData(0, 0, 36, 36).data;
        const B = Array.from({ length: 12 }, () => ({ w: 0, h: 0, s: 0, l: 0, x: 0, y: 0 }));
        let total = 0;
        for (let i = 0; i < d.length; i += 4) {
          const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
          const w = s * Math.max(0, 1 - Math.abs(l - 0.5) * 1.7);
          if (w < 0.08) continue;
          const b = B[Math.floor(h / 30) % 12];
          b.w += w; b.s += s * w; b.l += l * w; b.x += Math.cos(h * Math.PI / 180) * w; b.y += Math.sin(h * Math.PI / 180) * w; total += w;
        }
        if (total < 18) { colorCache.set(key, null); return resolve(null); }
        const sorted = B.map((b, i) => ({ ...b, i })).filter((b) => b.w > 0).sort((a, b) => b.w - a.w);
        const hue = (b) => (Math.atan2(b.y, b.x) * 180 / Math.PI + 360) % 360;
        const tone = (h, s) => { // подбираем светлоту, пока цвет не станет читаемым на фоне темы
          s = clamp(s, 0.5, 0.92); let l = light ? 0.4 : 0.72, rgb = hslToRgb(h, s, l);
          for (let k = 0; k < 14; k++) { const lm = luminance(rgb); if (light ? lm <= 0.12 : lm >= 0.42) break; l += light ? -0.025 : 0.02; rgb = hslToRgb(h, s, l); }
          return rgbToHex(...rgb);
        };
        const h1 = hue(sorted[0]), s1 = sorted[0].s / sorted[0].w;
        const second = sorted.find((b) => { const dh = Math.abs(hue(b) - h1); return Math.min(dh, 360 - dh) > 45 && b.w > sorted[0].w * 0.12; });
        const res = { accent: tone(h1, s1), accent2: second ? tone(hue(second), second.s / second.w) : tone(h1 + 48, s1 * 0.9) };
        colorCache.set(key, res); resolve(res);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// ---- темы ----
import { SKINS } from './skins.js';
export { SKINS };
export const PRESETS = [
  { id: 'deep', name: 'Глубина', mode: 'dark', accent: '#ffb36b', accent2: '#5ee0d0', base: '#06141a', blobs: ['#0e6f8a', '#12403f', '#b8552e'] },
  { id: 'sunset', name: 'Закат', mode: 'dark', accent: '#ff8a5c', accent2: '#ffd166', base: '#170b0d', blobs: ['#d6336c', '#f08c3a', '#5f1d3f'] },
  { id: 'ocean', name: 'Океан', mode: 'dark', accent: '#4cc9ff', accent2: '#2ee6c8', base: '#04101c', blobs: ['#0057d9', '#00a6a6', '#0b2f73'] },
  { id: 'forest', name: 'Лес', mode: 'dark', accent: '#9be26a', accent2: '#e8d36a', base: '#07110b', blobs: ['#1f7a4a', '#6f9a2a', '#0f4c3a'] },
  { id: 'sakura', name: 'Сакура', mode: 'dark', accent: '#ff8fb8', accent2: '#ffc9a3', base: '#180c12', blobs: ['#c2416f', '#e88a7a', '#5a2440'] },
  { id: 'neon', name: 'Неон', mode: 'dark', accent: '#d4ff3d', accent2: '#ff4fd8', base: '#07080c', blobs: ['#e0149f', '#00c08b', '#1a2bd6'] },
  { id: 'graphite', name: 'Графит', mode: 'dark', accent: '#f1f1f4', accent2: '#9aa3b0', base: '#0b0c0f', blobs: ['#3a3d47', '#22242b', '#565a66'] },
  { id: 'amber', name: 'Янтарь', mode: 'dark', accent: '#ffb020', accent2: '#ff7847', base: '#0f0a04', blobs: ['#a8580c', '#d98a0b', '#4a1e06'] },
  { id: 'ice', name: 'Лёд', mode: 'light', accent: '#1f6feb', accent2: '#0aa5c2', base: '#e6edf7', blobs: ['#9cc4ff', '#b5ecf5', '#d9d0ff'] },
  { id: 'peach', name: 'Персик', mode: 'light', accent: '#e4572e', accent2: '#c98a12', base: '#f9ede3', blobs: ['#ffc4a3', '#ffd3dc', '#ffe6a6'] },
];
export const FONTS = {
  Manrope: '"Manrope", -apple-system, "Segoe UI", system-ui, sans-serif',
  Unbounded: '"Unbounded", "Manrope", sans-serif',
  Segoe: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
  Serif: 'Georgia, "Times New Roman", serif',
  Soledago: '"Soledago", "Manrope", sans-serif',
  Mono: '"SF Mono", Menlo, "Cascadia Code", Consolas, monospace',
};

const mqDark = matchMedia('(prefers-color-scheme: dark)');
const mqMotion = matchMedia('(prefers-reduced-motion: reduce)');
mqDark.addEventListener('change', () => { if (S.settings?.theme.mode === 'system') emit('settings', 'theme'); });
mqMotion.addEventListener('change', () => { if (S.settings) applyTheme(); });
export const skinOf = () => SKINS[S.settings.theme.skin] || SKINS.liquid;
export function isLight() { const m = S.settings.theme.mode; return m === 'system' ? !mqDark.matches : m === 'light'; }

// цвет, читаемый на фоне темы: двигаем светлоту, пока не хватит контраста
export function readable(hex, light) {
  const [h, s0] = rgbToHsl(...hexToRgb(hex)); const s = clamp(s0, 0.35, 0.92);
  let l = light ? 0.42 : 0.7, rgb = hslToRgb(h, s, l);
  for (let k = 0; k < 16; k++) { const lm = luminance(rgb); if (light ? lm <= 0.14 : lm >= 0.4) break; l += light ? -0.025 : 0.02; rgb = hslToRgb(h, s, l); }
  return rgbToHex(...rgb);
}
const reTone = (hex, sMul, l) => { const [h, s] = rgbToHsl(...hexToRgb(hex)); return rgbToHex(...hslToRgb(h, clamp(s * sMul, 0, 1), l)); };
// палитра пресета в нужном режиме: пресет записан в одном режиме, второй выводим сами
export function paletteFor(t, light) {
  const src = { accent: t.accent, accent2: t.accent2, base: t.base, blobs: t.blobs };
  if ((t.paletteMode || 'dark') === (light ? 'light' : 'dark')) return src;
  return light
    ? { base: reTone(t.base, 0.45, 0.94), blobs: t.blobs.map((c) => reTone(c, 0.85, 0.8)), accent: readable(t.accent, true), accent2: readable(t.accent2, true) }
    : { base: reTone(t.base, 0.6, 0.06), blobs: t.blobs.map((c) => reTone(c, 0.9, 0.32)), accent: readable(t.accent, false), accent2: readable(t.accent2, false) };
}
const TOKENS = ['fg', 'surface', 'surface2', 'field', 'line', 'knob', 'tipBg', 'tipFg', 'danger', 'shadow', 'onAccent'];
const kebab = (k) => k.replace(/[A-Z0-9]+/g, (m) => '-' + m.toLowerCase());

export function currentAccents() {
  const t = S.settings.theme, sk = skinOf(), light = isLight();
  // у стилей со своими цветами пользователь может заменить акценты (theme.skinColors[id]), фон остаётся стилевым
  const o = sk.ownColors ? t.skinColors?.[sk.id] : null;
  const own = sk.ownColors ? sk.palette[light ? 'light' : 'dark'] : null;
  const pal = sk.ownColors ? { accent: o?.accent ? readable(o.accent, light) : own.accent, accent2: o?.accent2 ? readable(o.accent2, light) : own.accent2 } : paletteFor(t, light);
  const cover = sk.ownColors ? !!o?.cover : t.coverAccent && sk.coverAccent !== false;
  const mono = sk.ownColors ? !!o?.mono : t.mono;
  const live = cover && S.live.accent;
  const accent = live ? S.live.accent : pal.accent;
  // «один цвет»: второй цвет — тот же тон, только глубже/светлее, стиль держится на одном цвете
  if (mono) return { accent, accent2: monoShade(accent, light) };
  return { accent, accent2: live ? S.live.accent2 : pal.accent2 || pal.accent };
}
export function monoShade(hex, light) { const [h, s, l] = rgbToHsl(...hexToRgb(hex)); return rgbToHex(...hslToRgb(h, clamp(s * 0.75, 0, 1), clamp(light ? l - 0.14 : l + 0.12, 0.12, 0.88))); }
// пятна фона из одного цвета: тёмное, среднее и приглушённое пятно того же тона
const monoBlobs = (hex, light) => light ? [reTone(hex, 0.8, 0.78), reTone(hex, 0.55, 0.86), reTone(hex, 0.4, 0.72)] : [reTone(hex, 0.9, 0.34), reTone(hex, 0.6, 0.2), reTone(hex, 0.75, 0.46)];
export function applyTheme() {
  const t = S.settings.theme, L = S.settings.layout, html = document.documentElement, r = html.style, b = document.body.classList;
  const sk = skinOf(), light = isLight(), mode = light ? 'light' : 'dark';
  const p = { ...SKINS.classic.palette[mode], ...sk.palette[mode] };
  const pal = sk.ownColors ? { base: p.bg, blobs: p.blobs || [p.bg, p.bg, p.bg] } : paletteFor(t, light);
  const { accent, accent2 } = currentAccents();
  if (t.mono && !sk.ownColors) pal.blobs = monoBlobs(accent, light);
  r.setProperty('--accent', accent); r.setProperty('--accent2', accent2);
  r.setProperty('--accent-rgb', hexToRgb(accent).join(','));
  r.setProperty('--accent2-rgb', hexToRgb(accent2).join(','));
  r.setProperty('--on-accent', p.onAccent || (luminance(hexToRgb(accent)) > 0.36 ? '#0b0d10' : '#ffffff'));
  r.setProperty('--base', pal.base);
  pal.blobs.forEach((c, i) => r.setProperty(`--b${i + 1}`, c));
  for (const k of TOKENS) { if (k === 'onAccent') continue; if (p[k]) r.setProperty('--' + kebab(k), p[k]); else r.removeProperty('--' + kebab(k)); }
  r.setProperty('--blur', t.glassBlur + 'px');
  r.setProperty('--sat', t.saturation + '%');
  r.setProperty('--glass-op', t.glassOpacity);
  r.setProperty('--r', (t.radius ?? sk.radius ?? 16) + 'px');
  r.setProperty('--dim', t.bgDim);
  r.setProperty('--bg-blur', t.bgBlur + 'px');
  // загруженные шрифты: @font-face на каждый, имя семейства = id
  let ff = document.getElementById('user-fonts');
  if (!ff) { ff = document.createElement('style'); ff.id = 'user-fonts'; document.head.appendChild(ff); }
  const uf = t.userFonts || [], css = uf.map((f) => `@font-face{font-family:"${f.id}";src:url("app://font/${encodeURIComponent(f.file)}");font-display:swap}`).join('\n');
  if (ff.textContent !== css) ff.textContent = css;
  const own = uf.find((f) => f.id === t.font), chosen = own ? `"${own.id}", ${FONTS.Manrope}` : FONTS[t.font];
  r.setProperty('--font', chosen || FONTS[sk.fonts?.ui] || sk.fonts?.ui || FONTS.Manrope);
  // свой шрифт пользователя меняет и заголовки, иначе выбор в стилях с дисплейным шрифтом незаметен
  r.setProperty('--display', chosen || sk.fonts?.display || 'var(--font)');
  const reduce = t.motion === 'reduce' || (t.motion === 'system' && mqMotion.matches);
  Object.assign(html.dataset, {
    skin: sk.id, theme: mode, nav: L.nav, navAxis: /top|bottom/.test(L.nav) ? 'h' : 'v', rail: String(!!L.rail), dock: L.dock, dockAxis: /top|bottom/.test(L.dock) ? 'h' : 'v', float: String(!!L.float), density: L.density,
    motion: reduce ? 'reduce' : 'full', translucent: String(t.translucency !== false), chroma: String(t.chroma !== false), glass: String(!!sk.glass),
  });
  html.style.colorScheme = mode;
  b.toggle('light', light); b.toggle('dark', !light);
  b.toggle('anim-bg', !!t.animateBg && !reduce); b.toggle('grain', !!t.grain);
  for (const k of ['mesh', 'cover', 'image', 'video', 'solid']) b.toggle('bg-' + k, t.bgType === k);
  let tag = document.getElementById('user-css');
  if (!tag) { tag = document.createElement('style'); tag.id = 'user-css'; }
  document.head.appendChild(tag); // свой CSS всегда последним
  tag.textContent = t.customCss || '';
  window.api.setZoom?.(t.scale || 1);
  emit('theme');
}
