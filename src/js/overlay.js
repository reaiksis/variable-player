// Плашка «сейчас играет»: данные приходят из главного процесса.
// В режиме чёлки окно пропускает клики насквозь; когда курсор доходит до капсулы,
// просим главный процесс ловить мышь и раскрываем панель.
const $ = (id) => document.getElementById(id);
const card = $('card'), island = $('island');
const PLAY = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12.1-7.4a1 1 0 0 0 0-1.7L8.52 3.75A1 1 0 0 0 7 4.6z"/></svg>`;
const PAUSE = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="currentColor"><rect x="5.5" y="4" width="4.6" height="16" rx="1.4"/><rect x="13.9" y="4" width="4.6" height="16" rx="1.4"/></svg>`;
const NOTE = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`;
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let np = null, mode = 'card', bar = 37, pill = 200, state = 'idle', peekTimer = 0, leaveTimer = 0, raf = 0;

function setCover(el, size) { el.style.backgroundImage = np?.cover ? `url('${np.cover}')` : ''; el.innerHTML = np?.cover ? '' : NOTE(size); }
function position() { if (!np) return 0; return Math.min(np.dur || 0, (np.pos || 0) + (np.playing ? (Date.now() - np.at) / 1000 : 0)); }
function tick() {
  raf = 0;
  const p = position(), k = np?.dur ? p / np.dur : 0;
  document.querySelectorAll('.fill').forEach((f) => { f.style.width = (k * 100).toFixed(2) + '%'; });
  $('tCur').textContent = fmt(p); $('tDur').textContent = fmt(np?.dur);
  const live = mode === 'card' ? card.classList.contains('show') : state === 'full';
  if (live && np?.playing) raf = requestAnimationFrame(tick);
}
const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

// размеры капсулы по состоянию; ширина «ушей» добавляется к выреза, пока играет музыка
function layout() {
  const has = !!np?.id;
  island.classList.toggle('empty', !has);
  island.classList.toggle('is-peek', state === 'peek');
  island.classList.toggle('is-full', state === 'full');
  const S = { idle: [pill + 76, bar, 12], peek: [Math.max(pill + 150, 360), bar + 42, 16], full: [420, bar + 152, 20] }[state];
  island.style.setProperty('--w', (has ? S[0] : pill) + 'px');
  island.style.setProperty('--h', S[1] + 'px');
  island.style.setProperty('--r', S[2] + 'px');
  if (state === 'full') kick();
}
function go(next) { state = next; layout(); }

window.api.onOverlayData((d) => {
  np = d.np; mode = d.mode; bar = d.bar || 37; pill = d.pill || 200;
  document.body.dataset.mode = mode;
  document.body.classList.toggle('light', mode === 'card' && d.theme.mode === 'light');
  document.body.classList.toggle('playing', !!np?.playing);
  document.body.style.setProperty('--accent', d.theme.accent || '#ffb36b');
  island.style.setProperty('--bar', bar + 'px');
  if (!np) { layout(); return; }
  $('cTitle').textContent = np.title || 'Variable'; $('cArtist').textContent = np.artist || '';
  $('fTitle').textContent = np.title || 'Variable'; $('fArtist').textContent = np.artist || '';
  $('pText').innerHTML = `${esc(np.title)}${np.artist ? ` <span>· ${esc(np.artist)}</span>` : ''}`;
  setCover($('cCov'), 22); setCover($('eCov'), 12); setCover($('pCov'), 14); setCover($('fCov'), 22);
  document.querySelectorAll('.pp').forEach((b) => { b.innerHTML = np.playing ? PAUSE(b.closest('.full') ? 22 : 16) : PLAY(b.closest('.full') ? 22 : 16); });
  $('fLike').classList.toggle('liked', !!np.liked);
  card.style.setProperty('--dy', d.position?.startsWith('top') ? '-8px' : '8px');
  if (mode === 'notch') layout();
  kick();
});

window.api.onOverlayShow((o) => {
  if (mode === 'card') { requestAnimationFrame(() => { card.classList.add('show'); kick(); }); return; }
  if (state === 'full') return; // уже раскрыта под курсором
  go('peek'); clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { if (state === 'peek') go('idle'); }, (o?.duration || 4) * 1000);
});
window.api.onOverlayHide(() => { if (mode === 'card') card.classList.remove('show'); else if (state === 'peek') go('idle'); });

// карточка: наведение держит её на экране
card.addEventListener('mouseenter', () => window.api.overlayHover(true));
card.addEventListener('mouseleave', () => window.api.overlayHover(false));
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cmd]');
  if (b) return window.api.overlayCmd(b.dataset.cmd);
  if (mode === 'card' && e.target.closest('.card')) window.api.overlayCmd('show');
});

let hovering = false;
// главный процесс сам следит за курсором у выреза и говорит, когда раскрыться
window.api.onNotchHover?.((open) => {
  if (mode !== 'notch') return;
  clearTimeout(leaveTimer); clearTimeout(peekTimer);
  hovering = open; go(open ? 'full' : 'idle');
});

// для сценариев самопроверки
window.__ov = { go: (s) => go(s), state: () => state };
