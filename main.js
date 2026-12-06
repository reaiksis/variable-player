// Variable — главный процесс: окно, протокол app://, библиотека, трей, хоткеи, плашка «сейчас играет»
const { app, BrowserWindow, ipcMain, protocol, dialog, globalShortcut, Tray, Menu, nativeImage, screen, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');

const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.opus', '.weba']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.opus': 'audio/ogg', '.weba': 'audio/webm',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime',
};

const DEFAULTS = {
  theme: {
    v: 2, skin: 'liquid', mode: 'dark', // mode: 'dark' | 'light' | 'system'
    preset: 'deep', paletteMode: 'dark', accent: '#ffb36b', accent2: '#5ee0d0', base: '#06141a',
    blobs: ['#0e6f8a', '#12403f', '#b8552e'],
    bgType: 'cover', bgPath: '', bgDim: 0.3, bgBlur: 0,
    // стекло: blur — матовость, lens — сила преломления у кромки, chroma — радужный край
    glassBlur: 4, glassOpacity: 0.05, saturation: 170, lens: 0.7, chroma: true, translucency: true,
    radius: null, font: null, userFonts: [], // userFonts: [{ id, name, file }] — свои TTF/OTF из userData/fonts
    scale: 1, motion: 'system',
    animateBg: true, coverAccent: true, mono: false, skinColors: {}, grain: true,
    customCss: '',
  },
  layout: { nav: 'left', rail: false, dock: 'bottom', float: true, density: 'regular', npFull: false }, // npFull — «Сейчас играет» на всё окно
  customPresets: [],
  viz: { enabled: true, style: 'bars', sens: 1, smooth: 0.82, bars: 72, height: 120, opacity: 0.36, color: 'accent', inMain: true, inNP: true, coverPulse: true },
  eq: { enabled: true, preset: 'flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], preamp: 0, user: [] }, // user: свои пресеты [{ id, name, gains, preamp }]
  // mode: 'card' — карточка в углу; 'notch' (мак) — живёт в чёлке, раскрывается при наведении
  overlay: { enabled: true, mode: 'card', position: 'bottom-right', duration: 4, always: false, hideWhenFocused: true, scale: 1 },
  hotkeys: {
    // на маке ⌃⌥Пробел занят переключением раскладки, поэтому там ⌃⌥Return
    playPause: process.platform === 'darwin' ? 'Ctrl+Alt+Return' : 'Ctrl+Alt+Space', next: 'Ctrl+Alt+Right', prev: 'Ctrl+Alt+Left',
    volUp: 'Ctrl+Alt+Up', volDown: 'Ctrl+Alt+Down', like: '', showHide: 'Ctrl+Alt+P', mini: '',
  },
  system: { closeToTray: true, autostart: false, startMinimized: false },
  player: { volume: 0.8, muted: false, shuffle: false, repeat: 'off', speed: 1, lastTrack: null, lastPos: 0, sidebarCollapsed: false },
};

const args = process.argv.slice(1);
const argVal = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const TEST_SCRIPT = argVal('devscript');
const IS_MAC = process.platform === 'darwin';
const pendingOpen = []; // файлы, открытые через Finder до готовности окна
const customData = argVal('userdata');
if (customData) app.setPath('userData', path.resolve(customData));
if (TEST_SCRIPT) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const userDir = app.getPath('userData');
// переименование Aura → Variable: один раз забираем старую библиотеку и настройки
if (!customData && !fs.existsSync(path.join(userDir, 'settings.json'))) {
  const oldDir = path.join(path.dirname(userDir), 'Aura');
  try {
    if (fs.existsSync(path.join(oldDir, 'settings.json'))) {
      fs.mkdirSync(userDir, { recursive: true });
      for (const f of ['settings.json', 'library.json']) if (fs.existsSync(path.join(oldDir, f))) fs.copyFileSync(path.join(oldDir, f), path.join(userDir, f));
      if (fs.existsSync(path.join(oldDir, 'covers'))) fs.cpSync(path.join(oldDir, 'covers'), path.join(userDir, 'covers'), { recursive: true });
    }
  } catch (e) { console.error('migrate', e); }
}
const coverDir = path.join(userDir, 'covers');
const fontDir = path.join(userDir, 'fonts');
const FONT_EXT = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const settingsFile = path.join(userDir, 'settings.json');
const libraryFile = path.join(userDir, 'library.json');

let win = null, overlayWin = null, tray = null;
let settings = structuredClone(DEFAULTS);
let failedHotkeys = [];
let library = { tracks: [], playlists: [], favorites: [] };
let nowPlaying = null;
let quitting = false, miniMode = false, normalBounds = null;
let overlayTimer = null, overlayHover = false, hotkeysPaused = false;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// ---------- хранение ----------
function deepMerge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  if (over && typeof over === 'object') for (const k of Object.keys(over)) out[k] = k in base ? deepMerge(base[k], over[k]) : over[k];
  return out;
}
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
const writers = {};
function writeJSONSoon(file, getData, delay = 400) {
  clearTimeout(writers[file]);
  writers[file] = setTimeout(() => writeJSONNow(file, getData()), delay);
}
function writeJSONNow(file, data) {
  try { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); } catch (e) { console.error('save failed', e); }
}
function flushAll() {
  for (const f of Object.keys(writers)) clearTimeout(writers[f]);
  writeJSONNow(settingsFile, settings); writeJSONNow(libraryFile, library);
}

// ---------- протокол app:// ----------
function webStream(rs) {
  return new ReadableStream({
    start(c) {
      rs.on('data', (chunk) => { try { c.enqueue(chunk); if (c.desiredSize <= 0) rs.pause(); } catch { rs.destroy(); } });
      rs.on('end', () => { try { c.close(); } catch {} });
      rs.on('error', (e) => { try { c.error(e); } catch {} });
    },
    pull() { rs.resume(); },
    cancel() { rs.destroy(); },
  });
}
async function serveFile(file, req, cache) {
  let st;
  try { st = await fsp.stat(file); if (!st.isFile()) throw 0; } catch { return new Response('not found', { status: 404 }); }
  const headers = {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes', 'Cache-Control': cache ? 'max-age=31536000' : 'no-cache',
  };
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (range && st.size > 0) {
    let start = range[1] ? +range[1] : 0, end = range[2] ? +range[2] : st.size - 1;
    if (!range[1] && range[2]) { start = Math.max(0, st.size - +range[2]); end = st.size - 1; }
    end = Math.min(end, st.size - 1);
    if (start > end) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(webStream(fs.createReadStream(file, { start, end })), { status: 206, headers });
  }
  headers['Content-Length'] = String(st.size);
  return new Response(st.size ? webStream(fs.createReadStream(file)) : '', { status: 200, headers });
}
function registerProtocol() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host === 'ui') {
      const file = path.normalize(path.join(__dirname, decodeURIComponent(u.pathname)));
      if (!file.startsWith(__dirname + path.sep)) return new Response('forbidden', { status: 403 });
      return serveFile(file, req, false);
    }
    if (u.host === 'media') return serveFile(u.searchParams.get('p') || '', req, false);
    if (u.host === 'font') { const f = path.join(fontDir, path.basename(decodeURIComponent(u.pathname))); const t = FONT_EXT[path.extname(f).toLowerCase()]; if (!t || !fs.existsSync(f)) return new Response('', { status: 404 }); return new Response(fs.readFileSync(f), { headers: { 'Content-Type': t } }); }
    if (u.host === 'cover') return serveFile(path.join(coverDir, path.basename(decodeURIComponent(u.pathname))), req, true);
    return new Response('bad host', { status: 400 });
  });
}

// ---------- библиотека ----------
async function expandPaths(paths) {
  const out = [];
  async function walk(p, depth) {
    let st; try { st = await fsp.stat(p); } catch { return; }
    if (st.isDirectory()) {
      if (depth > 12) return;
      let items = []; try { items = await fsp.readdir(p); } catch { return; }
      for (const it of items) await walk(path.join(p, it), depth + 1);
    } else if (AUDIO_EXT.has(path.extname(p).toLowerCase())) out.push({ p, size: st.size, mtime: Math.round(st.mtimeMs) });
  }
  for (const p of paths) await walk(p, 0);
  return out;
}
async function saveCover(pic) {
  try {
    const hash = crypto.createHash('md5').update(pic.data.subarray(0, 65536)).update(String(pic.data.length)).digest('hex');
    const name = hash + '.jpg', file = path.join(coverDir, name);
    if (!fs.existsSync(file)) {
      let img = nativeImage.createFromBuffer(Buffer.from(pic.data));
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      if (Math.max(width, height) > 640) img = width >= height ? img.resize({ width: 640, quality: 'best' }) : img.resize({ height: 640, quality: 'best' });
      await fsp.writeFile(file, img.toJPEG(88));
    }
    return name;
  } catch { return null; }
}
async function readTrack(f) {
  const mm = require('music-metadata');
  const base = path.basename(f.p, path.extname(f.p));
  const t = {
    id: crypto.createHash('md5').update(f.p.toLowerCase()).digest('hex').slice(0, 16),
    path: f.p, title: base, artist: '', album: '', year: 0, no: 0, genre: '', duration: 0, cover: null,
    size: f.size, mtime: f.mtime, added: Date.now(),
  };
  try {
    const meta = await mm.parseFile(f.p, { duration: true, skipCovers: false });
    const c = meta.common;
    if (c.title) t.title = c.title;
    t.artist = c.artist || c.albumartist || '';
    t.album = c.album || '';
    t.year = c.year || 0; t.no = (c.track && c.track.no) || 0;
    t.genre = (c.genre && c.genre[0]) || '';
    t.duration = meta.format.duration || 0;
    if (c.picture && c.picture[0]) t.cover = await saveCover(c.picture[0]);
  } catch {}
  if (!t.artist) { const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base); if (m) { t.artist = m[1].trim(); if (t.title === base) t.title = m[2].trim(); } }
  if (!t.cover) { // обложка из папки
    for (const n of ['cover.jpg', 'folder.jpg', 'front.jpg', 'cover.png', 'folder.png']) {
      const cf = path.join(path.dirname(f.p), n);
      if (fs.existsSync(cf)) { try { t.cover = await saveCover({ data: await fsp.readFile(cf) }); } catch {} break; }
    }
  }
  return t;
}
async function scan(paths, sender) {
  const files = await expandPaths(paths);
  const known = new Map(library.tracks.map((t) => [t.path.toLowerCase(), t]));
  const todo = files.filter((f) => { const k = known.get(f.p.toLowerCase()); return !k || k.mtime !== f.mtime || k.size !== f.size; });
  const result = []; let done = 0, i = 0;
  const send = () => { if (!sender.isDestroyed()) sender.send('scan:progress', { done, total: todo.length }); };
  send();
  async function worker() {
    while (i < todo.length) {
      const f = todo[i++];
      const t = await readTrack(f);
      const old = known.get(f.p.toLowerCase()); if (old) t.added = old.added;
      result.push(t); done++;
      if (done % 5 === 0 || done === todo.length) send();
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const order = new Map(files.map((f, n) => [f.p, n]));
  result.sort((a, b) => order.get(a.path) - order.get(b.path));
  return { tracks: result, found: files.length };
}

// ---------- окна ----------
const uiURL = (page) => `app://ui/src/${page}`;
function iconPath(name) { return path.join(__dirname, 'assets', name); }
function resolvedMode() { const m = settings.theme.mode; return m === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : m; }
function loadIcon(name) { const p = iconPath(name); return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty(); }

function createWindow() {
  const st = readJSON(path.join(userDir, 'window.json'), {});
  win = new BrowserWindow({
    width: st.width || 1240, height: st.height || 800, x: st.x, y: st.y,
    minWidth: 860, minHeight: 560, show: false,
    // на маке — родной «светофор» поверх своего заголовка, на Windows — окно без рамки со своими кнопками
    ...(IS_MAC ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 13 } } : { frame: false }),
    backgroundColor: resolvedMode() === 'light' ? '#e9eef7' : '#07090d',
    icon: iconPath('icon.png'), title: 'Variable',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', offscreen: !!TEST_SCRIPT },
  });
  if (st.maximized) win.maximize();
  win.loadURL(uiURL('index.html'));
  win.once('ready-to-show', () => { if (!(settings.system.startMinimized && openedAtLogin()) && !TEST_SCRIPT) win.show(); });
  win.on('close', (e) => {
    saveBounds();
    if (!quitting && settings.system.closeToTray && !TEST_SCRIPT) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; app.quit(); });
  const sendState = () => win && !win.isDestroyed() && win.webContents.send('win:state', { maximized: win.isMaximized(), focused: win.isFocused(), mini: miniMode });
  for (const ev of ['maximize', 'unmaximize', 'focus', 'blur']) win.on(ev, sendState);
  win.on('focus', () => { if (settings.overlay.hideWhenFocused && !settings.overlay.always) hideOverlay(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}
function saveBounds() {
  if (!win || miniMode) return;
  const b = win.getNormalBounds();
  writeJSONNow(path.join(userDir, 'window.json'), { ...b, maximized: win.isMaximized() });
}
function showMain() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function toggleMain() { if (!win) return; if (win.isVisible() && win.isFocused()) win.hide(); else showMain(); }

function setMini(on) {
  if (!win || on === miniMode) return;
  miniMode = on;
  if (on) {
    if (win.isMaximized()) win.unmaximize();
    normalBounds = win.getBounds();
    const wa = screen.getDisplayMatching(normalBounds).workArea;
    const w = 420, h = 128;
    win.setMinimumSize(320, 110);
    win.setBounds({ x: wa.x + wa.width - w - 20, y: wa.y + wa.height - h - 20, width: w, height: h });
    win.setAlwaysOnTop(true, 'floating'); win.setResizable(false);
    if (IS_MAC) { win.setWindowButtonVisibility(false); win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); }
  } else {
    win.setAlwaysOnTop(false); win.setResizable(true);
    if (IS_MAC) { win.setWindowButtonVisibility(true); win.setVisibleOnAllWorkspaces(false); }
    win.setMinimumSize(860, 560);
    if (normalBounds) win.setBounds(normalBounds);
  }
  win.webContents.send('win:state', { maximized: win.isMaximized(), focused: win.isFocused(), mini: miniMode });
}

// ---------- плашка «сейчас играет» ----------
// Карточка: маленькое окно в углу. Чёлка (мак): окно над строкой меню по центру, прозрачное и
// пропускает клики, пока курсор не дошёл до капсулы; рисунок и раскрытие — в overlay.html.
const OV = { w: 360, h: 92, margin: 16 };
const NOTCH = { w: 460, h: 240, pill: 200 };
const notchMode = () => IS_MAC && settings.overlay.mode === 'notch';
function createOverlay() {
  overlayWin = new BrowserWindow({
    width: OV.w, height: OV.h, frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, hasShadow: false, fullscreenable: false,
    enableLargerThanScreen: true, // мак: иначе окно не пускают выше строки меню
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  // на маке без этого плашка не видна поверх полноэкранных приложений и на других рабочих столах
  if (IS_MAC) overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  overlayWin.loadURL(uiURL('overlay.html'));
  overlayWin.webContents.once('did-finish-load', () => { if (notchMode() && settings.overlay.enabled) showOverlay(true, true); });
  overlayWin.on('closed', () => { overlayWin = null; });
}
function notchGeometry() {
  const d = screen.getPrimaryDisplay(), b = d.bounds;
  const bar = Math.max(24, d.workArea.y - b.y); // высота строки меню: на маках с чёлкой ≈ 37–38
  return { bar, notch: bar >= 32, x: b.x + Math.round((b.width - NOTCH.w) / 2), y: b.y };
}
function placeOverlay() {
  if (!overlayWin) return;
  if (notchMode()) {
    const g = notchGeometry();
    overlayWin.setBounds({ x: g.x, y: g.y, width: NOTCH.w, height: NOTCH.h });
    overlayWin.webContents.setZoomFactor(1);
    overlayWin.setIgnoreMouseEvents(true, { forward: true });
    return;
  }
  overlayWin.setIgnoreMouseEvents(false);
  const s = Math.min(1.4, Math.max(0.8, settings.overlay.scale || 1));
  const w = Math.round(OV.w * s), h = Math.round(OV.h * s), m = OV.margin;
  const wa = screen.getPrimaryDisplay().workArea;
  const pos = settings.overlay.position;
  let x = wa.x + m, y = wa.y + m;
  if (pos.includes('right')) x = wa.x + wa.width - w - m;
  if (pos.includes('center')) x = wa.x + Math.round((wa.width - w) / 2);
  if (pos.includes('bottom')) y = wa.y + wa.height - h - m;
  overlayWin.setBounds({ x, y, width: w, height: h });
  overlayWin.webContents.setZoomFactor(s);
}
// «Показать пример» без играющего трека: показываем, как это будет выглядеть
const DEMO_NP = { id: 'demo', title: 'Так это будет выглядеть', artist: 'Variable', playing: true, pos: 42, dur: 214, liked: false, cover: null };
let demoUntil = 0;
const shownNP = () => nowPlaying?.id ? nowPlaying : (Date.now() < demoUntil ? { ...DEMO_NP, at: Date.now() - 1000 } : nowPlaying);
function overlayPayload() {
  const g = notchMode() ? notchGeometry() : null;
  return { np: shownNP(), mode: notchMode() ? 'notch' : 'card', bar: g?.bar || 0, hasNotch: !!g?.notch, pill: NOTCH.pill,
    theme: { accent: nowPlaying?.accent || settings.theme.accent, accent2: nowPlaying?.accent2 || settings.theme.accent2, mode: resolvedMode(), skin: settings.theme.skin }, position: settings.overlay.position };
}
// Чёлка: следим за курсором сами (пересылка mousemove сквозь прозрачное окно на маке ненадёжна,
// особенно когда приложение не в фокусе). Курсор у выреза — раскрываем и ловим клики; ушёл — сворачиваем.
let notchTimer = null, notchOpen = false, notchLeaveAt = 0;
function notchHot(p) {
  const g = notchGeometry(), cx = g.x + NOTCH.w / 2;
  if (notchOpen) return Math.abs(p.x - cx) <= 222 && p.y >= g.y && p.y <= g.y + g.bar + 160; // раскрытая панель + поля
  return Math.abs(p.x - cx) <= NOTCH.pill / 2 + 46 && p.y >= g.y && p.y <= g.y + g.bar + 2;   // сам вырез с «ушами»
}
function setNotchOpen(open) {
  if (notchOpen === open) return;
  notchOpen = open; overlayHover = open;
  overlayWin.setIgnoreMouseEvents(!open, { forward: true });
  overlayWin.webContents.send('overlay:notch', open);
}
function startNotchWatch() {
  if (notchTimer) return;
  notchTimer = setInterval(() => {
    if (!overlayWin || !notchMode() || !overlayWin.isVisible()) return stopNotchWatch();
    if (!shownNP()?.id) return setNotchOpen(false);
    const hot = notchHot(screen.getCursorScreenPoint());
    if (hot) { notchLeaveAt = 0; setNotchOpen(true); }
    else if (notchOpen) { if (!notchLeaveAt) notchLeaveAt = Date.now(); else if (Date.now() - notchLeaveAt > 280) setNotchOpen(false); }
  }, 50);
}
function stopNotchWatch() { clearInterval(notchTimer); notchTimer = null; if (notchOpen && overlayWin) setNotchOpen(false); }
// peek=false: в чёлке просто держим капсулу, не выдвигая панель
function showOverlay(force, quiet) {
  if (!overlayWin || !settings.overlay.enabled) return;
  const o = settings.overlay;
  if (notchMode()) {
    placeOverlay();
    overlayWin.webContents.send('overlay:data', overlayPayload());
    if (!overlayWin.isVisible()) overlayWin.showInactive();
    if (!quiet && shownNP()?.id) overlayWin.webContents.send('overlay:show', { duration: Math.max(1, o.duration) });
    startNotchWatch();
    return;
  }
  if (!shownNP()) return;
  if (!force && !o.always && o.hideWhenFocused && win && win.isVisible() && win.isFocused() && !miniMode) return;
  placeOverlay();
  overlayWin.webContents.send('overlay:data', overlayPayload());
  if (!overlayWin.isVisible()) overlayWin.showInactive();
  overlayWin.webContents.send('overlay:show', { duration: o.duration });
  clearTimeout(overlayTimer);
  if (!o.always) overlayTimer = setTimeout(tryHideOverlay, Math.max(1, o.duration) * 1000);
}
function tryHideOverlay() {
  if (overlayHover) { overlayTimer = setTimeout(tryHideOverlay, 800); return; }
  hideOverlay();
}
function hideOverlay(force) {
  clearTimeout(overlayTimer);
  if (!overlayWin || !overlayWin.isVisible()) return;
  if (notchMode() && !force) return overlayWin.webContents.send('overlay:hide');
  stopNotchWatch();
  overlayWin.webContents.send('overlay:hide');
  overlayTimer = setTimeout(() => { if (overlayWin && (force || !settings.overlay.always)) overlayWin.hide(); }, 380);
}

// ---------- команды, хоткеи, трей ----------
function command(cmd, fromHotkey) {
  if (cmd === 'showHide') return toggleMain();
  if (cmd === 'show') return showMain();
  if (cmd === 'mini') { showMain(); return setMini(!miniMode); }
  if (cmd === 'quit') { quitting = true; return app.quit(); }
  if (win) win.webContents.send('cmd', cmd);
  if (fromHotkey && ['playPause', 'volUp', 'volDown', 'like'].includes(cmd)) setTimeout(() => showOverlay(), 60);
}
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const failed = [];
  if (hotkeysPaused) return failed;
  failedHotkeys = failed;
  for (const [cmd, acc] of Object.entries(settings.hotkeys)) {
    if (!acc) continue;
    try { if (!globalShortcut.register(acc, () => command(cmd, true))) failed.push(cmd); } catch { failed.push(cmd); }
  }
  return failed;
}
function buildTray() {
  if (!tray) {
    // строка меню мака: монохромный шаблонный значок, система красит его под светлую и тёмную тему
    const img = loadIcon(IS_MAC ? 'trayTemplate.png' : 'tray.png');
    if (IS_MAC) img.setTemplateImage(true);
    tray = new Tray(img);
    if (!IS_MAC) tray.on('click', () => showMain()); // на маке клик открывает меню, как у всех значков строки меню
  }
  const np = nowPlaying;
  tray.setToolTip(np && np.title ? `${np.title}${np.artist ? ' — ' + np.artist : ''}` : 'Variable');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: np && np.title ? (np.title.length > 40 ? np.title.slice(0, 39) + '…' : np.title) : 'Ничего не играет', enabled: false },
    { type: 'separator' },
    { label: np && np.playing ? 'Пауза' : 'Играть', click: () => command('playPause') },
    { label: 'Следующий', click: () => command('next') },
    { label: 'Предыдущий', click: () => command('prev') },
    { type: 'separator' },
    { label: 'Открыть Variable', click: () => showMain() },
    { label: miniMode ? 'Обычный режим' : 'Мини-режим', click: () => command('mini') },
    { type: 'separator' },
    { label: 'Выйти', click: () => command('quit') },
  ]));
}
function setThumbar() {
  if (!win || process.platform !== 'win32') return;
  const ic = (n) => loadIcon(`tb-${n}.png`);
  try {
    win.setThumbarButtons([
      { tooltip: 'Предыдущий', icon: ic('prev'), click: () => command('prev') },
      { tooltip: nowPlaying?.playing ? 'Пауза' : 'Играть', icon: ic(nowPlaying?.playing ? 'pause' : 'play'), click: () => command('playPause') },
      { tooltip: 'Следующий', icon: ic('next'), click: () => command('next') },
    ]);
  } catch {}
}
function applyAutostart() {
  if (TEST_SCRIPT) return;
  try {
    if (IS_MAC) { app.setLoginItemSettings({ openAtLogin: !!settings.system.autostart }); return; } // на маке аргументы не передаются
    const opts = { openAtLogin: !!settings.system.autostart, args: ['--autostart'] };
    if (!app.isPackaged) { opts.path = process.execPath; opts.args = [path.resolve(__dirname), '--autostart']; }
    app.setLoginItemSettings(opts);
  } catch {}
}
function openedAtLogin() {
  if (IS_MAC) { try { return !!app.getLoginItemSettings().wasOpenedAtLogin; } catch { return false; } }
  return args.includes('--autostart');
}
// Меню мака: без него нет ⌘Q, ⌘, и копирования в поиске, а в меню висит «Electron»
function buildAppMenu() {
  if (!IS_MAC) return;
  const send = (cmd) => () => command(cmd);
  const toUI = (cmd) => () => { showMain(); win?.webContents.send('cmd', cmd); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Variable', submenu: [
      { role: 'about', label: 'О Variable' }, { type: 'separator' },
      { label: 'Настройки…', accelerator: 'Cmd+,', click: toUI('settings') }, { type: 'separator' },
      { role: 'hide', label: 'Скрыть Variable' }, { role: 'hideOthers', label: 'Скрыть остальные' }, { role: 'unhide', label: 'Показать все' }, { type: 'separator' },
      { label: 'Завершить Variable', accelerator: 'Cmd+Q', click: () => command('quit') },
    ] },
    { label: 'Файл', submenu: [
      { label: 'Добавить папку…', accelerator: 'Cmd+O', click: toUI('addFolder') },
      { label: 'Добавить файлы…', accelerator: 'Shift+Cmd+O', click: toUI('addFiles') },
      { label: 'Новый плейлист', accelerator: 'Cmd+N', click: toUI('newPlaylist') }, { type: 'separator' },
      { role: 'close', label: 'Закрыть окно' },
    ] },
    { label: 'Правка', submenu: [
      { role: 'undo', label: 'Отменить' }, { role: 'redo', label: 'Повторить' }, { type: 'separator' },
      { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' }, { role: 'paste', label: 'Вставить' }, { role: 'selectAll', label: 'Выбрать все' }, { type: 'separator' },
      { label: 'Найти', accelerator: 'Cmd+F', click: toUI('find') },
    ] },
    // подписи клавиш видны в меню, но меню их не перехватывает: пробел и стрелки нужны в поле поиска
    { label: 'Управление', submenu: [
      { label: 'Играть / пауза', accelerator: 'Space', registerAccelerator: false, click: send('playPause') },
      { label: 'Следующий трек', accelerator: 'Cmd+Right', registerAccelerator: false, click: send('next') },
      { label: 'Предыдущий трек', accelerator: 'Cmd+Left', registerAccelerator: false, click: send('prev') }, { type: 'separator' },
      { label: 'Громче', accelerator: 'Cmd+Up', registerAccelerator: false, click: send('volUp') },
      { label: 'Тише', accelerator: 'Cmd+Down', registerAccelerator: false, click: send('volDown') }, { type: 'separator' },
      { label: 'В избранное', accelerator: 'L', registerAccelerator: false, click: send('like') },
      { label: 'Сейчас играет', accelerator: 'F', registerAccelerator: false, click: toUI('nowPlaying') },
    ] },
    { label: 'Окно', submenu: [
      { role: 'minimize', label: 'Свернуть' }, { role: 'zoom', label: 'Изменить масштаб' },
      { label: 'Мини-режим', accelerator: 'Shift+Cmd+M', click: () => command('mini') }, { type: 'separator' },
      { role: 'front', label: 'Все окна — на передний план' },
    ] },
  ]));
}
function audioArgs(argv) { return argv.filter((a) => !a.startsWith('--') && AUDIO_EXT.has(path.extname(a).toLowerCase()) && fs.existsSync(a)); }

// ---------- IPC ----------
function setupIPC() {
  ipcMain.handle('init', () => ({ settings, library, failed: failedHotkeys, defaults: structuredClone(DEFAULTS), version: app.getVersion(), openFiles: [...audioArgs(args), ...pendingOpen.splice(0)], mini: miniMode, platform: process.platform }));
  ipcMain.handle('settings:save', (_e, s) => {
    const prev = settings; settings = deepMerge(structuredClone(DEFAULTS), s);
    writeJSONSoon(settingsFile, () => settings);
    if (JSON.stringify(prev.hotkeys) !== JSON.stringify(settings.hotkeys)) registerHotkeys();
    if (prev.system.autostart !== settings.system.autostart) applyAutostart();
    if (JSON.stringify(prev.overlay) !== JSON.stringify(settings.overlay)) {
      const o = settings.overlay, modeChanged = prev.overlay.mode !== o.mode;
      if (modeChanged || !o.enabled) hideOverlay(true);
      if (!o.enabled) {} else if (notchMode()) setTimeout(() => showOverlay(true, !modeChanged), modeChanged ? 420 : 0); else if (modeChanged) {} else if (settings.overlay.always) showOverlay(true); else if (prev.overlay.always) hideOverlay(); else if (overlayWin?.isVisible()) placeOverlay();
    }
    return { failed: failedHotkeys };
  });
  ipcMain.handle('library:save', (_e, l) => { library = l; writeJSONSoon(libraryFile, () => library, 800); });
  ipcMain.handle('pick:files', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Добавить музыку', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Музыка', extensions: [...AUDIO_EXT].map((e) => e.slice(1)) }] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('pick:folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Добавить папку с музыкой', properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('pick:background', async (_e, kind) => {
    const filters = kind === 'video' ? [{ name: 'Видео', extensions: ['mp4', 'webm', 'mkv', 'mov'] }] : [{ name: 'Картинки', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp'] }];
    const r = await dialog.showOpenDialog(win, { title: kind === 'video' ? 'Видео для фона' : 'Картинка для фона', properties: ['openFile'], filters });
    return r.canceled ? null : r.filePaths[0];
  });
  // свой шрифт: копия в userData/fonts, отдаётся через app://font/
  ipcMain.handle('pick:font', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Свой шрифт', properties: ['openFile'], filters: [{ name: 'Шрифты', extensions: ['ttf', 'otf', 'woff', 'woff2'] }] });
    if (r.canceled) return null;
    const src = r.filePaths[0], ext = path.extname(src).toLowerCase();
    if (!FONT_EXT[ext]) return null;
    const id = 'f' + crypto.createHash('md5').update(fs.readFileSync(src)).digest('hex').slice(0, 10);
    fs.mkdirSync(fontDir, { recursive: true });
    fs.copyFileSync(src, path.join(fontDir, id + ext));
    return { id, file: id + ext, name: path.basename(src, ext).replace(/[-_]+/g, ' ').slice(0, 28) };
  });
  ipcMain.handle('font:remove', (_e, file) => { try { fs.unlinkSync(path.join(fontDir, path.basename(file))); } catch {} });
  ipcMain.handle('scan', (e, paths) => scan(paths, e.sender));
  ipcMain.handle('exists', (_e, p) => fs.existsSync(p));
  ipcMain.on('reveal', (_e, p) => shell.showItemInFolder(p));
  ipcMain.on('win', (_e, action) => {
    if (!win) return;
    if (action === 'min') win.minimize();
    else if (action === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (action === 'close') win.close();
    else if (action === 'mini') setMini(!miniMode);
    else if (action === 'quit') command('quit');
  });
  ipcMain.on('np', (_e, np) => {
    const prev = nowPlaying; nowPlaying = np;
    const trackChanged = !prev || prev.id !== np.id;
    if (trackChanged || prev.playing !== np.playing || prev.title !== np.title) { buildTray(); setThumbar(); }
    if (overlayWin) overlayWin.webContents.send('overlay:data', overlayPayload());
    if (np.id && trackChanged && np.playing) showOverlay();
    else if (notchMode() && np.id && !overlayWin?.isVisible()) showOverlay(true, true);
    else if (settings.overlay.always && np.id) showOverlay();
  });
  ipcMain.on('overlay:test', () => {
    if (!nowPlaying?.id) { demoUntil = Date.now() + 15000; setTimeout(() => overlayWin?.webContents.send('overlay:data', overlayPayload()), 15100); }
    showOverlay(true);
  });
  ipcMain.on('overlay:hover', (_e, h) => {
    overlayHover = h;
    // чёлка: пока курсор над панелью — ловим клики, ушёл — снова пропускаем их сквозь окно
    if (notchMode() && overlayWin && !notchTimer) overlayWin.setIgnoreMouseEvents(!h, { forward: true });
  });
  ipcMain.on('overlay:cmd', (_e, cmd) => { command(cmd); if (!settings.overlay.always) { clearTimeout(overlayTimer); overlayTimer = setTimeout(tryHideOverlay, Math.max(1, settings.overlay.duration) * 1000); } });
  // мак: «светофор» переезжает вслед за раскладкой (в сайдбар или в шапку)
  ipcMain.on('traffic', (_e, p) => { if (IS_MAC && win && win.setWindowButtonPosition) win.setWindowButtonPosition(p); });
  ipcMain.on('hotkeys:pause', (_e, p) => { hotkeysPaused = p; registerHotkeys(); });
}

// ---------- тестовый сценарий (скриншоты для самопроверки) ----------
async function runDevScript(file) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8'));
  const outDir = path.dirname(file);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) log.push('[console] ' + msg); });
  await sleep(1500);
  for (const s of steps) {
    try {
      if (s.size) { win.setContentSize(s.size[0], s.size[1]); await sleep(200); }
      if (s.js) { const r = await win.webContents.executeJavaScript(s.js, true); if (r !== undefined) log.push(`[js] ${JSON.stringify(r)}`); }
      if (s.main === 'overlay') showOverlay(true);
      if (s.overlayJs && overlayWin) { await sleep(300); const r = await overlayWin.webContents.executeJavaScript(s.overlayJs, true); if (r !== undefined) log.push(`[ov] ${JSON.stringify(r)}`); }
      if (s.main === 'mini') setMini(!miniMode);
      await sleep(s.wait ?? 400);
      if (s.shot) { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(outDir, s.shot), img.toPNG()); }
      if (s.overlayShot && overlayWin) { const img = await overlayWin.webContents.capturePage(); fs.writeFileSync(path.join(outDir, s.overlayShot), img.toPNG()); }
    } catch (e) { log.push(`[error] ${s.shot || s.js?.slice(0, 60)}: ${e.message}`); }
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  quitting = true; app.quit();
}

// ---------- запуск ----------
// Finder: «Открыть с помощью» и перетаскивание на иконку в Доке
app.on('open-file', (e, file) => {
  e.preventDefault();
  if (!AUDIO_EXT.has(path.extname(file).toLowerCase())) return;
  if (win && !win.webContents.isLoading()) { showMain(); win.webContents.send('open-files', [file]); } else pendingOpen.push(file);
});
if (!TEST_SCRIPT && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    showMain();
    const files = audioArgs(argv.slice(1));
    if (files.length && win) win.webContents.send('open-files', files);
  });
  app.whenReady().then(() => {
    fs.mkdirSync(coverDir, { recursive: true });
    const raw = readJSON(settingsFile, {});
    settings = deepMerge(structuredClone(DEFAULTS), raw);
    if (raw.theme && raw.theme.v == null) settings.theme.v = 1; // старые настройки (Aura): дефолтное v:2 не должно скрыть их от миграции
    library = { tracks: [], playlists: [], favorites: [], ...readJSON(libraryFile, {}) };
    if (!IS_MAC) app.setAppUserModelId('variable.player');
    if (IS_MAC && !app.isPackaged && app.dock) app.dock.setIcon(iconPath('icon.png')); // в режиме разработки в Доке иконка Electron
    buildAppMenu();
    registerProtocol(); setupIPC(); createWindow(); createOverlay();
    if (!TEST_SCRIPT) { buildTray(); registerHotkeys(); if (!IS_MAC || settings.system.autostart) applyAutostart(); } // на маке без автозапуска не трогаем: иначе ошибка прав в логе
    win.webContents.once('did-finish-load', () => { setThumbar(); if (TEST_SCRIPT) runDevScript(TEST_SCRIPT); });
    screen.on('display-metrics-changed', () => overlayWin?.isVisible() && placeOverlay());
  });
  app.on('before-quit', () => { quitting = true; saveBounds(); flushAll(); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => app.quit());
  app.on('activate', () => showMain()); // клик по иконке в Доке возвращает спрятанное окно
}
process.on('uncaughtException', (e) => console.error('uncaught', e));
