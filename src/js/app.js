// Variable — логика интерфейса: библиотека, очередь, док, «Сейчас играет», меню
import { $, $$, S, IS_MAC, mod, clamp, esc, fmtTime, fmtTotal, plural, debounce, mediaURL, coverURL, on, saveSettings, saveLibrary, applyTheme, coverColors, isLight, emit, SKINS } from './core.js';
import { icon, hydrateIcons } from './icons.js';
import { audio, ensureAudio, applyEQ, addVizTarget, kickViz, refreshVizColors, vizState, setNPGeometry } from './audio.js';
import { initGlass, refreshGlass, track as trackGlass } from './glass.js';
import { initSettings, openSettings, closeSettings, settingsOpen } from './settings.js';

const api = window.api;
let ROW = 58; // высота строки, берётся из --row-h (плотность списка)
audio.addEventListener('seeked', () => sendNP());
audio.addEventListener('loadedmetadata', () => sendNP());
const byId = new Map();
let favSet = new Set();
const missing = new Set();
const P = { queue: [], base: [], idx: -1, cur: null, playing: false, errors: 0, pendingPos: 0 };
const V = { key: 'all', query: '', sort: { by: 'added', dir: 1 }, list: [], sel: new Set(), anchor: -1, lastStart: -1, lastEnd: -1 };
const NO_ARTIST = 'Неизвестный исполнитель', NO_ALBUM = 'Без альбома';

const el = {};
for (const id of ['sidebar', 'plList', 'cntAll', 'cntFav', 'viewTitle', 'viewSub', 'btnBack', 'search', 'btnPlayAll', 'btnShuffleAll', 'btnAdd', 'scanBar', 'scanFill', 'scanText',
  'listHead', 'scroller', 'spacer', 'rows', 'grid', 'empty', 'vizMain', 'np', 'vizNP', 'npClose', 'npCover', 'npArt', 'npTitle', 'npArtist', 'npQueue', 'npFull', 'npBg', 'npCtl', 'dock', 'dCover', 'dTitle', 'dArtist', 'dLike',
  'btnShuffle', 'btnPrev', 'btnPlay', 'btnNext', 'btnRepeat', 'seek', 'tCur', 'tDur', 'btnViz', 'btnEq', 'btnQueue', 'btnMute', 'vol', 'mini', 'mBg', 'mCover', 'mTitle', 'mArtist', 'mPlay', 'mLike', 'mProg', 'vizMini',
  'menu', 'modal', 'toasts', 'drop', 'btnMax', 'btnNewPl', 'btnPlMenu', 'btnSettings', 'bgCoverA', 'bgCoverB', 'bgImage', 'bgVideo']) el[id] = document.getElementById(id);

// ---------- мелкие помощники ----------
const artHTML = (t, size = 18) => (t && t.cover ? `style="background-image:url('${coverURL(t.cover)}')">` : `>${icon('music', size)}`);
const setArt = (node, t, size) => { node.style.backgroundImage = t && t.cover ? `url('${coverURL(t.cover)}')` : ''; node.innerHTML = t && t.cover ? '' : icon('music', size); };
const artistOf = (t) => t.artist || NO_ARTIST, albumOf = (t) => t.album || NO_ALBUM;
function reindex() { byId.clear(); for (const t of S.lib.tracks) byId.set(t.id, t); favSet = new Set(S.lib.favorites); }
function shuffled(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function toast(msg, opts = {}) {
  const n = document.createElement('div'); n.className = 'toast'; n.innerHTML = `<span>${esc(msg)}</span>`;
  if (opts.action) { const b = document.createElement('button'); b.textContent = opts.action; b.onclick = () => { opts.fn(); close(); }; n.append(b); }
  el.toasts.append(n);
  while (el.toasts.children.length > 3) el.toasts.firstChild.remove();
  const close = () => { n.classList.add('out'); setTimeout(() => n.remove(), 260); };
  setTimeout(close, opts.ms || (opts.action ? 6000 : 2800));
}
export function ask({ title, text = '', input = false, value = '', ok = 'Готово', danger = false, placeholder = '' }) {
  ask.pending?.(); // новый вопрос закрывает прежний, иначе его обещание висит вечно
  return new Promise((resolve) => {
    ask.pending = () => resolve(null);
    el.modal.innerHTML = `<div class="modal glass" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${input ? `<input type="text" maxlength="80" placeholder="${esc(placeholder)}">` : ''}
      <div class="modal-btns"><button class="btn plain" data-r="0">Отмена</button><button class="btn plain ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button></div></div>`;
    el.modal.hidden = false;
    const inp = $('input', el.modal);
    if (inp) { inp.value = value; inp.focus(); inp.select(); } else $('[data-r="1"]', el.modal).focus();
    const done = (yes) => { if (yes && input && !inp.value.trim()) { inp.focus(); return; } el.modal.hidden = true; el.modal.onclick = el.modal.onkeydown = null; ask.pending = null; resolve(yes ? (input ? inp.value.trim() : true) : null); };
    el.modal.onclick = (e) => { if (e.target === el.modal) done(false); const r = e.target.closest('[data-r]'); if (r) done(r.dataset.r === '1'); };
    el.modal.onkeydown = (e) => {
      if (e.key === 'Escape') done(false);
      else if (e.key === 'Enter') { e.preventDefault(); done(e.target.dataset?.r !== '0'); }
      else if (e.key === 'Tab') { const f = $$('input, button', el.modal), i = f.indexOf(document.activeElement); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); e.preventDefault(); }
      e.stopPropagation();
    };
  });
}

// ---------- меню ----------
// anchor — прямоугольник кнопки: меню встаёт под ней по правому краю, а если внизу тесно — над ней
function openMenu(items, x, y, anchor) {
  el.menu.innerHTML = items.map((it, i) => it === '-' ? '<div class="mi-sep"></div>' : it.label && !it.fn ? `<div class="mi-label">${esc(it.label)}</div>`
    : `<button class="mi${it.danger ? ' danger' : ''}" role="menuitem" data-i="${i}">${icon(it.icon || 'check', 17)}<span>${esc(it.label)}</span></button>`).join('');
  el.menu.hidden = false;
  const r = el.menu.getBoundingClientRect();
  if (anchor) { x = anchor.right - r.width; y = anchor.bottom + 4 + r.height > innerHeight - 8 ? anchor.top - 4 - r.height : anchor.bottom + 4; }
  el.menu.style.left = clamp(x, 8, innerWidth - r.width - 8) + 'px';
  el.menu.style.top = clamp(y, 8, innerHeight - r.height - 8) + 'px';
  el.menu.onclick = (e) => { const b = e.target.closest('.mi'); if (b) { closeMenu(); items[+b.dataset.i].fn(); } };
  $('.mi', el.menu)?.focus({ preventScroll: true });
}
function closeMenu() { el.menu.hidden = true; }
addEventListener('pointerdown', (e) => { if (!el.menu.hidden && !el.menu.contains(e.target)) closeMenu(); }, true);
addEventListener('blur', closeMenu);
el.menu.addEventListener('keydown', (e) => {
  const items = $$('.mi', el.menu), i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { items[(i + 1) % items.length]?.focus(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { items[(i - 1 + items.length) % items.length]?.focus(); e.preventDefault(); }
  if (e.key === 'Escape') closeMenu();
  e.stopPropagation();
});

// ---------- списки ----------
function baseList(key) {
  const L = S.lib;
  if (key === 'all') return L.tracks;
  if (key === 'fav') return L.favorites.map((id) => byId.get(id)).filter(Boolean);
  if (key.startsWith('album:')) { const n = key.slice(6); return L.tracks.filter((t) => albumOf(t) === n).sort((a, b) => (a.no || 999) - (b.no || 999)); }
  if (key.startsWith('artist:')) { const n = key.slice(7); return L.tracks.filter((t) => artistOf(t) === n); }
  if (key.startsWith('pl:')) { const p = L.playlists.find((x) => x.id === key.slice(3)); return p ? p.tracks.map((id) => byId.get(id)).filter(Boolean) : []; }
  return [];
}
function computeList() {
  let l = baseList(V.key);
  const q = V.query.trim().toLowerCase();
  if (q) l = l.filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q) || t.album.toLowerCase().includes(q));
  const { by, dir } = V.sort;
  if (by !== 'added') {
    const cmp = by === 'duration' ? (a, b) => a.duration - b.duration : (a, b) => String(a[by]).localeCompare(String(b[by]), 'ru', { sensitivity: 'base', numeric: true });
    l = [...l].sort((a, b) => cmp(a, b) * dir);
  }
  V.list = l;
}
const playlistOf = (key) => S.lib.playlists.find((p) => p.id === key.slice(3));

function setView(key, keepScroll) {
  if (key.startsWith('pl:') && !playlistOf(key)) key = 'all';
  V.key = key; V.sel.clear(); V.anchor = -1;
  if (!keepScroll) el.scroller.scrollTop = 0;
  if (document.body.classList.contains('np-open')) toggleNP(false);
  render();
}
function render() {
  const key = V.key, L = S.lib, isGrid = key === 'albums' || key === 'artists';
  const sub = key.startsWith('album:') || key.startsWith('artist:');
  $$('.nav-item[data-view]').forEach((n) => n.classList.toggle('active', n.dataset.view === key || (sub && n.dataset.view === (key.startsWith('album:') ? 'albums' : 'artists'))));
  el.btnBack.hidden = !sub;
  requestAnimationFrame(moveBlob);
  el.cntAll.textContent = L.tracks.length || ''; el.cntFav.textContent = L.favorites.length || '';
  el.search.placeholder = isGrid ? (key === 'albums' ? 'Поиск альбома' : 'Поиск исполнителя') : 'Поиск';
  $$('.sortable', el.listHead).forEach((b) => { b.classList.toggle('on', b.dataset.sort === V.sort.by); b.classList.toggle('desc', V.sort.dir < 0); });

  let title = 'Все треки';
  if (key === 'fav') title = 'Избранное'; else if (key === 'albums') title = 'Альбомы'; else if (key === 'artists') title = 'Исполнители';
  else if (key.startsWith('album:')) title = key.slice(6); else if (key.startsWith('artist:')) title = key.slice(7);
  else if (key.startsWith('pl:')) title = playlistOf(key)?.name || '';
  el.viewTitle.textContent = title;

  const show = (what) => { el.spacer.hidden = what !== 'list'; el.listHead.hidden = what !== 'list'; el.grid.hidden = what !== 'grid'; el.empty.hidden = what !== 'empty'; };
  const playable = (n) => { el.btnPlayAll.disabled = !n; el.btnShuffleAll.disabled = !n; el.btnPlayAll.hidden = el.btnShuffleAll.hidden = isGrid; };
  if (!L.tracks.length) {
    show('empty'); playable(0); el.viewSub.textContent = '';
    el.empty.innerHTML = `<div class="empty-art">${icon('music', 40)}</div><h2>Здесь будет твоя музыка</h2><p>Перетащи в окно файлы или целую папку. Variable запомнит их, подтянет обложки и теги.</p>
      <div class="empty-btns"><button class="btn primary" data-add="folder">${icon('folder', 16)}<span>Добавить папку</span></button><button class="btn" data-add="files">${icon('file', 16)}<span>Добавить файлы</span></button></div>`;
    return;
  }
  if (isGrid) return renderGrid(show, playable);
  computeList();
  const n = V.list.length;
  playable(n);
  el.viewSub.textContent = n ? `${plural(n, 'трек', 'трека', 'треков')}, ${fmtTotal(V.list.reduce((s, t) => s + (t.duration || 0), 0))}` : '';
  if (!n) {
    show('empty');
    const msg = V.query ? ['Ничего не нашлось', `По запросу «${V.query}» нет треков. Проверь написание${key === 'all' ? '' : ' или поищи во всех треках'}.`]
      : key === 'fav' ? ['В избранном пока пусто', 'Нажми на сердечко у трека, и он появится здесь.']
      : key.startsWith('pl:') ? ['Плейлист пока пуст', 'Перетащи сюда треки из списка или добавь их через меню трека.'] : ['Здесь пусто', ''];
    el.empty.innerHTML = `<h2>${esc(msg[0])}</h2><p>${esc(msg[1])}</p>`;
    return;
  }
  show('list');
  renderRows(true);
}
function rowHTML(t, i) {
  const cur = P.cur && P.cur.id === t.id;
  return `<div class="row${cur ? ' cur' : ''}${V.sel.has(t.id) ? ' sel' : ''}${missing.has(t.id) ? ' missing' : ''}" data-i="${i}" draggable="true">
<div class="c-num"><span class="n">${i + 1}</span><span class="eqi"><i></i><i></i><i></i></span><button class="rp" data-act="play" tabindex="-1" aria-label="Играть">${icon(cur && P.playing ? 'pause' : 'play', 15)}</button></div>
<div class="c-title"><div class="cv" ${artHTML(t)}</div><div class="tt"><div class="t">${esc(t.title)}</div><div class="a">${esc(artistOf(t))}</div></div></div>
<div class="c-album">${t.album ? esc(t.album) : '<span class="c-none">—</span>'}</div>
<button class="ib sm c-like like${favSet.has(t.id) ? ' on' : ''}" data-act="like" tabindex="-1" aria-label="В избранное">${icon('heart', 16)}</button>
<div class="c-dur">${t.duration ? fmtTime(t.duration) : ''}</div>
<button class="ib sm c-more" data-act="more" tabindex="-1" aria-label="Действия с треком">${icon('more', 16)}</button></div>`;
}
function renderRows(force) {
  if (el.spacer.hidden) return;
  const n = V.list.length;
  el.spacer.style.height = n * ROW + 'px';
  const top = el.scroller.scrollTop - 4;
  const start = Math.max(0, Math.floor(top / ROW) - 6), end = Math.min(n, Math.ceil((top + el.scroller.clientHeight) / ROW) + 6);
  if (!force && start === V.lastStart && end === V.lastEnd) return;
  V.lastStart = start; V.lastEnd = end;
  let html = ''; for (let i = start; i < end; i++) html += rowHTML(V.list[i], i);
  el.rows.style.transform = `translateY(${start * ROW}px)`;
  el.rows.innerHTML = html;
}
function renderGrid(show, playable) {
  const albums = V.key === 'albums', groups = new Map();
  for (const t of S.lib.tracks) {
    const k = albums ? albumOf(t) : artistOf(t);
    let g = groups.get(k); if (!g) groups.set(k, g = { name: k, n: 0, t: null, artists: new Set() });
    g.n++; if (!g.t || (!g.t.cover && t.cover)) g.t = t; g.artists.add(artistOf(t));
  }
  const q = V.query.trim().toLowerCase();
  const unknown = (g) => (g.name === NO_ALBUM || g.name === NO_ARTIST ? 1 : 0);
  const list = [...groups.values()].filter((g) => !q || g.name.toLowerCase().includes(q)).sort((a, b) => unknown(a) - unknown(b) || a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' }));
  playable(0);
  el.viewSub.textContent = albums ? plural(list.length, 'альбом', 'альбома', 'альбомов') : plural(list.length, 'исполнитель', 'исполнителя', 'исполнителей');
  if (!list.length) { show('empty'); el.empty.innerHTML = `<h2>Ничего не нашлось</h2><p>${esc(`По запросу «${V.query}» ничего нет.`)}</p>`; return; }
  show('grid');
  el.grid.innerHTML = list.map((g) => `<button class="card${albums ? '' : ' round'}" data-open="${esc((albums ? 'album:' : 'artist:') + g.name)}"><div class="card-art" ${artHTML(g.t, 34)}</div><b>${esc(g.name)}</b><span>${albums ? esc(g.artists.size > 1 ? 'Разные исполнители' : [...g.artists][0]) : plural(g.n, 'трек', 'трека', 'треков')}</span></button>`).join('');
}
function renderPlaylists() {
  const pls = S.lib.playlists;
  el.plList.innerHTML = pls.length ? pls.map((p) => `<button class="nav-item${V.key === 'pl:' + p.id ? ' active' : ''}" data-view="pl:${p.id}" title="${esc(p.name)}">${icon('playlist')}<span>${esc(p.name)}</span><em>${p.tracks.length || ''}</em></button>`).join('')
    : '<div class="pl-empty">Собери свой первый плейлист кнопкой «+»</div>';
}

// ---------- выбор и действия с треками ----------
function selectedTracks() { return V.list.filter((t) => V.sel.has(t.id)); }
function selectRow(i, e) {
  const t = V.list[i]; if (!t) return;
  if (e.shiftKey && V.anchor >= 0) { V.sel.clear(); const [a, b] = [Math.min(V.anchor, i), Math.max(V.anchor, i)]; for (let k = a; k <= b; k++) V.sel.add(V.list[k].id); }
  else if (mod(e)) { V.sel.has(t.id) ? V.sel.delete(t.id) : V.sel.add(t.id); V.anchor = i; }
  else { V.sel.clear(); V.sel.add(t.id); V.anchor = i; }
  renderRows(true);
}
function toggleFav(id, node) {
  if (!id) return;
  if (favSet.has(id)) { favSet.delete(id); S.lib.favorites = S.lib.favorites.filter((x) => x !== id); }
  else { favSet.add(id); S.lib.favorites.unshift(id); }
  saveLibrary();
  if (V.key === 'fav') render(); else { renderRows(true); el.cntFav.textContent = S.lib.favorites.length || ''; }
  updateLike(true); sendNP();
  if (node) { /* анимация на конкретной кнопке не нужна: список перерисован */ }
}
function updateLike(pop) {
  const on = !!(P.cur && favSet.has(P.cur.id));
  for (const b of [el.dLike, el.mLike]) { b.classList.toggle('on', on); if (pop && on) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } }
  el.dLike.setAttribute('aria-pressed', on);
}
async function newPlaylist(trackIds = []) {
  const name = await ask({ title: 'Новый плейлист', input: true, placeholder: 'Название', ok: 'Создать' });
  if (!name) return null;
  const p = { id: Math.random().toString(36).slice(2, 10), name, tracks: [...trackIds] };
  S.lib.playlists.push(p); saveLibrary(); renderPlaylists();
  toast(trackIds.length ? `Плейлист «${name}» создан, добавлено: ${trackIds.length}` : `Плейлист «${name}» создан`);
  return p;
}
function addToPlaylist(p, ids) {
  const have = new Set(p.tracks), fresh = ids.filter((id) => !have.has(id));
  p.tracks.push(...fresh); saveLibrary(); renderPlaylists();
  toast(fresh.length ? `Добавлено в «${p.name}»: ${fresh.length}` : `Уже в плейлисте «${p.name}»`);
  if (V.key === 'pl:' + p.id) render();
}
function removeFromLibrary(ids) {
  const snap = { tracks: S.lib.tracks, favorites: S.lib.favorites, playlists: JSON.stringify(S.lib.playlists) };
  const rm = new Set(ids);
  S.lib.tracks = S.lib.tracks.filter((t) => !rm.has(t.id));
  S.lib.favorites = S.lib.favorites.filter((id) => !rm.has(id));
  for (const p of S.lib.playlists) p.tracks = p.tracks.filter((id) => !rm.has(id));
  const curId = P.cur?.id, oldIdx = P.idx, wasPlaying = P.playing, snapQueue = P.queue.slice();
  P.queue = P.queue.filter((id) => !rm.has(id)); P.base = P.base.filter((id) => !rm.has(id));
  P.idx = curId ? P.queue.indexOf(curId) : -1;
  reindex(); saveLibrary(); V.sel.clear(); renderPlaylists();
  if (curId && rm.has(curId)) { // убрали то, что играет: переходим к следующему или останавливаемся
    if (P.queue.length) { const before = snapQueue.slice(0, Math.max(oldIdx, 0)).filter((id) => !rm.has(id)).length; P.idx = Math.min(before, P.queue.length - 1); loadCurrent(wasPlaying); }
    else { audio.pause(); audio.removeAttribute('src'); audio.load(); P.cur = null; P.idx = -1; onTrackChange(); updatePlayState(); if (document.body.classList.contains('np-open')) toggleNP(false); }
  }
  render(); renderQueue();
  toast(`Убрано из библиотеки: ${ids.length}. Файлы на диске остались`, {
    action: 'Вернуть', fn: () => { S.lib.tracks = snap.tracks; S.lib.favorites = snap.favorites; S.lib.playlists = JSON.parse(snap.playlists); reindex(); saveLibrary(); renderPlaylists(); render(); },
  });
}
function removeFromPlaylist(ids) {
  const p = playlistOf(V.key); if (!p) return;
  const rm = new Set(ids), before = p.tracks.slice();
  p.tracks = p.tracks.filter((id) => !rm.has(id)); saveLibrary(); renderPlaylists(); V.sel.clear(); render();
  toast(`Убрано из плейлиста: ${ids.length}`, { action: 'Вернуть', fn: () => { p.tracks = before; saveLibrary(); renderPlaylists(); render(); } });
}
function trackMenu(x, y, anchor) {
  const tracks = selectedTracks(); if (!tracks.length) return;
  const ids = tracks.map((t) => t.id), one = tracks.length === 1 ? tracks[0] : null;
  const allFav = ids.every((id) => favSet.has(id));
  const items = [];
  if (one) items.push({ icon: 'play', label: 'Играть', fn: () => playList(V.list, V.list.indexOf(one)) });
  items.push({ icon: 'playNext', label: 'Играть следующим', fn: () => enqueue(ids, true) }, { icon: 'queue', label: 'В конец очереди', fn: () => enqueue(ids, false) }, '-');
  items.push({ icon: 'heart', label: allFav ? 'Убрать из избранного' : 'В избранное', fn: () => { ids.forEach((id) => { if (favSet.has(id) === allFav) toggleFav(id); }); } });
  items.push({ label: 'Добавить в плейлист' });
  for (const p of S.lib.playlists.slice(0, 12)) items.push({ icon: 'playlist', label: p.name, fn: () => addToPlaylist(p, ids) });
  items.push({ icon: 'plus', label: 'Новый плейлист…', fn: () => newPlaylist(ids) }, '-');
  if (V.key.startsWith('pl:')) items.push({ icon: 'minus', label: 'Убрать из плейлиста', fn: () => removeFromPlaylist(ids) });
  if (one) items.push({ icon: 'reveal', label: 'Показать в папке', fn: () => api.reveal(one.path) });
  items.push({ icon: 'trash', label: 'Убрать из библиотеки', danger: true, fn: () => removeFromLibrary(ids) });
  openMenu(items, x, y, anchor);
}
function playlistMenu(p, x, y) {
  openMenu([
    { icon: 'play', label: 'Слушать', fn: () => { const l = baseList('pl:' + p.id); if (l.length) playList(l, 0); else toast('В плейлисте пока нет треков'); } },
    { icon: 'edit', label: 'Переименовать', fn: async () => { const n = await ask({ title: 'Название плейлиста', input: true, value: p.name, ok: 'Сохранить' }); if (n) { p.name = n; saveLibrary(); renderPlaylists(); render(); } } },
    '-',
    { icon: 'trash', label: 'Удалить плейлист', danger: true, fn: async () => {
      if (!(await ask({ title: `Удалить «${p.name}»?`, text: 'Плейлист исчезнет, а сами треки останутся в библиотеке.', ok: 'Удалить', danger: true }))) return;
      S.lib.playlists = S.lib.playlists.filter((x) => x !== p); saveLibrary(); renderPlaylists(); if (V.key === 'pl:' + p.id) setView('all');
    } },
  ], x, y);
}

// ---------- добавление музыки ----------
let scanning = false;
async function addPaths(paths, playAfter) {
  paths = paths.filter(Boolean);
  if (!paths.length || scanning) return;
  scanning = true; el.scanBar.hidden = false; el.scanFill.style.width = '0'; el.scanText.textContent = 'Ищу музыку…';
  try {
    const { tracks, found } = await api.scan(paths);
    let added = 0;
    for (const t of tracks) { const i = S.lib.tracks.findIndex((x) => x.id === t.id); if (i >= 0) S.lib.tracks[i] = t; else { S.lib.tracks.push(t); added++; } }
    reindex(); saveLibrary(); render();
    if (!found) toast('В выбранном нет музыкальных файлов');
    else if (!added) toast(found === 1 ? 'Этот трек уже в библиотеке' : 'Эти треки уже в библиотеке');
    else toast(`Добавлено: ${plural(added, 'трек', 'трека', 'треков')}`);
    if (playAfter && found) {
      const lower = new Set(paths.map((p) => p.toLowerCase())), l = S.lib.tracks.filter((t) => lower.has(t.path.toLowerCase()));
      if (l.length) playList(l, 0);
    } else if (P.cur) P.cur = byId.get(P.cur.id) || P.cur;
  } catch (e) { toast('Не получилось прочитать файлы. Попробуй ещё раз'); console.error(e); }
  scanning = false; el.scanBar.hidden = true;
}
api.onScanProgress(({ done, total }) => { el.scanFill.style.width = (total ? (done / total) * 100 : 0) + '%'; el.scanText.textContent = total ? `Читаю теги: ${done} из ${total}` : 'Ищу музыку…'; });
const addFolder = async () => addPaths(await api.pickFolder());
const addFiles = async () => addPaths(await api.pickFiles());
async function clearLibrary() {
  if (!(await ask({ title: 'Очистить библиотеку?', text: 'Variable забудет все треки, плейлисты и избранное. Файлы на диске останутся.', ok: 'Очистить', danger: true }))) return;
  audio.pause(); audio.removeAttribute('src'); audio.load();
  S.lib = { tracks: [], playlists: [], favorites: [] }; P.queue = []; P.base = []; P.idx = -1; P.cur = null;
  reindex(); saveLibrary(); renderPlaylists(); setView('all'); onTrackChange(); toast('Библиотека очищена');
}

// ---------- воспроизведение ----------
function playList(list, index) {
  P.base = list.map((t) => t.id);
  if (S.settings.player.shuffle) { const cur = P.base[index]; P.queue = [cur, ...shuffled(P.base.filter((_, i) => i !== index))]; P.idx = 0; }
  else { P.queue = P.base.slice(); P.idx = index; }
  loadCurrent(true);
}
function loadCurrent(autoplay, pos = 0) {
  const t = byId.get(P.queue[P.idx]); if (!t) return;
  P.cur = t; P.pendingPos = pos; S.settings.player.lastPos = pos;
  audio.src = mediaURL(t.path);
  audio.playbackRate = S.settings.player.speed || 1;
  if (autoplay) play();
  onTrackChange();
}
function play() { ensureAudio(); audio.play().catch(() => {}); }
function toggle() {
  if (!P.cur) { const l = V.list.length && !el.spacer.hidden ? V.list : S.lib.tracks; if (l.length) playList(l, 0); return; }
  audio.paused ? play() : audio.pause();
}
function next(auto) {
  if (!P.queue.length) return;
  const rep = S.settings.player.repeat;
  if (auto && rep === 'one') { audio.currentTime = 0; play(); return; }
  let i = P.idx + 1;
  if (i >= P.queue.length) { if (auto && rep !== 'all') { audio.currentTime = 0; audio.pause(); return; } i = 0; }
  P.idx = i; loadCurrent(true);
}
function prev() {
  if (!P.queue.length) return;
  if (audio.currentTime > 3 || P.idx === 0) { audio.currentTime = 0; if (audio.paused) play(); return; }
  P.idx--; loadCurrent(true);
}
function enqueue(ids, nextUp) {
  if (!P.cur) { P.queue = ids.slice(); P.base = ids.slice(); P.idx = 0; loadCurrent(true); return; }
  const cur = P.cur.id; ids = ids.filter((id) => id !== cur);
  P.queue = P.queue.filter((id) => !ids.includes(id)); P.idx = P.queue.indexOf(cur);
  if (nextUp) P.queue.splice(P.idx + 1, 0, ...ids); else P.queue.push(...ids);
  // и в исходный порядок: иначе выключение перемешивания теряет добавленное
  P.base = P.base.filter((id) => !ids.includes(id)); const bi = P.base.indexOf(cur);
  if (nextUp && bi >= 0) P.base.splice(bi + 1, 0, ...ids); else P.base.push(...ids);
  renderQueue(); toast(nextUp ? 'Сыграет следующим' : 'Добавлено в очередь');
}
function setShuffle(on) {
  S.settings.player.shuffle = on; saveSettings();
  if (P.cur) {
    const cur = P.cur.id;
    if (on) { P.queue = [cur, ...shuffled(P.queue.filter((id) => id !== cur))]; P.idx = 0; }
    else { const base = P.base.filter((id) => P.queue.includes(id)); base.push(...P.queue.filter((id) => !base.includes(id))); P.queue = base.includes(cur) ? base : P.queue; P.idx = P.queue.indexOf(cur); }
  }
  updateModes(); renderQueue();
}
function updateModes() {
  const p = S.settings.player;
  el.btnShuffle.classList.toggle('on', p.shuffle); el.btnShuffle.setAttribute('aria-pressed', p.shuffle);
  el.btnRepeat.classList.toggle('on', p.repeat !== 'off');
  el.btnRepeat.innerHTML = icon(p.repeat === 'one' ? 'repeat1' : 'repeat', 18);
  el.btnRepeat.title = p.repeat === 'one' ? 'Повтор трека' : p.repeat === 'all' ? 'Повтор очереди' : 'Повтор выключен';
  document.body.classList.toggle('viz-off', !S.settings.viz.enabled);
  el.btnViz.classList.toggle('on', S.settings.viz.enabled); el.btnViz.setAttribute('aria-pressed', S.settings.viz.enabled);
}
function setVolume(v, quiet) {
  const p = S.settings.player; p.volume = clamp(v, 0, 1); if (p.volume > 0) p.muted = false;
  applyVolume(); if (!quiet) saveSettings();
}
function applyVolume() {
  const p = S.settings.player, v = p.muted ? 0 : p.volume;
  audio.volume = v * v;
  volSlider.set(v);
  el.vol.setAttribute('aria-valuenow', Math.round(v * 100));
  el.btnMute.innerHTML = icon(v === 0 ? 'mute' : v < 0.45 ? 'volumeLow' : 'volume', 18);
}
// Бегущая строка: если название не влезает, оно медленно уезжает влево и возвращается по кругу
// (копия текста идёт следом через зазор). Влезает — обычный текст, без анимации.
const mqObs = new ResizeObserver((es) => { for (const e of es) fitMarquee(e.target); });
function marquee(node, text) {
  if (node.dataset.mq === text) return fitMarquee(node);
  node.dataset.mq = text; node.classList.add('mq-box');
  node.innerHTML = `<span class="mq-in"><span class="mq-t"></span><span class="mq-t" aria-hidden="true"></span></span>`;
  node.querySelectorAll('.mq-t').forEach((s) => { s.textContent = text; });
  if (!node._mq) { node._mq = 1; mqObs.observe(node); }
  fitMarquee(node);
}
function fitMarquee(node) {
  const t = node.querySelector('.mq-t'); if (!t) return;
  const over = t.offsetWidth > node.clientWidth + 1;
  node.classList.toggle('mq-on', over);
  if (over) { const gap = 48, d = t.offsetWidth + gap; node.style.setProperty('--mq-d', `-${d}px`); node.style.setProperty('--mq-gap', gap + 'px'); node.style.setProperty('--mq-s', (d / 38 + 2.4).toFixed(1) + 's'); }
}
function onTrackChange() {
  const t = P.cur;
  marquee(el.dTitle, t ? t.title : 'Ничего не играет');
  el.dArtist.textContent = t ? artistOf(t) : 'Перетащи музыку в окно';
  el.npTitle.textContent = t ? t.title : ''; el.npArtist.textContent = t ? [artistOf(t), t.album].filter(Boolean).join(' — ') : '';
  marquee(el.mTitle, t ? t.title : 'Variable'); el.mArtist.textContent = t ? artistOf(t) : 'Ничего не играет';
  el.npBg.style.backgroundImage = t && t.cover ? `url('${coverURL(t.cover)}')` : '';
  setArt(el.dCover, t, 22); setArt(el.npArt, t, 64); setArt(el.mCover, t, 30);
  el.mBg.style.backgroundImage = t && t.cover ? `url('${coverURL(t.cover)}')` : '';
  document.title = t ? `${t.title} — ${artistOf(t)}` : 'Variable';
  el.tDur.textContent = fmtTime(t ? t.duration : 0); el.tCur.textContent = fmtTime(P.pendingPos || 0);
  seekSlider.set(t && t.duration ? (P.pendingPos || 0) / t.duration : 0);
  setCoverBg(t && t.cover ? coverURL(t.cover) : '');
  refreshLive();
  updateLike(); renderRows(true); renderQueue(); updateSession();
  S.settings.player.lastTrack = t ? t.id : null; saveSettings();
  sendNP();
}
function refreshLive() {
  const t = P.cur, th = S.settings.theme, sk = SKINS[th.skin] || {};
  const wantCover = sk.ownColors ? !!th.skinColors?.[th.skin]?.cover : th.coverAccent;
  if (t && t.cover && wantCover) {
    coverColors(coverURL(t.cover), isLight()).then((c) => { if (P.cur !== t) return; S.live = c || {}; applyTheme(); sendNP(); });
  } else if (S.live.accent) { S.live = {}; applyTheme(); }
}
let bgFlip = false, bgUrl = null;
function setCoverBg(url) {
  if (url === bgUrl) return; bgUrl = url;
  const a = bgFlip ? el.bgCoverA : el.bgCoverB, b = bgFlip ? el.bgCoverB : el.bgCoverA; bgFlip = !bgFlip;
  if (url) { a.style.backgroundImage = `url('${url}')`; a.classList.add('on'); }
  b.classList.remove('on');
  if (!url) a.classList.remove('on');
}
function updateBg() {
  const t = S.settings.theme;
  if (t.bgType === 'image' && t.bgPath) { const u = mediaURL(t.bgPath); if (el.bgImage.dataset.p !== t.bgPath) { el.bgImage.src = u; el.bgImage.dataset.p = t.bgPath; } }
  if (t.bgType === 'video' && t.bgPath) { if (el.bgVideo.dataset.p !== t.bgPath) { el.bgVideo.src = mediaURL(t.bgPath); el.bgVideo.dataset.p = t.bgPath; } el.bgVideo.play().catch(() => {}); }
  else if (!el.bgVideo.paused) el.bgVideo.pause();
}
const sendNP = debounce(() => {
  const t = P.cur;
  api.nowPlaying({ id: t ? t.id : null, title: t ? t.title : '', artist: t ? artistOf(t) : '', cover: t && t.cover ? coverURL(t.cover) : '', playing: P.playing, liked: !!(t && favSet.has(t.id)), accent: S.live.accent || null, accent2: S.live.accent2 || null,
    // позиция с отметкой времени: плашка сама ведёт полосу, без постоянных сообщений
    pos: audio.currentTime || 0, dur: isFinite(audio.duration) ? audio.duration : (t?.duration || 0), at: Date.now() });
}, 40);
function updateSession() {
  if (!('mediaSession' in navigator)) return;
  const t = P.cur;
  navigator.mediaSession.metadata = t ? new MediaMetadata({ title: t.title, artist: artistOf(t), album: t.album || '' }) : null;
}
function updatePlayState() {
  P.playing = !audio.paused && !audio.ended;
  document.body.classList.toggle('playing', P.playing);
  const ic = P.playing ? 'pause' : 'play', label = P.playing ? 'Пауза' : 'Играть';
  el.btnPlay.innerHTML = icon(ic, 22); el.mPlay.innerHTML = icon(ic, 17);
  el.btnPlay.setAttribute('aria-label', label); el.mPlay.setAttribute('aria-label', label);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = P.playing ? 'playing' : 'paused';
  renderRows(true); sendNP(); kickViz();
}
let lastPersist = 0;
audio.addEventListener('play', updatePlayState);
audio.addEventListener('pause', () => { updatePlayState(); S.settings.player.lastPos = audio.currentTime; saveSettings(); });
audio.addEventListener('playing', () => { P.errors = 0; if (P.cur && missing.delete(P.cur.id)) renderRows(true); });
audio.addEventListener('loadedmetadata', () => {
  if (P.pendingPos && isFinite(audio.duration)) audio.currentTime = Math.min(P.pendingPos, audio.duration - 1);
  P.pendingPos = 0;
  el.tDur.textContent = fmtTime(audio.duration);
  if (P.cur && isFinite(audio.duration) && Math.abs((P.cur.duration || 0) - audio.duration) > 1) { P.cur.duration = audio.duration; saveLibrary(); }
});
audio.addEventListener('timeupdate', () => {
  const d = audio.duration || P.cur?.duration || 0, p = d ? audio.currentTime / d : 0;
  if (!seekSlider.dragging) { seekSlider.set(p); el.tCur.textContent = fmtTime(audio.currentTime); }
  el.seek.setAttribute('aria-valuetext', `${fmtTime(audio.currentTime)} из ${fmtTime(d)}`);
  el.mProg.style.width = p * 100 + '%';
  const now = Date.now();
  if (now - lastPersist > 15000) { lastPersist = now; S.settings.player.lastPos = audio.currentTime; saveSettings(); }
});
audio.addEventListener('ended', () => next(true));
audio.addEventListener('error', () => {
  if (!P.cur || !audio.getAttribute('src')) return;
  const t = P.cur; missing.add(t.id);
  toast(`Не удалось открыть «${t.title}». Возможно, файл перемещён или удалён`);
  renderRows(true); updatePlayState();
  if (++P.errors < 4 && P.queue.length > 1) setTimeout(() => next(true), 300);
});

// ---------- слайдеры ----------
function makeSlider(node, o) {
  let drag = false;
  const set = (p) => node.style.setProperty('--p', clamp(p, 0, 1));
  const pos = (e) => { const r = node.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const tip = $('.sl-tip', node);
  node.addEventListener('pointerdown', (e) => { if (e.button) return; drag = true; node.classList.add('drag'); node.setPointerCapture(e.pointerId); const p = pos(e); set(p); o.input?.(p); });
  node.addEventListener('pointermove', (e) => { const p = pos(e); if (tip && o.tip) { node.style.setProperty('--tip', p); tip.textContent = o.tip(p); } if (drag) { set(p); o.input?.(p); } });
  const up = (e) => { if (!drag) return; drag = false; node.classList.remove('drag'); o.change?.(pos(e)); };
  node.addEventListener('pointerup', up); node.addEventListener('pointercancel', up);
  node.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (d) { o.step(d); e.preventDefault(); e.stopPropagation(); } });
  if (o.wheel) node.addEventListener('wheel', (e) => { o.step(e.deltaY < 0 ? 1 : -1); e.preventDefault(); }, { passive: false });
  return { set: (p) => { if (!drag) set(p); }, get dragging() { return drag; } };
}
const trackDur = () => (isFinite(audio.duration) && audio.duration) || P.cur?.duration || 0;
const seekSlider = makeSlider(el.seek, {
  input: (p) => { el.tCur.textContent = fmtTime(p * trackDur()); },
  change: (p) => { if (P.cur) audio.currentTime = p * trackDur(); },
  tip: (p) => (P.cur ? fmtTime(p * trackDur()) : ''),
  step: (d) => { if (P.cur) audio.currentTime = clamp(audio.currentTime + d * 5, 0, trackDur()); },
});
const volSlider = makeSlider(el.vol, { input: (p) => setVolume(p, true), change: (p) => setVolume(p), step: (d) => setVolume(S.settings.player.volume + d * 0.05), wheel: true });

// ---------- «Сейчас играет» ----------
function toggleNP(open = !document.body.classList.contains('np-open')) {
  if (open && !P.cur) return toast('Сначала включи какой-нибудь трек');
  document.body.classList.toggle('np-open', open);
  el.btnQueue.classList.toggle('on', open); el.btnQueue.setAttribute('aria-pressed', open);
  syncNPFull();
  if (open) { el.np.hidden = false; requestAnimationFrame(() => { el.np.classList.add('open'); renderQueue(); npGeometry(); kickViz(); }); }
  else { el.np.classList.remove('open'); setTimeout(() => { if (!document.body.classList.contains('np-open')) el.np.hidden = true; }, 500); }
}
// «Сейчас играет» на всё окно: панели прячутся, управление из дока переезжает под обложку
// (те же узлы, поэтому все обработчики и состояния остаются живыми), при выходе возвращается.
const dCenter = $('.d-center', el.dock), dLeftLike = el.dLike, dVol = el.vol, dMute = el.btnMute;
const homes = new Map([[dCenter, [dCenter.parentNode, dCenter.nextSibling]], [dLeftLike, [dLeftLike.parentNode, dLeftLike.nextSibling]], [dMute, [dMute.parentNode, dMute.nextSibling]], [dVol, [dVol.parentNode, dVol.nextSibling]]]);
function syncNPFull() {
  const full = !!S.settings.layout.npFull && document.body.classList.contains('np-open');
  if (document.body.classList.contains('np-full') === full) return;
  document.body.classList.toggle('np-full', full);
  el.npFull.innerHTML = icon(full ? 'restore' : 'expand', 18);
  el.npFull.title = full ? 'Обычный размер (F)' : 'На всё окно (F)'; el.npFull.setAttribute('aria-label', full ? 'Обычный размер' : 'На всё окно');
  if (full) {
    const row = document.createElement('div'); row.className = 'np-side';
    const tools = document.createElement('div'); tools.className = 'np-tools';
    tools.innerHTML = `<button class="ib tgl" data-np="queue" aria-label="Очередь" title="Очередь">${icon('queue', 18)}</button><button class="ib" data-np="eq" aria-label="Эквалайзер" title="Эквалайзер">${icon('eq', 18)}</button><button class="ib" data-np="set" aria-label="Настройки" title="Настройки">${icon('gear', 18)}</button>`;
    row.append(dLeftLike, tools); const vb = document.createElement('div'); vb.className = 'np-volbox'; vb.append(dMute, dVol); row.append(vb);
    el.npCtl.append(dCenter, row);
  } else {
    for (const [n, [par, next]] of homes) par.insertBefore(n, next && next.parentNode === par ? next : null);
    el.npCtl.textContent = ''; document.body.classList.remove('np-q');
  }
  requestAnimationFrame(() => { npGeometry(); kickViz(); });
}
// кнопки полноэкранного режима: очередь выезжает справа, эквалайзер и настройки — обычная панель настроек поверх
el.npCtl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-np]'); if (!b) return;
  if (b.dataset.np === 'queue') { const on = document.body.classList.toggle('np-q'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (on) { closeSettings(); renderQueue(); } }
  else { document.body.classList.remove('np-q'); $('[data-np=queue]', el.npCtl)?.classList.remove('on'); openSettings(b.dataset.np === 'eq' ? 'sound' : 'look'); }
});
el.npFull.onclick = () => { S.settings.layout.npFull = !S.settings.layout.npFull; saveSettings('theme'); syncNPFull(); };
function npGeometry() {
  // кольцо спрашивает геометрию обложки само, каждый кадр (см. drawRadial)
  setNPGeometry(() => {
    if (el.np.hidden) return null;
    const c = el.npCover.getBoundingClientRect(), v = el.vizNP.getBoundingClientRect();
    const k = v.width ? el.vizNP.offsetWidth / v.width : 1; // поправка на scale во время анимации открытия
    return { cx: (c.left + c.width / 2 - v.left) * k, cy: (c.top + c.height / 2 - v.top) * k, r: (c.width / 2) * k };
  });
}
function renderQueue() {
  if (el.np.hidden) return;
  const up = P.queue.slice(P.idx + 1, P.idx + 81);
  el.npQueue.innerHTML = up.length ? up.map((id, k) => { const t = byId.get(id); return t ? `<div class="q-item" role="button" tabindex="0" data-q="${P.idx + 1 + k}"><div class="cv" ${artHTML(t, 16)}</div><div class="tt"><div class="t">${esc(t.title)}</div><div class="a">${esc(artistOf(t))}</div></div><span class="d">${t.duration ? fmtTime(t.duration) : ''}</span><button class="ib sm q-rm" data-rm aria-label="Убрать из очереди" title="Убрать из очереди">${icon('x', 15)}</button></div>` : ''; }).join('')
    : `<div class="q-empty">${S.settings.player.repeat === 'all' ? 'Это последний трек. Дальше очередь начнётся заново.' : 'Это последний трек в очереди.'}</div>`;
}
el.npQueue.addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]'); if (!b) return;
  if (e.target.closest('[data-rm]')) { P.queue.splice(+b.dataset.q, 1); return renderQueue(); }
  P.idx = +b.dataset.q; loadCurrent(true);
});
el.npQueue.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.q-item')) { P.idx = +e.target.dataset.q; loadCurrent(true); e.stopPropagation(); } });
vizState.onBass = (b) => { if (!el.np.hidden) el.npCover.style.transform = b > 0.004 ? `scale(${(1 + b * 0.05).toFixed(4)})` : ''; };
addEventListener('resize', debounce(() => { syncLayout(); npGeometry(); kickViz(); }, 80));

// ---------- раскладка ----------
const html = document.documentElement;
// капля под активным пунктом навигации перетекает между пунктами (видна в стеклянном скине)
let blobAt = null;
function moveBlob() {
  const blob = $('.nav-blob'), nav = blob?.parentElement; if (!blob) return;
  const a = $('.nav-item.active', nav);
  if (!a) { blob.style.opacity = '0'; blobAt = null; return; }
  const x = a.offsetLeft, y = a.offsetTop, w = a.offsetWidth, h = a.offsetHeight;
  blob.classList.toggle('stretch', !!blobAt && blobAt !== a);
  // перетекание на другой пункт: на время пути капля становится линзой (преломление и радужный краешек)
  if (blobAt && blobAt !== a) { blob.classList.add('flow'); clearTimeout(moveBlob.t); moveBlob.t = setTimeout(() => blob.classList.remove('flow'), 520); }
  Object.assign(blob.style, { opacity: '1', width: w + 'px', height: h + 'px', transform: `translate(${x}px,${y}px)` }); // не cssText: там живёт --lg от glass.js
  if (!blobAt) { blob.style.transition = 'none'; requestAnimationFrame(() => blob.style.removeProperty('transition')); }
  blobAt = a;
}
// Перетаскивание капли (как таб-бар в iOS 26 и Telegram): зажал пункт и ведёшь — капля едет за курсором,
// растягивается от скорости, пункт под ней подрастает; отпустил — встаёт на ближайший пункт и открывает его.
let drag = null, eatClick = false;
el.sidebar.addEventListener('pointerdown', (e) => {
  const blob = $('.nav-blob'), item = e.target.closest('.nav .nav-item');
  if (!blob || !item || e.button !== 0 || getComputedStyle(blob).display === 'none') return;
  const nav = blob.parentElement, items = $$('.nav-item', nav).filter((n) => n.offsetWidth && n.offsetHeight), hor = html.dataset.navAxis === 'h';
  drag = { blob, nav, items, hor, x0: e.clientX, y0: e.clientY, id: e.pointerId, on: false, last: hor ? e.clientX : e.clientY, t: performance.now(), v: 0, near: null };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag, p = d.hor ? e.clientX : e.clientY;
  if (!d.on) { if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return; d.on = true; d.blob.classList.add('drag'); el.sidebar.setPointerCapture?.(e.pointerId); }
  const now = performance.now(); d.v = d.v * 0.6 + ((p - d.last) / Math.max(1, now - d.t)) * 0.4; d.last = p; d.t = now;
  const nr = d.nav.getBoundingClientRect(), first = d.items[0], lastI = d.items[d.items.length - 1];
  const size = d.hor ? (d.near || first).offsetWidth : first.offsetHeight;
  const lo = d.hor ? first.offsetLeft : first.offsetTop, hi = (d.hor ? lastI.offsetLeft + lastI.offsetWidth : lastI.offsetTop + lastI.offsetHeight) - size;
  const pos = Math.max(lo - 6, Math.min(hi + 6, p - (d.hor ? nr.left : nr.top) - size / 2)); // чуть заходит за края — пружинит
  let near = d.items[0], best = Infinity;
  for (const it of d.items) { const c = d.hor ? it.offsetLeft + it.offsetWidth / 2 : it.offsetTop + it.offsetHeight / 2; const dist = Math.abs(c - (pos + size / 2)); if (dist < best) { best = dist; near = it; } }
  if (near !== d.near) { d.near?.classList.remove('lens'); near.classList.add('lens'); d.near = near; }
  const st = 1 + Math.min(0.28, Math.abs(d.v) * 0.12); // растяжение по ходу движения
  const w = d.hor ? near.offsetWidth : first.offsetWidth, h = d.hor ? first.offsetHeight : near.offsetHeight;
  const x = d.hor ? pos : first.offsetLeft, y = d.hor ? first.offsetTop : pos;
  const pop = 1.1; // поднятая капля чуть больше пункта, как в iOS 26
  const sx = (d.hor ? st : 1 / st + 0.12) * pop, sy = (d.hor ? 1 / st + 0.12 : st) * pop;
  Object.assign(d.blob.style, { opacity: '1', width: w + 'px', height: h + 'px', transform: `translate(${x}px,${y}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})` });
});
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const d = drag; drag = null;
  if (!d.on) return;
  d.blob.classList.remove('drag'); d.near?.classList.remove('lens');
  eatClick = true; setTimeout(() => { eatClick = false; }, 0);
  if (d.near?.dataset.view) { V.query = ''; el.search.value = ''; setView(d.near.dataset.view); renderPlaylists(); }
  requestAnimationFrame(moveBlob);
}
addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
el.sidebar.addEventListener('click', (e) => { if (eatClick) { e.stopImmediatePropagation(); eatClick = false; } }, true);

function syncLayout() {
  const L = S.settings.layout;
  html.dataset.narrow = String(innerWidth < 1080);
  const cs = getComputedStyle(html), rh = parseFloat(cs.getPropertyValue('--row-h')) || 58;
  if (rh !== ROW) { ROW = rh; render(); } else renderRows(true);
  // мак: «светофор» по центру зоны заголовка (в верху сайдбара, шапки или верхней капсулы)
  if (IS_MAC) {
    const gap = parseFloat(cs.getPropertyValue('--gap')) || 0, tb = parseFloat(cs.getPropertyValue('--tb-h')) || 46, top = parseFloat(cs.getPropertyValue('--top-h')) || 52;
    const cy = L.nav === 'top' ? gap + top / 2 : tb / 2;
    api.traffic?.(gap + 16, cy - 7);
  }
  requestAnimationFrame(moveBlob);
}

// ---------- события интерфейса ----------
el.scroller.addEventListener('scroll', () => renderRows(false), { passive: true });
el.rows.addEventListener('click', (e) => {
  const row = e.target.closest('.row'); if (!row) return;
  const i = +row.dataset.i, t = V.list[i], act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'play') { if (P.cur && P.cur.id === t.id) toggle(); else playList(V.list, i); }
  else if (act === 'like') toggleFav(t.id);
  else if (act === 'more') { const r = e.target.closest('[data-act]').getBoundingClientRect(); if (!V.sel.has(t.id)) selectRow(i, {}); trackMenu(0, 0, r); } // rect до selectRow: перерисовка удаляет кнопку
  else selectRow(i, e);
});
el.rows.addEventListener('dblclick', (e) => { const row = e.target.closest('.row'); if (row && !e.target.closest('[data-act]')) playList(V.list, +row.dataset.i); });
el.rows.addEventListener('contextmenu', (e) => { const row = e.target.closest('.row'); if (!row) return; e.preventDefault(); const t = V.list[+row.dataset.i]; if (!V.sel.has(t.id)) selectRow(+row.dataset.i, {}); trackMenu(e.clientX, e.clientY); });
el.rows.addEventListener('dragstart', (e) => {
  const row = e.target.closest('.row'); if (!row) return;
  const t = V.list[+row.dataset.i]; if (!V.sel.has(t.id)) selectRow(+row.dataset.i, {});
  e.dataTransfer.setData('application/x-variable', JSON.stringify([...V.sel])); e.dataTransfer.effectAllowed = 'copy';
});
el.grid.addEventListener('click', (e) => { const c = e.target.closest('[data-open]'); if (c) { V.query = ''; el.search.value = ''; setView(c.dataset.open); } });
el.empty.addEventListener('click', (e) => { const b = e.target.closest('[data-add]'); if (b) (b.dataset.add === 'folder' ? addFolder : addFiles)(); });
el.listHead.addEventListener('click', (e) => {
  const b = e.target.closest('.sortable'); if (!b) return;
  const by = b.dataset.sort;
  if (V.sort.by !== by) V.sort = { by, dir: 1 }; else if (V.sort.dir === 1) V.sort.dir = -1; else V.sort = { by: 'added', dir: 1 };
  render();
});
el.sidebar.addEventListener('click', (e) => { const n = e.target.closest('.nav-item[data-view]'); if (n) { V.query = ''; el.search.value = ''; setView(n.dataset.view); renderPlaylists(); } });
el.plList.addEventListener('contextmenu', (e) => { const n = e.target.closest('.nav-item'); if (!n) return; e.preventDefault(); const p = playlistOf(n.dataset.view); if (p) playlistMenu(p, e.clientX, e.clientY); });
el.plList.addEventListener('dragover', (e) => { const n = e.target.closest('.nav-item'); if (n && e.dataTransfer.types.includes('application/x-variable')) { e.preventDefault(); $$('.drop-on', el.plList).forEach((x) => x !== n && x.classList.remove('drop-on')); n.classList.add('drop-on'); } });
el.plList.addEventListener('dragleave', (e) => e.target.closest('.nav-item')?.classList.remove('drop-on'));
el.plList.addEventListener('drop', (e) => { const n = e.target.closest('.nav-item'); if (!n) return; e.preventDefault(); n.classList.remove('drop-on'); const p = playlistOf(n.dataset.view); try { if (p) addToPlaylist(p, JSON.parse(e.dataTransfer.getData('application/x-variable'))); } catch {} });
el.btnNewPl.onclick = () => newPlaylist();
// навигация сверху: плейлисты живут в выпадающем меню
el.btnPlMenu.onclick = (e) => {
  e.stopPropagation();
  const r = el.btnPlMenu.getBoundingClientRect();
  openMenu([...S.lib.playlists.map((p) => ({ icon: V.key === 'pl:' + p.id ? 'check' : 'playlist', label: p.name, fn: () => { V.query = ''; el.search.value = ''; setView('pl:' + p.id); renderPlaylists(); } })),
    ...(S.lib.playlists.length ? ['-'] : []), { icon: 'plus', label: 'Новый плейлист…', fn: () => newPlaylist() }], r.left, r.bottom + 6);
  if (S.settings.layout.nav === 'bottom') el.menu.style.top = Math.max(8, r.top - 6 - el.menu.offsetHeight) + 'px'; // снизу меню открывается вверх
};
el.btnSettings.onclick = () => (settingsOpen() ? closeSettings() : openSettings());
el.btnBack.onclick = () => setView(V.key.startsWith('album:') ? 'albums' : 'artists');
el.search.addEventListener('input', debounce(() => { V.query = el.search.value; V.sel.clear(); V.anchor = -1; el.scroller.scrollTop = 0; render(); }, 120));
el.btnPlayAll.onclick = () => { if (V.list.length) { if (S.settings.player.shuffle) setShuffle(false); playList(V.list, 0); } };
el.btnShuffleAll.onclick = () => { if (V.list.length) { S.settings.player.shuffle = true; updateModes(); playList(V.list, Math.floor(Math.random() * V.list.length)); saveSettings(); } };
el.btnAdd.onclick = () => { const r = el.btnAdd.getBoundingClientRect(); openMenu([{ icon: 'folder', label: 'Добавить папку…', fn: addFolder }, { icon: 'file', label: 'Добавить файлы…', fn: addFiles }], r.right - 230, r.bottom + 6); };
el.btnPlay.onclick = toggle; el.btnNext.onclick = () => next(false); el.btnPrev.onclick = prev;
el.btnShuffle.onclick = () => setShuffle(!S.settings.player.shuffle);
el.btnRepeat.onclick = () => { const p = S.settings.player; p.repeat = { off: 'all', all: 'one', one: 'off' }[p.repeat]; saveSettings(); updateModes(); renderQueue(); };
el.dLike.onclick = () => (P.cur ? toggleFav(P.cur.id) : null);
el.dCover.onclick = () => toggleNP(); el.btnQueue.onclick = () => toggleNP(); el.npClose.onclick = () => toggleNP(false);
el.btnViz.onclick = () => { S.settings.viz.enabled = !S.settings.viz.enabled; saveSettings('viz'); toast(S.settings.viz.enabled ? 'Визуализатор включён' : 'Визуализатор выключен'); };
el.btnEq.onclick = () => openSettings('sound');
el.btnMute.onclick = () => { const p = S.settings.player; if (p.volume === 0) { p.volume = 0.5; p.muted = false; } else p.muted = !p.muted; applyVolume(); saveSettings(); };
el.dock.addEventListener('wheel', (e) => { if (e.target.closest('.d-right') && !e.target.closest('.slider')) { setVolume(S.settings.player.volume + (e.deltaY < 0 ? 0.05 : -0.05)); e.preventDefault(); } }, { passive: false });
document.addEventListener('click', (e) => { const w = e.target.closest('[data-win]'); if (w) api.win(w.dataset.win); const c = e.target.closest('#mini [data-cmd]'); if (c) runCmd(c.dataset.cmd); });
// на маке двойной клик по заголовку обрабатывает сама система (по её настройке)
$('.titlebar').addEventListener('dblclick', (e) => { if (!IS_MAC && !e.target.closest('button')) api.win('max'); });

// перетаскивание файлов из проводника
let dragDepth = 0;
const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', (e) => { if (isFiles(e)) { dragDepth++; el.drop.hidden = false; e.preventDefault(); } });
addEventListener('dragover', (e) => { if (isFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('dragleave', (e) => { if (isFiles(e) && --dragDepth <= 0) { dragDepth = 0; el.drop.hidden = true; } });
addEventListener('drop', (e) => { if (!isFiles(e)) return; e.preventDefault(); dragDepth = 0; el.drop.hidden = true; addPaths([...e.dataTransfer.files].map((f) => api.pathForFile(f))); });

// команды: хоткеи, трей, плашка
function runCmd(cmd) {
  if (cmd === 'playPause') toggle(); else if (cmd === 'next') next(false); else if (cmd === 'prev') prev();
  else if (cmd === 'settings') openSettings(); else if (cmd === 'addFolder') addFolder(); else if (cmd === 'addFiles') addFiles();
  else if (cmd === 'newPlaylist') newPlaylist(); else if (cmd === 'nowPlaying') toggleNP();
  else if (cmd === 'find') { el.search.focus(); el.search.select(); }
  else if (cmd === 'volUp') setVolume(S.settings.player.volume + 0.05); else if (cmd === 'volDown') setVolume(S.settings.player.volume - 0.05);
  else if (cmd === 'like' && P.cur) toggleFav(P.cur.id);
}
api.onCmd(runCmd);
api.onOpenFiles((files) => addPaths(files, true));
api.onWinState((s) => {
  el.btnMax.innerHTML = icon(s.maximized ? 'restore' : 'square', 14);
  document.body.classList.toggle('mini', s.mini); el.mini.hidden = !s.mini;
  if (s.mini) closeSettings();
  setTimeout(() => { renderRows(true); npGeometry(); kickViz(); }, 60);
});
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', play); ms.setActionHandler('pause', () => audio.pause());
  ms.setActionHandler('previoustrack', prev); ms.setActionHandler('nexttrack', () => next(false));
  ms.setActionHandler('seekto', (d) => { if (d.seekTime != null) audio.currentTime = d.seekTime; });
}

// клавиатура внутри окна
addEventListener('keydown', (e) => {
  const ae = document.activeElement, tag = ae?.tagName, typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['color', 'checkbox'].includes(ae.type)); // range тоже: стрелки двигают ползунок, а не трек
  const npOpen = document.body.classList.contains('np-open'), listActive = !el.spacer.hidden && !npOpen && !settingsOpen();
  if (e.key === 'Escape') {
    if (!el.menu.hidden) return closeMenu();
    if (typing) { if (ae === el.search && el.search.value) { el.search.value = ''; V.query = ''; render(); } ae.blur(); return; }
    if (settingsOpen()) return closeSettings();
    if (document.body.classList.contains('np-open')) return toggleNP(false);
    if (V.sel.size) { V.sel.clear(); renderRows(true); }
    return;
  }
  if (mod(e) && e.code === 'KeyF') { el.search.focus(); el.search.select(); return e.preventDefault(); }
  if (mod(e) && e.code === 'Comma') { settingsOpen() ? closeSettings() : openSettings(); return; }
  if (typing || document.body.classList.contains('rec-key') || !el.modal.hidden) return;
  const onButton = tag === 'BUTTON';
  if (e.code === 'Space' && !onButton) { toggle(); e.preventDefault(); }
  else if (mod(e) && e.code === 'ArrowRight') next(false);
  else if (mod(e) && e.code === 'ArrowLeft') prev();
  else if (e.code === 'ArrowRight' && P.cur) audio.currentTime = Math.min(trackDur(), audio.currentTime + 5);
  else if (e.code === 'ArrowLeft' && P.cur) audio.currentTime = Math.max(0, audio.currentTime - 5);
  else if (mod(e) && e.code === 'ArrowUp') { setVolume(S.settings.player.volume + 0.05); e.preventDefault(); }
  else if (mod(e) && e.code === 'ArrowDown') { setVolume(S.settings.player.volume - 0.05); e.preventDefault(); }
  else if ((e.code === 'ArrowDown' || e.code === 'ArrowUp') && listActive && V.list.length && !onButton && tag !== 'INPUT') {
    const i = clamp((V.anchor < 0 ? -1 : V.anchor) + (e.code === 'ArrowDown' ? 1 : -1), 0, V.list.length - 1);
    selectRow(i, { shiftKey: false });
    const y = i * ROW, st = el.scroller.scrollTop, h = el.scroller.clientHeight - 110;
    if (y < st) el.scroller.scrollTop = y; else if (y + ROW > st + h) el.scroller.scrollTop = y + ROW - h;
    e.preventDefault();
  }
  else if (e.code === 'Enter' && !onButton && listActive && V.anchor >= 0 && V.list[V.anchor]) playList(V.list, V.anchor);
  else if ((e.code === 'Delete' || (IS_MAC && e.code === 'Backspace')) && listActive) { const ids = selectedTracks().map((t) => t.id); if (ids.length) (V.key.startsWith('pl:') ? removeFromPlaylist : removeFromLibrary)(ids); }
  else if (mod(e) && e.code === 'KeyA' && listActive) { V.list.forEach((t) => V.sel.add(t.id)); renderRows(true); e.preventDefault(); }
  else if (e.code === 'KeyM' && !mod(e) && !e.altKey) el.btnMute.click();
  else if (e.code === 'KeyL' && !mod(e) && !e.altKey && P.cur) toggleFav(P.cur.id);
  else if (e.code === 'KeyF' && !mod(e) && npOpen) el.npFull.click();
  else if (e.code === 'KeyF') toggleNP();
});

// ---------- реакция на настройки ----------
function applyViz() {
  const v = S.settings.viz;
  document.documentElement.style.setProperty('--viz-h', v.height + 'px');
  document.body.classList.toggle('viz-radial', v.enabled && v.inNP && v.style === 'radial');
  updateModes(); requestAnimationFrame(() => { npGeometry(); kickViz(); });
}
on('settings', (what) => { syncNPFull();
  if (what === 'theme') { applyTheme(); updateBg(); refreshLive(); sendNP(); syncLayout(); }
  if (what === 'viz') applyViz();
  if (what === 'eq') applyEQ();
  if (what === 'speed') audio.playbackRate = S.settings.player.speed || 1;
});
on('theme', () => { refreshVizColors(); kickViz(); refreshGlass(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) kickViz(); });

// ---------- запуск ----------
// v1 (Aura) хранила матовое стекло и жёсткий шрифт: под скинами это ломает вид, сбрасываем на «как в стиле»
function migrateTheme() {
  const t = S.settings.theme; if (t.v >= 2) return;
  Object.assign(t, { v: 2, skin: 'liquid', glassBlur: 4, glassOpacity: 0.05, saturation: 170, radius: null, font: null });
  if (t.preset && t.preset !== 'custom') t.paletteMode = (S.settings.theme.mode === 'light') ? 'light' : 'dark';
  delete t.refraction; saveSettings();
}
(async function boot() {
  hydrateIcons();
  const init = await api.init();
  S.settings = init.settings; S.defaults = init.defaults; S.lib = init.library; S.version = init.version; S.failedHotkeys = init.failed || [];
  document.body.classList.toggle('mac', init.platform === 'darwin');
  migrateTheme();
  reindex();
  addVizTarget(el.vizMain, 'main'); addVizTarget(el.vizNP, 'np'); addVizTarget(el.vizMini, 'mini');
  applyTheme(); updateBg(); applyViz(); applyVolume(); updateModes();
  initGlass(); $$('.sl-thumb').forEach(trackGlass); syncLayout();
  initSettings({ toast, ask, addFolder, clearLibrary });
  renderPlaylists(); render();
  const last = S.settings.player.lastTrack;
  if (last && byId.has(last)) { P.queue = S.lib.tracks.map((t) => t.id); P.base = P.queue.slice(); P.idx = P.queue.indexOf(last); loadCurrent(false, S.settings.player.lastPos || 0); }
  else onTrackChange();
  updatePlayState();
  if (init.mini) { document.body.classList.add('mini'); el.mini.hidden = false; }
  await document.fonts.ready.catch(() => {});
  document.body.classList.remove('booting');
  if (init.openFiles?.length) addPaths(init.openFiles, true);
})();

// для сценариев самопроверки
window.__set = (w = 'theme') => emit('settings', w);
window.__aura = window.__variable = { P, V, S, audio, addPaths, setView, toggleNP, playList, openSettings, closeSettings, toast, toggle, next };
