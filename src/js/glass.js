// Жидкое стекло: настоящее преломление фона у кромки панелей.
// Каждой стеклянной панели — свой SVG-фильтр с картой смещения под её размер и радиус.
// Карта = «выпуклая линза»: в центре фон проходит как есть, к краю всё сильнее загибается,
// как свет в толстом скруглённом стекле. Каналы R/G/B смещаются чуть по-разному — радужная кромка.
import { S, skinOf } from './core.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(NS, 'svg');
svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
const items = new Map(); // el -> { id, filter, w, h, r, key }
let seq = 0, enabled = false, timer = 0;
const dirty = new Set();

function on() {
  const t = S.settings.theme, html = document.documentElement;
  return !!skinOf().glass && t.translucency !== false && t.lens > 0 && html.dataset.motion !== 'off'
    && !matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

// карта смещения в половинном разрешении: она гладкая, feImage растянет без потерь
// mag > 0 — линза-лупа (капля навигации): всё под ней чуть увеличено, к краю сильнее
function makeMap(w, h, r, bezel, mag = 0) {
  const k = 0.5, cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const g = c.getContext('2d'), img = g.createImageData(cw, ch), d = img.data;
  const hx = w / 2, hy = h / 2, rr = Math.min(r, hx, hy), B = Math.max(4, Math.min(bezel, hx, hy));
  for (let y = 0; y < ch; y++) {
    const py = (y + 0.5) / k - hy;
    for (let x = 0; x < cw; x++) {
      const px = (x + 0.5) / k - hx;
      // расстояние до кромки скруглённого прямоугольника и нормаль наружу
      const qx = Math.abs(px) - (hx - rr), qy = Math.abs(py) - (hy - rr);
      let dist, nx, ny;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; dist = rr - l; nx = (qx / l) * Math.sign(px); ny = (qy / l) * Math.sign(py); }
      else if (qx > qy) { dist = rr - qx; nx = Math.sign(px); ny = 0; }
      else { dist = rr - qy; nx = 0; ny = Math.sign(py); }
      let m = 0;
      if (dist < B) { const u = Math.max(0, dist) / B; m = Math.pow(1 - u, 2.4); } // профиль линзы: крутой у края, плоский внутри
      const i = (y * cw + x) * 4;
      // выборка внутрь панели: кромка показывает сжатый фон из-под стекла, как толстая линза
      const lx = mag * px / hx, ly = mag * py / hy;
      d[i] = 128 - Math.max(-1, Math.min(1, nx * m + lx)) * 127; d[i + 1] = 128 - Math.max(-1, Math.min(1, ny * m + ly)) * 127; d[i + 2] = Math.round(Math.min(1, m * 1.4) * 255); d[i + 3] = 255; // B — сила кромки, по ней размываем край линзы
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

function el2(tag, attrs, parent) { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent?.appendChild(n); return n; }

function build(it, w, h, r, mag) {
  const t = S.settings.theme;
  const scale = Math.round(mag ? t.lens * 12 + 3 : t.lens * 46 + 6), blur = mag ? 0.6 : Math.max(0, t.glassBlur / 2), sat = (t.saturation || 100) / 100;
  const bezel = Math.max(16, Math.min(34, r * 1.1));
  const key = [w, h, r, scale, blur, sat, t.chroma, mag].join('|');
  if (it.key === key) return; it.key = key;
  const f = it.filter; f.textContent = '';
  f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
  f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
  el2('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: blur, result: 'b' }, f);
  el2('feImage', { href: makeMap(w, h, r, mag ? Math.min(14, h / 3.4) : bezel, mag), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'm' }, f);
  const disp = (s, res) => el2('feDisplacementMap', { in: 'b', in2: 'm', scale: s, xChannelSelector: 'R', yChannelSelector: 'G', result: res }, f);
  if (t.chroma) {
    const ch = (inp, row, res) => el2('feColorMatrix', { in: inp, type: 'matrix', values: row, result: res }, f);
    const sp = mag ? 0.1 : 0.32; disp(scale * (1 + sp), 'dr'); disp(scale, 'dg'); disp(scale * (1 - sp), 'db');
    ch('dr', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'r');
    ch('dg', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'g');
    ch('db', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'bb');
    el2('feComposite', { in: 'r', in2: 'g', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' }, f);
    el2('feComposite', { in: 'rg', in2: 'bb', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'd' }, f);
  } else disp(scale, 'd');
  if (mag) {
    // капля: у кромки содержимое под ней (буквы, иконки) расплывается, как в толстом стекле
    el2('feGaussianBlur', { in: 'd', stdDeviation: 2.2, result: 'db' }, f);
    el2('feColorMatrix', { in: 'm', type: 'matrix', values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0', result: 'edge' }, f);
    el2('feComposite', { in: 'db', in2: 'edge', operator: 'in', result: 'de' }, f);
    const mg = el2('feMerge', { result: 'd2' }, f); el2('feMergeNode', { in: 'd' }, mg); el2('feMergeNode', { in: 'de' }, mg);
    el2('feColorMatrix', { in: 'd2', type: 'saturate', values: sat }, f);
  } else el2('feColorMatrix', { in: 'd', type: 'saturate', values: sat }, f);
}

function update(el) {
  const it = items.get(el); if (!it) return;
  if (!enabled || !el.isConnected || el.offsetParent === null && getComputedStyle(el).position !== 'fixed') { el.style.removeProperty('--lg'); return; }
  const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
  if (w < 8 || h < 8) return;
  const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  build(it, w, h, r, el.classList.contains('nav-blob') ? 0.35 : 0);
  el.style.setProperty('--lg', `url(#${it.id})`);
}
function flush() { timer = 0; for (const el of dirty) update(el); dirty.clear(); }
function schedule(el) { dirty.add(el); if (!timer) timer = setTimeout(flush, 90); }

const ro = new ResizeObserver((entries) => { for (const e of entries) schedule(e.target); });

export function track(el) {
  if (items.has(el)) return;
  const id = 'lg' + ++seq, filter = el2('filter', { id }, svg);
  items.set(el, { id, filter, key: '' });
  ro.observe(el); schedule(el);
}

function untrack(el) {
  const it = items.get(el); if (!it) return;
  ro.unobserve(el); it.filter.remove(); items.delete(el); dirty.delete(el);
}

export function initGlass() {
  document.body.appendChild(svg);
  document.querySelectorAll('.glass, .nav-blob').forEach(track);
  // меню и модалки появляются позже
  new MutationObserver((ms) => { for (const m of ms) { for (const n of m.removedNodes) if (n.nodeType === 1 && !n.isConnected) { untrack(n); n.querySelectorAll?.('.glass, .nav-blob').forEach(untrack); } for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('.glass, .nav-blob')) track(n); n.querySelectorAll?.('.glass, .nav-blob').forEach(track); } } })
    .observe(document.body, { childList: true, subtree: true });
  // блик следует за курсором: свет «скользит» по кромке
  let raf = 0, mx = 0.3, my = 0;
  addEventListener('pointermove', (e) => {
    mx = e.clientX / innerWidth; my = e.clientY / innerHeight;
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; const s = document.documentElement.style; s.setProperty('--lx', mx.toFixed(3)); s.setProperty('--ly', my.toFixed(3)); s.setProperty('--la', (110 + (mx - 0.5) * 70).toFixed(1) + 'deg'); });
  }, { passive: true });
  refreshGlass();
}

export function refreshGlass() {
  enabled = on();
  document.documentElement.dataset.lens = String(enabled);
  for (const el of items.keys()) { items.get(el).key = ''; schedule(el); }
}
// панель стала видимой (меню, настройки): пересчитать сразу
export function kick(el) { if (items.has(el)) schedule(el); }
