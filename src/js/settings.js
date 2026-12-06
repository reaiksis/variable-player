// Панель настроек: оформление, визуализатор, звук, плашка, клавиши, система
import { $, $$, S, IS_MAC, esc, getPath, setPath, saveSettings, on, emit, PRESETS, FONTS, clamp, SKINS, skinOf, isLight, debounce } from './core.js';
import { SKIN_LIST } from './skins.js';
import { icon } from './icons.js';
import { FREQS, EQ_PRESETS } from './audio.js';

const drawer = $('#drawer'), body = $('#drBody'), tabsEl = $('#drTabs');
let hooks = {}, tab = 'look', recording = null;
const TABS = [['look', 'Стиль'], ['layout', 'Раскладка'], ['viz', 'Визуализатор'], ['sound', 'Звук'], ['overlay', 'Уведомление'], ['keys', 'Клавиши'], ['system', 'Система']];

// ---- конструкторы полей ----
const fld = (label, hint, ctrl, col) => `<div class="fld${col ? ' col' : ''}">${label ? `<div class="fld-l"><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div>` : ''}<div class="fld-v">${ctrl}</div></div>`;
const sw = (path, label, hint, what) => fld(label, hint, `<button class="sw" role="switch" aria-label="${esc(label)}" aria-checked="${!!getPath(S.settings, path)}" data-sw="${path}" data-what="${what}"></button>`);
function range(path, label, min, max, step, what, fmt = 'n', hint = '') {
  const v = getPath(S.settings, path);
  return fld(label, hint, `<input type="range" aria-label="${esc(label)}" min="${min}" max="${max}" step="${step}" value="${v}" data-range="${path}" data-what="${what}" data-fmt="${fmt}" style="--p:${((v - min) / (max - min)) * 100}%"><output>${fmtVal(v, fmt)}</output>`);
}
function fmtVal(v, fmt) {
  v = +v;
  if (fmt === '%') return Math.round(v * 100) + '%';
  if (fmt === 'px') return Math.round(v) + ' px';
  if (fmt === 's') return v + ' с';
  if (fmt === 'x') return v.toFixed(2).replace(/0$/, '') + '×';
  if (fmt === 'db') return (v > 0 ? '+' : '') + v + ' дБ';
  return String(Math.round(v * 100) / 100);
}
const seg = (path, opts, what, cur = getPath(S.settings, path)) => `<div class="seg${opts.length === 5 ? ' five' : ''}" role="radiogroup">${opts.map(([v, l]) => `<button role="radio" aria-checked="${cur === v}" class="${cur === v ? 'on' : ''}" data-seg="${path}" data-val="${v}" data-what="${what}">${l}</button>`).join('')}</div>`;
// карточка скина: мини-окно из палитры текущего режима — характер видно по рамке, тени и шрифту
function skinCard(k, mode, on) {
  const p = { ...SKINS.classic.palette[mode], ...k.palette[mode] };
  const bg = k.glass ? 'radial-gradient(circle at 20% 15%, var(--b1), transparent 60%), radial-gradient(circle at 85% 40%, var(--b3), transparent 60%), var(--base)' : k.ownColors ? p.bg : 'var(--base)';
  const acc = k.ownColors ? p.accent : 'var(--accent)', fg = p.fg || '255,255,255';
  const disp = (k.fonts?.display || 'inherit').replace(/"/g, "'");
  const pv = Object.entries(k.preview || {}).map(([a, v]) => `${a.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${v}`).join(';');
  return `<button class="skin-card${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-skin="${k.id}" title="${esc(k.hint || '')}">
    <i class="sk-win" style="background:${bg};${pv}"><i class="sk-side" style="background:${p.surface}"></i><b style="background:rgba(${fg},.85)"></b><b style="background:rgba(${fg},.4)"></b><u style="background:${acc}"></u><span style="font-family:${disp};color:rgb(${fg})">Aa</span></i>
    <span class="sk-name">${esc(k.name)}</span></button>`;
}
const color = (path, label) => fld(label, '', `<label class="swatch" style="background:${getPath(S.settings, path)}"><input type="color" aria-label="${esc(label)}" value="${getPath(S.settings, path)}" data-color="${path}"></label>`);
const presetBg = (p) => `background: radial-gradient(circle at 20% 15%, ${p.blobs[0]}, transparent 60%), radial-gradient(circle at 85% 30%, ${p.blobs[1]}, transparent 60%), radial-gradient(circle at 50% 100%, ${p.blobs[2]}, transparent 65%), ${p.base}; --pa:${p.accent}`;

// стиль со своими цветами: «как в стиле» или свои акценты поверх его фактуры
function ownColors(sk, t, mode) {
  const o = t.skinColors?.[sk.id] || {}, own = sk.palette[mode];
  const styled = !o.accent && !o.accent2;
  const pair = (a, b) => `background: linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)`;
  const cur = (k) => o[k] || own[k];
  const chips = [`<button class="preset${styled ? ' on' : ''}" data-skp=""><i style="${pair(own.accent, own.accent2)}"></i>Как в стиле</button>`,
    ...PRESETS.map((p) => `<button class="preset${o.accent === p.accent && o.accent2 === p.accent2 ? ' on' : ''}" data-skp="${p.id}"><i style="${pair(p.accent, p.accent2)}"></i>${p.name}</button>`)].join('');
  const swc = (k, label, hint) => fld(label, hint, `<button class="sw" role="switch" aria-label="${esc(label)}" aria-checked="${!!o[k]}" data-sksw="${k}"></button>`);
  const pick = (k, label) => fld(label, '', `<label class="swatch" style="background:${cur(k)}"><input type="color" aria-label="${esc(label)}" value="${cur(k)}" data-skc="${k}"></label>`);
  return `<div class="sec"><h3>Цвета</h3>
  <p class="note">Фактура и фон остаются как у стиля «${esc(sk.name)}», меняются акценты: кнопки, выделение, прогресс.</p>
  <div class="presets">${chips}</div>
  ${swc('cover', 'Цвет из обложки', 'Акцент подстраивается под играющий трек')}
  ${swc('mono', 'Один цвет', 'Без второго цвета: оттенки строятся из акцента')}
  ${pick('accent', 'Акцент')}${o.mono ? '' : pick('accent2', 'Второй цвет')}
</div>`;
}
const skinOverride = () => { const th = S.settings.theme; th.skinColors ||= {}; return (th.skinColors[th.skin] ||= {}); };

// ---- вкладки ----
const PAGES = {
  look() {
    const t = S.settings.theme, sk = skinOf(), file = t.bgPath ? t.bgPath.split(/[\\/]/).pop() : '';
    const needFile = t.bgType === 'image' || t.bgType === 'video', mode = isLight() ? 'light' : 'dark';
    const fontOpts = [['', 'Как в стиле'], ['Manrope', 'Manrope'], ['Unbounded', 'Unbounded'], ['Segoe', IS_MAC ? 'Системный' : 'Segoe'], ['Serif', 'Serif'], ['Mono', 'Моно'], ['Soledago', '<span style="font-family:Soledago">Soledago</span>'], ...(t.userFonts || []).map((f) => [f.id, `<span style="font-family:'${f.id}', var(--font)">${esc(f.name)}</span>`])];
    const ownFont = (t.userFonts || []).find((f) => f.id === t.font);
    return `
<div class="sec"><h3>Стиль</h3>
  <div class="skins" role="radiogroup" aria-label="Стиль интерфейса">${SKIN_LIST.map((k) => skinCard(k, mode, k.id === sk.id)).join('')}</div>
</div>
<div class="sec"><h3>Тема</h3>
  ${fld('', '', seg('theme.mode', [['system', 'Как в системе'], ['dark', 'Тёмная'], ['light', 'Светлая']], 'theme'), true)}
</div>
${sk.ownColors ? ownColors(sk, t, mode) : `
<div class="sec"><h3>Палитра</h3>
  <div class="presets">${PRESETS.map((p) => `<button class="preset${t.preset === p.id ? ' on' : ''}" data-preset="${p.id}"><i style="${presetBg(p)}"></i>${p.name}</button>`).join('')}
  ${S.settings.customPresets.map((p, i) => `<button class="preset${t.preset === p.id ? ' on' : ''}" data-custom="${i}"><span class="del" data-del="${i}" title="Удалить пресет">${icon('x', 12)}</span><i style="${presetBg(p.theme)}"></i>${esc(p.name)}</button>`).join('')}</div>
  <div class="row-btns"><button class="btn plain" data-do="savePreset">${icon('plus', 15)}Сохранить как свой пресет</button></div>
  ${sw('theme.coverAccent', 'Цвет из обложки', 'Акцент подстраивается под играющий трек', 'theme')}
  ${sw('theme.mono', 'Один цвет', 'Без второго цвета: оттенки и фон строятся из акцента', 'theme')}
  ${color('theme.accent', 'Акцент')}${t.mono ? '' : color('theme.accent2', 'Второй цвет')}${color('theme.base', 'Основа фона')}
</div>
<div class="sec"><h3>Фон</h3>
  ${fld('', '', seg('theme.bgType', [['cover', 'Обложка'], ['mesh', 'Градиент'], ['image', 'Картинка'], ['video', 'Видео'], ['solid', 'Цвет']], 'theme'), true)}
  ${needFile ? fld(t.bgType === 'video' ? 'Файл видео' : 'Файл картинки', '', `<span class="file-name" title="${esc(t.bgPath)}">${esc(file || 'не выбран')}</span><button class="btn plain" data-do="pickBg">Выбрать</button>`) : ''}
  ${(t.bgType === 'mesh' || t.bgType === 'cover') && !t.mono ? `${color('theme.blobs.0', 'Пятно 1')}${color('theme.blobs.1', 'Пятно 2')}${color('theme.blobs.2', 'Пятно 3')}` : ''}
  ${range('theme.bgDim', 'Затемнение', 0, 0.85, 0.01, 'theme', '%')}
  ${t.bgType !== 'solid' && t.bgType !== 'mesh' ? range('theme.bgBlur', 'Размытие фона', 0, 60, 1, 'theme', 'px') : ''}
  ${t.bgType === 'mesh' || t.bgType === 'cover' ? sw('theme.animateBg', 'Движение фона', 'Цветовые пятна медленно плывут', 'theme') : ''}
  ${sw('theme.grain', 'Зерно', 'Лёгкая плёночная фактура', 'theme')}
</div>`}
${sk.glass ? `<div class="sec"><h3>Стекло</h3>
  ${range('theme.lens', 'Преломление', 0, 1, 0.05, 'theme', '%', 'Насколько сильно кромка панелей загибает фон. 0 — плоское стекло')}
  ${sw('theme.chroma', 'Радужный край', 'Цвета чуть расходятся у кромки, как в настоящей линзе', 'theme')}
  ${range('theme.glassBlur', 'Матовость', 0, 30, 1, 'theme', 'px', 'Меньше — прозрачнее и живее, больше — спокойнее под текстом')}
  ${range('theme.glassOpacity', 'Плотность', 0.02, 0.4, 0.01, 'theme', '%')}
  ${range('theme.saturation', 'Насыщенность', 100, 220, 5, 'theme')}
</div>` : ''}
<div class="sec"><h3>Текст и форма</h3>
  ${fld('Шрифт', '', seg('theme.font', fontOpts.map(([v, l]) => [v, l]), 'theme', t.font ?? ''), true)}
  <div class="row-btns"><button class="btn plain" data-do="addFont">${icon('plus', 15)}Свой шрифт (TTF, OTF, WOFF)</button>${ownFont ? `<button class="btn plain" data-do="delFont">Удалить «${esc(ownFont.name)}»</button>` : ''}</div>
  ${fld('Скругление', t.radius == null ? 'Как в стиле' : 'Своё', `<input type="range" aria-label="Скругление" min="0" max="34" step="1" value="${t.radius ?? sk.radius}" data-range="theme.radius" data-what="theme" data-fmt="px" style="--p:${((t.radius ?? sk.radius) / 34) * 100}%"><output>${t.radius ?? sk.radius} px</output>${t.radius != null ? `<button class="ib sm" data-do="radiusReset" title="Как в стиле" aria-label="Скругление как в стиле">${icon('x', 14)}</button>` : ''}`)}
  ${range('theme.scale', 'Масштаб интерфейса', 0.85, 1.3, 0.05, 'theme', '%')}
</div>
<div class="sec"><h3>Движение и прозрачность</h3>
  ${fld('Анимации', '', seg('theme.motion', [['system', 'Как в системе'], ['full', 'Все'], ['reduce', 'Меньше']], 'theme'), true)}
  ${sw('theme.translucency', 'Прозрачность панелей', 'Выключи, если важнее читаемость или слабая видеокарта', 'theme')}
</div>
<div class="sec"><h3>Для продвинутых</h3>
  ${fld('Свой CSS', 'Применяется сразу, поверх стиля. Если всё сломалось: ' + (IS_MAC ? '⌘⇧0' : 'Ctrl + Shift + 0') + ' сбрасывает вид', `<span></span>`, true)}
  <textarea class="css-box" id="cssBox" spellcheck="false" placeholder=".row { height: 64px; }">${esc(t.customCss || '')}</textarea>
  <div class="row-btns"><button class="btn plain" data-do="exportLook">Скопировать вид</button><button class="btn plain" data-do="importLook">Вставить вид</button><button class="btn plain" data-do="resetLook">Сбросить вид</button></div>
</div>`;
  },
  layout() {
    const L = S.settings.layout;
    // схема окна: прямоугольники в процентах — навигация снаружи, плеер внутри, остаток — содержимое
    const scheme = (nav, dock) => {
      const g = 5, nv = L.rail ? 10 : 20, nh = 12, dv = 24, dh = 14;
      let l = g, r = g, t = g, b = g; const box = (cls, x, y, w, h) => `<${cls} style="left:${x}%;top:${y}%;width:${w}%;height:${h}%"></${cls}>`;
      let out = '';
      if (nav === 'left') { out += box('b', l, t, nv, 100 - t - b); l += nv + g; }
      if (nav === 'right') { out += box('b', 100 - r - nv, t, nv, 100 - t - b); r += nv + g; }
      if (nav === 'top') { out += box('b', l, t, 100 - l - r, nh); t += nh + g; }
      if (nav === 'bottom') { out += box('b', l, 100 - b - nh, 100 - l - r, nh); b += nh + g; }
      if (dock === 'left') { out += box('u', l, t, dv, 100 - t - b); l += dv + g; }
      if (dock === 'right') { out += box('u', 100 - r - dv, t, dv, 100 - t - b); r += dv + g; }
      if (dock === 'top') { out += box('u', l, t, 100 - l - r, dh); t += dh + g; }
      if (dock === 'bottom') { out += box('u', l, 100 - b - dh, 100 - l - r, dh); b += dh + g; }
      return out + box('s', l, t, 100 - l - r, 100 - t - b);
    };
    const SIDES = [['left', 'Слева'], ['top', 'Сверху'], ['right', 'Справа'], ['bottom', 'Снизу']];
    const picks = (key, cur, aria) => `<div class="lay-picks" role="radiogroup" aria-label="${aria}">${SIDES.map(([v, label]) => {
      const on = cur === v, nav = key === 'nav' ? v : L.nav, dock = key === 'dock' ? v : L.dock;
      return `<button class="lay-pick${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-seg="layout.${key}" data-val="${v}" data-what="theme"><i>${scheme(nav, dock)}</i>${label}</button>`;
    }).join('')}</div>`;
    return `
<div class="sec"><h3>Навигация</h3>
  ${picks('nav', L.nav, 'Где навигация')}
  ${sw('layout.npFull', '«Сейчас играет» на всё окно', 'Большая обложка, название и управление без боковых панелей. Переключается и кнопкой на самом экране (F)', 'theme')}
  ${sw('layout.rail', 'Только иконки', 'Без подписей, занимает меньше места. В узком окне включается сама', 'theme')}
</div>
<div class="sec"><h3>Плеер</h3>
  ${picks('dock', L.dock, 'Где плеер')}
  ${fld('Панели', 'С зазором над фоном или прижаты к краям окна', seg('layout.float', [[true, 'Плавают'], [false, 'У краёв']], 'theme'))}
</div>
<div class="sec"><h3>Список треков</h3>
  ${fld('Плотность', '', seg('layout.density', [['compact', 'Плотно'], ['regular', 'Обычно'], ['comfortable', 'Просторно']], 'theme'), true)}
</div>`;
  },
  viz() {
    return `
<div class="sec"><h3>Визуализатор</h3>
  ${sw('viz.enabled', 'Показывать визуализатор', 'Рисуется только пока играет музыка', 'viz')}
  ${fld('Вид', '', seg('viz.style', [['bars', 'Столбики'], ['mirror', 'Зеркало'], ['wave', 'Волна'], ['osc', 'Линия'], ['radial', 'Кольцо']], 'viz'), true)}
  <p class="note">«Кольцо» работает на экране «Сейчас играет»: обложка превращается в пластинку и крутится.</p>
  ${fld('Цвет', '', seg('viz.color', [['accent', 'Акцент'], ['rainbow', 'Радуга'], ['mono', 'Моно']], 'viz'))}
</div>
<div class="sec"><h3>Где показывать</h3>
  ${sw('viz.inMain', 'Под списком треков', '', 'viz')}
  ${sw('viz.inNP', 'На экране «Сейчас играет»', '', 'viz')}
  ${sw('viz.coverPulse', 'Пульс обложки', 'Обложка слегка дышит в такт басу', 'viz')}
</div>
<div class="sec"><h3>Чувствительность и плавность</h3>
  ${range('viz.sens', 'Чувствительность', 0.4, 2.5, 0.05, 'viz', 'x')}
  ${range('viz.smooth', 'Плавность', 0.4, 0.95, 0.01, 'viz', '%')}
  ${range('viz.bars', 'Число полос', 16, 140, 2, 'viz')}
  ${range('viz.height', 'Высота под списком', 60, 340, 10, 'viz', 'px')}
  ${range('viz.opacity', 'Яркость', 0.1, 1, 0.05, 'viz', '%')}
  <div class="row-btns"><button class="btn plain" data-do="resetViz">Сбросить</button></div>
</div>`;
  },
  sound() {
    const eq = S.settings.eq;
    const band = (i, label, v, cls = '') => `<label class="eq-band ${cls}"><output>${v > 0 ? '+' : ''}${v}</output><input type="range" min="-12" max="12" step="1" value="${v}" data-eq="${i}" aria-label="${label} Гц" style="--p:${((v + 12) / 24) * 100}%"><span>${label}</span></label>`;
    return `
<div class="sec"><h3>Эквалайзер</h3>
  ${sw('eq.enabled', 'Включить эквалайзер', '', 'eq')}
  <div class="chips">${Object.entries(EQ_PRESETS).map(([k, [n]]) => `<button class="chip${eq.preset === k ? ' on' : ''}" data-eqp="${k}">${n}</button>`).join('')}${(eq.user || []).map((u) => `<button class="chip${eq.preset === u.id ? ' on' : ''}" data-eqp="${u.id}">${esc(u.name)}</button>`).join('')}</div>
  <div class="eq${eq.enabled ? '' : ' off'}">${band('pre', 'Общий', eq.preamp, 'pre')}${FREQS.map((f, i) => band(i, f >= 1000 ? f / 1000 + 'к' : f, eq.gains[i])).join('')}</div>
  <div class="row-btns"><button class="btn plain" data-do="saveEq">${icon('plus', 15)}Сохранить как свой</button>${(eq.user || []).some((u) => u.id === eq.preset) ? `<button class="btn plain" data-do="delEq">Удалить «${esc(eq.user.find((u) => u.id === eq.preset).name)}»</button>` : ''}</div>
</div>
<div class="sec"><h3>Воспроизведение</h3>
  ${range('player.speed', 'Скорость', 0.5, 2, 0.05, 'speed', 'x')}
  <div class="row-btns"><button class="btn plain" data-do="resetSpeed">Обычная скорость</button></div>
</div>`;
  },
  overlay() {
    const o = S.settings.overlay, notch = IS_MAC && o.mode === 'notch';
    const pos = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];
    const names = { 'top-left': 'Сверху слева', 'top-center': 'Сверху по центру', 'top-right': 'Сверху справа', 'bottom-left': 'Снизу слева', 'bottom-center': 'Снизу по центру', 'bottom-right': 'Снизу справа' };
    return `
<div class="sec"><h3>Уведомление о треке</h3>
  <p class="note">Поверх всех окон: показывает трек при переключении и даёт управлять им, не открывая плеер.</p>
  ${sw('overlay.enabled', 'Показывать уведомление', '', 'overlay')}
  ${IS_MAC ? fld('Вид', notch ? 'Капсула в чёлке. Наведи на вырез — откроется панель с управлением' : 'Карточка в углу экрана', seg('overlay.mode', [['card', 'Карточка'], ['notch', 'В чёлке']], 'overlay'), true) : ''}
  ${notch ? `${range('overlay.duration', 'Сколько показывать трек при смене', 2, 12, 1, 'overlay', 's', 'Капсула выдвигается с названием и сама прячется обратно')}` : `
  ${fld('Место на экране', names[o.position], `<div class="screen">${pos.map((p) => `<button data-pos="${p}" class="${o.position === p ? 'on' : ''}" aria-label="${names[p]}" title="${names[p]}"></button>`).join('')}</div>`, true)}
  ${sw('overlay.always', 'Держать на экране всегда', 'Иначе появляется при смене трека и прячется сама', 'overlay')}
  ${o.always ? '' : range('overlay.duration', 'Сколько висит', 2, 12, 1, 'overlay', 's')}
  ${o.always ? '' : sw('overlay.hideWhenFocused', 'Не показывать, когда открыт плеер', 'Уведомление нужно, когда Variable свёрнут или за другими окнами', 'overlay')}
  ${range('overlay.scale', 'Размер', 0.8, 1.4, 0.05, 'overlay', '%')}`}
  <div class="row-btns"><button class="btn plain" data-do="testOverlay">Показать пример</button></div>
</div>`;
  },
  keys() {
    const names = { playPause: 'Играть / пауза', next: 'Следующий трек', prev: 'Предыдущий трек', volUp: 'Громче', volDown: 'Тише', like: 'В избранное', showHide: 'Показать или скрыть плеер', mini: 'Мини-режим' };
    return `
<div class="sec"><h3>Глобальные клавиши</h3>
  <p class="note">Работают в любой программе, даже когда Variable свёрнут. Нажми на сочетание и введи новое. ${IS_MAC ? '⌫' : 'Backspace'} очищает, Esc отменяет. Мультимедийные клавиши клавиатуры работают сами.</p>
  ${Object.entries(names).map(([k, n]) => { const v = S.settings.hotkeys[k]; return `<div class="hk"><div class="hk-l">${n}${S.failedHotkeys.includes(k) ? '<small>Сочетание занято другой программой</small>' : ''}</div><div class="hk-v"><button class="keycap${v ? '' : ' none'}" data-hk="${k}">${v ? esc(prettyKey(v)) : 'Не задано'}</button></div></div>`; }).join('')}
  <div class="row-btns"><button class="btn plain" data-do="resetKeys">Вернуть стандартные</button></div>
</div>
<div class="sec"><h3>В окне плеера</h3>
  <div class="keys">
    <kbd>Пробел</kbd><span>Играть / пауза</span><kbd>← →</kbd><span>Перемотка на 5 секунд</span><kbd>${MOD} ← →</kbd><span>Предыдущий и следующий трек</span>
    <kbd>${MOD} ↑ ↓</kbd><span>Громкость</span><kbd>↑ ↓, Enter</kbd><span>Выбрать трек в списке и включить</span><kbd>L</kbd><span>В избранное</span><kbd>M</kbd><span>Без звука</span>
    <kbd>F</kbd><span>Экран «Сейчас играет»</span><kbd>${MOD} F</kbd><span>Поиск</span><kbd>${IS_MAC ? '⌫' : 'Delete'}</kbd><span>Убрать выбранное из библиотеки</span><kbd>${MOD} ,</kbd><span>Настройки</span>
  </div>
</div>`;
  },
  system() {
    return `
<div class="sec"><h3>Запуск и окно</h3>
  ${IS_MAC ? sw('system.closeToTray', 'Оставлять в строке меню', 'Закрытие окна не останавливает музыку, плеер остаётся значком в строке меню. Выйти: ⌘Q', 'system') : sw('system.closeToTray', 'Закрывать в трей', 'Крестик прячет окно, музыка продолжает играть. Выйти можно через значок в трее', 'system')}
  ${sw('system.autostart', IS_MAC ? 'Открывать при входе в систему' : 'Запускать вместе с Windows', '', 'system')}
  ${S.settings.system.autostart ? sw('system.startMinimized', IS_MAC ? 'Открывать скрытой' : 'Запускать свёрнутой в трей', '', 'system') : ''}
</div>
<div class="sec"><h3>Библиотека</h3>
  <p class="note">Треков: ${S.lib.tracks.length}. Плейлистов: ${S.lib.playlists.length}.</p>
  <div class="row-btns"><button class="btn plain" data-do="addFolder">${icon('folder', 15)}Добавить папку</button><button class="btn plain danger" data-do="clearLib">Очистить библиотеку</button></div>
</div>
<div class="sec"><h3>О программе</h3><p class="note">Variable ${esc(S.version || '')}. Понимает MP3, FLAC, WAV, OGG, M4A, AAC и Opus.</p>
  <div class="row-btns"><button class="btn plain" data-do="quit">Выйти из Variable</button></div></div>`;
  },
};

const MOD = IS_MAC ? '⌘' : 'Ctrl +';
function prettyKey(acc) {
  if (IS_MAC) { // ⌃⌥⇧⌘ без плюсов, как в меню мака
    const m = { Ctrl: '⌃', Control: '⌃', Alt: '⌥', Option: '⌥', Shift: '⇧', Cmd: '⌘', Command: '⌘', Super: '⌘', CommandOrControl: '⌘', CmdOrCtrl: '⌘', Return: '↩', Left: '←', Right: '→', Up: '↑', Down: '↓', Space: 'Пробел', MediaNextTrack: '⏭', MediaPreviousTrack: '⏮', MediaPlayPause: '⏯' };
    const parts = acc.split('+'), key = parts.pop();
    return parts.map((k) => m[k] || k).join('') + (m[key] || key);
  }
  const map = { Left: '←', Right: '→', Up: '↑', Down: '↓', Space: 'Пробел', MediaNextTrack: 'Медиа ⏭', MediaPreviousTrack: 'Медиа ⏮', MediaPlayPause: 'Медиа ⏯', Plus: '+', Super: 'Win' };
  return acc.split('+').map((k) => map[k] || k).join(' + ');
}
function accelFromEvent(e) {
  const c = e.code; let key = null;
  if (/^Key[A-Z]$/.test(c)) key = c.slice(3); else if (/^Digit\d$/.test(c)) key = c.slice(5); else if (/^F\d{1,2}$/.test(c)) key = c;
  else if (/^Numpad\d$/.test(c)) key = 'num' + c.slice(6);
  else key = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Space: 'Space', Enter: 'Return', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`',
    NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
    MediaTrackNext: 'MediaNextTrack', MediaTrackPrevious: 'MediaPreviousTrack', MediaPlayPause: 'MediaPlayPause' }[c] || null;
  if (!key) return null;
  const mods = []; if (e.ctrlKey) mods.push('Ctrl'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey) mods.push(IS_MAC ? 'Cmd' : 'Super');
  const free = /^F\d|^Media|^num/.test(key);
  if (!mods.length && !free) return 'need-mod';
  if (mods.length === 1 && mods[0] === 'Shift' && !free) return 'need-mod';
  return [...mods, key].join('+');
}
function stopRecording() {
  if (!recording) return;
  recording = null; document.body.classList.remove('rec-key'); window.api.pauseHotkeys(false); draw();
}
addEventListener('keydown', (e) => {
  if (!recording) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') return stopRecording();
  if (e.key === 'Backspace') { S.settings.hotkeys[recording] = ''; saveSettings(); return stopRecording(); }
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
  const acc = accelFromEvent(e);
  if (!acc) return;
  if (acc === 'need-mod') return hooks.toast(IS_MAC ? 'Добавь ⌃, ⌥ или ⌘, иначе клавиша перестанет работать в других программах' : 'Добавь Ctrl или Alt, иначе клавиша перестанет работать в других программах');
  for (const k of Object.keys(S.settings.hotkeys)) if (k !== recording && S.settings.hotkeys[k] === acc) { S.settings.hotkeys[k] = ''; hooks.toast('Это сочетание было занято другим действием, там оно снято'); }
  S.settings.hotkeys[recording] = acc; saveSettings(); stopRecording();
}, true);

// ---- отрисовка и события ----
function draw(keepScroll = true) {
  const st = body.scrollTop;
  tabsEl.innerHTML = TABS.map(([k, n]) => `<button class="tab${tab === k ? ' on' : ''}" role="tab" aria-selected="${tab === k}" data-tab="${k}">${n}</button>`).join('');
  body.innerHTML = PAGES[tab]();
  body.scrollTop = keepScroll ? st : 0;
}
const structural = new Set(['theme.mono', 'theme.bgType', 'theme.mode', 'overlay.always', 'system.autostart', 'eq.enabled']);
function customTheme() { if (S.settings.theme.preset !== 'custom' && !String(S.settings.theme.preset).startsWith('u')) S.settings.theme.preset = 'custom'; else if (String(S.settings.theme.preset).startsWith('u')) S.settings.theme.preset = 'custom'; }

tabsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { stopRecording(); tab = b.dataset.tab; draw(false); } });
body.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.range) {
    const v = +t.value; setPath(S.settings, t.dataset.range, v);
    t.style.setProperty('--p', ((v - t.min) / (t.max - t.min)) * 100 + '%'); t.nextElementSibling.textContent = fmtVal(v, t.dataset.fmt);
    saveSettings(t.dataset.what);
  } else if (t.dataset.skc) {
    const o = skinOverride(); o[t.dataset.skc] = t.value; t.parentElement.style.background = t.value;
    if (o.cover) { o.cover = false; $('[data-sksw="cover"]', body)?.setAttribute('aria-checked', 'false'); }
    $$('.preset.on', body).forEach((p) => p.classList.remove('on'));
    saveSettings('theme');
  } else if (t.dataset.color) {
    setPath(S.settings, t.dataset.color, t.value); t.parentElement.style.background = t.value;
    if (/accent|base|blobs/.test(t.dataset.color)) customTheme();
    if (/accent/.test(t.dataset.color) && S.settings.theme.coverAccent) { // ручной цвет важнее цвета из обложки
      S.settings.theme.coverAccent = false; $('[data-sw="theme.coverAccent"]', body)?.setAttribute('aria-checked', 'false'); hooks.toast('«Цвет из обложки» выключен, чтобы был виден твой цвет');
    }
    $$('.preset.on', body).forEach((p) => p.classList.remove('on'));
    saveSettings('theme');
  } else if (t.dataset.eq != null) {
    const v = +t.value, eq = S.settings.eq;
    if (t.dataset.eq === 'pre') eq.preamp = v; else { eq.gains[+t.dataset.eq] = v; eq.preset = 'custom'; $$('.chip.on', body).forEach((c) => c.classList.remove('on')); }
    t.style.setProperty('--p', ((v + 12) / 24) * 100 + '%'); t.previousElementSibling.textContent = (v > 0 ? '+' : '') + v;
    saveSettings('eq');
  }
});
body.addEventListener('click', async (e) => {
  const t = e.target.closest('button, [data-del]'); if (!t) return;
  const d = t.dataset, th = S.settings.theme;
  if (d.del != null) { e.stopPropagation(); const [gone] = S.settings.customPresets.splice(+d.del, 1); if (gone && th.preset === gone.id) th.preset = 'custom'; saveSettings(); return draw(); }
  if (d.sw) { const v = !getPath(S.settings, d.sw); setPath(S.settings, d.sw, v); t.setAttribute('aria-checked', v); saveSettings(d.what); if (structural.has(d.sw)) draw(); return; }
  if (d.skin) { th.skin = d.skin; saveSettings('theme'); return draw(); }
  if (d.skp != null) { const o = skinOverride(), p = PRESETS.find((x) => x.id === d.skp); if (p) { o.accent = p.accent; o.accent2 = p.accent2; o.cover = false; } else { delete o.accent; delete o.accent2; } saveSettings('theme'); return draw(); }
  if (d.sksw) { const o = skinOverride(); o[d.sksw] = !o[d.sksw]; saveSettings('theme'); return draw(); }
  if (d.seg) { let v = d.val; if (v === 'true' || v === 'false') v = v === 'true'; if (d.seg === 'theme.font' && v === '') v = null; setPath(S.settings, d.seg, v); saveSettings(d.what); return draw(); }
  if (d.preset) { const p = PRESETS.find((x) => x.id === d.preset); Object.assign(th, { preset: p.id, paletteMode: p.mode, accent: p.accent, accent2: p.accent2, base: p.base, blobs: [...p.blobs], coverAccent: false }); saveSettings('theme'); return draw(); }
  if (d.custom != null) { const p = S.settings.customPresets[+d.custom]; const keep = S.settings.theme; S.settings.theme = { ...S.defaults.theme, ...JSON.parse(JSON.stringify(p.theme)), preset: p.id, userFonts: keep.userFonts || [] }; if (S.settings.theme.font && !FONTS[S.settings.theme.font] && !S.settings.theme.userFonts.some((f) => f.id === S.settings.theme.font)) S.settings.theme.font = null; saveSettings('theme'); return draw(); }
  if (d.eqp) { const eq = S.settings.eq, u = (eq.user || []).find((x) => x.id === d.eqp); eq.preset = d.eqp; eq.gains = [...(u ? u.gains : EQ_PRESETS[d.eqp][1])]; eq.preamp = u ? u.preamp : 0; eq.enabled = true; saveSettings('eq'); return draw(); }
  if (d.pos) { S.settings.overlay.position = d.pos; saveSettings('overlay'); draw(); return window.api.overlayTest(); }
  if (d.hk) { if (recording === d.hk) return stopRecording(); stopRecording(); recording = d.hk; document.body.classList.add('rec-key'); window.api.pauseHotkeys(true); const b = $(`[data-hk="${d.hk}"]`, body); b.classList.add('rec'); b.textContent = 'Нажми сочетание…'; return; }
  switch (d.do) {
    case 'savePreset': {
      const name = await hooks.ask({ title: 'Свой пресет', text: 'Сохранит текущие цвета, фон и настройки стекла.', input: true, placeholder: 'Название', ok: 'Сохранить' });
      if (!name) return;
      const id = 'u' + Date.now().toString(36); th.preset = id;
      const short = name.slice(0, 12);
      S.settings.customPresets.push({ id, name: short, theme: JSON.parse(JSON.stringify(th)) });
      saveSettings(); hooks.toast(`Пресет «${short}» сохранён`); return draw();
    }
    case 'pickBg': { const p = await window.api.pickBackground(th.bgType); if (p) { th.bgPath = p; customTheme(); saveSettings('theme'); draw(); } return; }
    case 'saveEq': {
      const name = await hooks.ask({ title: 'Свой эквалайзер', text: 'Сохранит текущие полосы и усиление.', input: true, placeholder: 'Название', ok: 'Сохранить' });
      if (!name) return;
      const eq = S.settings.eq, id = 'e' + Date.now().toString(36), short = name.trim().slice(0, 16);
      (eq.user ||= []).push({ id, name: short, gains: [...eq.gains], preamp: eq.preamp }); eq.preset = id;
      saveSettings('eq'); hooks.toast(`Эквалайзер «${short}» сохранён`); return draw();
    }
    case 'delEq': { const eq = S.settings.eq; eq.user = (eq.user || []).filter((u) => u.id !== eq.preset); eq.preset = 'custom'; saveSettings('eq'); return draw(); }
    case 'resetLook': resetLook(); return draw();
    case 'addFont': {
      const f = await window.api.pickFont(); if (!f) return;
      th.userFonts = (th.userFonts || []).filter((x) => x.id !== f.id); th.userFonts.push(f); th.font = f.id;
      saveSettings('theme'); hooks.toast(`Шрифт «${f.name}» подключён`); return draw();
    }
    case 'delFont': {
      const f = (th.userFonts || []).find((x) => x.id === th.font); if (!f) return;
      th.userFonts = th.userFonts.filter((x) => x !== f); th.font = null; window.api.removeFont(f.file);
      saveSettings('theme'); return draw();
    }
    case 'radiusReset': th.radius = null; saveSettings('theme'); return draw();
    case 'exportLook': {
      const txt = JSON.stringify({ variable: 1, theme: { ...th, bgPath: '' }, layout: S.settings.layout }, null, 1);
      try { await navigator.clipboard.writeText(txt); hooks.toast('Вид скопирован. Вставь его на другом компьютере кнопкой «Вставить вид»'); } catch { hooks.toast('Не получилось скопировать'); }
      return;
    }
    case 'importLook': {
      let txt = ''; try { txt = await navigator.clipboard.readText(); } catch {}
      const got = importLook(txt);
      hooks.toast(got ? 'Вид применён' : 'В буфере нет вида Variable. Сначала нажми «Скопировать вид»');
      return draw();
    }
    case 'resetViz': S.settings.viz = JSON.parse(JSON.stringify(S.defaults.viz)); saveSettings('viz'); return draw();
    case 'resetSpeed': S.settings.player.speed = 1; saveSettings('speed'); return draw();
    case 'resetKeys': S.settings.hotkeys = { ...S.defaults.hotkeys }; saveSettings(); hooks.toast('Клавиши возвращены к стандартным'); return draw();
    case 'testOverlay': return window.api.overlayTest();
    case 'addFolder': await hooks.addFolder(); return draw();
    case 'clearLib': await hooks.clearLibrary(); return draw();
    case 'quit': return window.api.win('quit');
  }
});
// ручной цвет сохраняем в режиме, в котором он выбран: второй режим выводится из него
function resetLook() {
  const keepBg = S.settings.theme.bgPath;
  S.settings.theme = { ...JSON.parse(JSON.stringify(S.defaults.theme)), bgPath: keepBg, userFonts: S.settings.theme.userFonts || [] };
  S.settings.layout = JSON.parse(JSON.stringify(S.defaults.layout));
  saveSettings('theme'); hooks.toast('Вид сброшен');
}
// импорт: берём только известные поля нужного типа, остальное игнорируем
function importLook(txt) {
  let o; try { o = JSON.parse(txt); } catch { return false; }
  if (!o || o.variable !== 1 || typeof o.theme !== 'object') return false;
  const take = (dst, def, src) => { for (const k of Object.keys(def)) { const v = src?.[k]; if (v === undefined) continue; const d = def[k];
    if (d === null ? (v === null || typeof v === 'number' || typeof v === 'string') : Array.isArray(d) ? Array.isArray(v) && v.every((x) => typeof x === 'string') : typeof v === typeof d) dst[k] = v; } };
  const th0 = S.settings.theme, keepBg = th0.bgPath, keepFonts = th0.userFonts;
  take(S.settings.theme, S.defaults.theme, o.theme);
  const th = S.settings.theme, num = (k, lo, hi, def) => { if (typeof th[k] !== 'number' || !isFinite(th[k])) th[k] = def; th[k] = clamp(th[k], lo, hi); };
  if (!SKINS[th.skin]) th.skin = 'liquid';
  if (!['dark', 'light', 'system'].includes(th.mode)) th.mode = 'dark';
  num('scale', 0.85, 1.3, 1); num('glassBlur', 0, 30, 4); num('glassOpacity', 0.02, 0.4, 0.05); num('saturation', 100, 220, 170); num('lens', 0, 1, 0.7); num('bgDim', 0, 1, 0.3); num('bgBlur', 0, 40, 0);
  if (th.radius !== null && (typeof th.radius !== 'number' || !isFinite(th.radius))) th.radius = null; else if (th.radius !== null) th.radius = clamp(th.radius, 0, 34);
  if (th.font !== null && !FONTS[th.font] && !(keepFonts || []).some((f) => f.id === th.font)) th.font = null;
  if (!th.skinColors || typeof th.skinColors !== 'object' || Array.isArray(th.skinColors)) th.skinColors = {};
  th.bgPath = keepBg; th.userFonts = keepFonts || []; // путь к фону и шрифты — свои у каждого компьютера
  take(S.settings.layout, S.defaults.layout, o.layout);
  const L = S.settings.layout, sides = ['left', 'right', 'top', 'bottom'];
  if (!sides.includes(L.nav)) L.nav = 'left'; if (!sides.includes(L.dock)) L.dock = 'bottom'; if (!['compact', 'regular', 'comfortable'].includes(L.density)) L.density = 'regular';
  saveSettings('theme'); return true;
}
// аварийный сброс вида: свой CSS мог сделать интерфейс невидимым
addEventListener('keydown', (e) => { if ((IS_MAC ? e.metaKey : e.ctrlKey) && e.shiftKey && e.code === 'Digit0') { e.preventDefault(); resetLook(); if (settingsOpen()) draw(); } });
const saveCss = debounce(() => saveSettings('theme'), 300);
body.addEventListener('input', (e) => { if (e.target.id === 'cssBox') { S.settings.theme.customCss = e.target.value.slice(0, 20000); saveCss(); } });
on('hotkeys-failed', () => { if (tab === 'keys' && settingsOpen()) draw(); });
on('settings', (what) => { if (what === 'viz' && tab === 'viz' && settingsOpen()) { const s = $('[data-sw="viz.enabled"]', body); if (s) s.setAttribute('aria-checked', S.settings.viz.enabled); } });

export function initSettings(h) { hooks = h; $('#drClose').onclick = closeSettings; }
export const settingsOpen = () => drawer.classList.contains('open');
export function openSettings(which) {
  if (which) tab = which;
  drawer.hidden = false; draw(!which); document.body.classList.add('set-open');
  requestAnimationFrame(() => drawer.classList.add('open'));
}
export function closeSettings() {
  stopRecording(); drawer.classList.remove('open'); document.body.classList.remove('set-open');
  setTimeout(() => { if (!settingsOpen()) drawer.hidden = true; }, 500);
}
export { clamp };
