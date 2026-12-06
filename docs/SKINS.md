# Скины Variable

Три слоя: **токены** (CSS-переменные на `<html>`, пишет `applyTheme()` в `src/js/core.js`) < **скин** (`src/skins/<id>.json` + `src/skins/<id>.css`) < **выбор пользователя** (настройки) < свой CSS.

Скин меняет форму интерфейса, а не только цвета: рамки, фаски, тени, прозрачность, форму кнопок и ползунков, типографику, один фирменный приём. У каждого скина светлая и тёмная версии.

## Файлы скина

### `<id>.json`
```json
{
  "id": "deck", "name": "Hi-Fi дека", "hint": "строка-подсказка под карточкой",
  "glass": false,          // true — панели получают SVG-преломление (только liquid)
  "ownColors": true,       // true — свои цвета; выбор палитры в настройках скрыт
  "coverAccent": true,     // false — акцент не берётся из обложки (скину важен свой цвет)
  "radius": 6,             // скругление «как в стиле», px
  "fonts": { "ui": "Manrope" | "Segoe" | "Mono" | "Serif" | "Unbounded" | "<css font stack>", "display": "<css font stack>" },
  "preview": { "borderRadius": "4px", "boxShadow": "..." },   // мини-окно на карточке выбора
  "palette": { "dark": { ... }, "light": { ... } }
}
```

Ключи палитры (все необязательные, пропущенные берутся из classic):

| ключ | CSS-переменная | что это |
|---|---|---|
| `bg` | `--base` | основа окна (только при `ownColors: true`; иначе из пресета палитры) |
| `blobs` | `--b1..--b3` | три цвета фоновых пятен (фон «Градиент»/«Обложка») |
| `accent`, `accent2` | `--accent`, `--accent2` | акценты (hex!) — при `ownColors: true` |
| `onAccent` | `--on-accent` | текст на акценте (иначе считается сам) |
| `fg` | `--fg` | цвет текста **тройкой** `"r,g,b"`; от него `--t1/--t2/--t3`, `--hover`, `--press`, `--sel`, `--line` |
| `surface` | `--surface` | панели: навигация, плеер-бар |
| `surface2` | `--surface-2` | всплывающие: настройки, меню, диалог |
| `field` | `--field` | поля ввода, подложки сегментов |
| `line` | `--line` | разделители |
| `knob` | `--knob` | ручки ползунков и переключателей |
| `tipBg`, `tipFg` | `--tip-bg`, `--tip-fg` | подсказки ползунка, тосты |
| `danger` | `--danger` | красные действия |
| `shadow` | `--shadow` | тень панелей |

Прочие переменные базы: `--r` (радиус), `--r-sm`, `--r-xs`, `--gap`, `--dock-h`, `--row-h`, `--cv` (обложка в строке), `--font`, `--display`, `--hi` (верхний блик кнопок), `--ease`, `--spring`, `--accent-rgb`.

### `<id>.css`
- **Каждый селектор начинается с `html[data-skin='<id>']`**. Общие файлы (`styles.css`, `index.html`, js) скин не трогает.
- Цвета — через токены (`var(--accent)`, `rgba(var(--fg), .5)`), литералы только для собственной фурнитуры (фаски, глянец), объявленные переменными в начале файла с тёмным вариантом под `html[data-skin='<id>'][data-theme='dark']`.
- Переопределил обычное состояние — переопредели и `:hover`, `:active`, `.on`, `[aria-checked=true]`, `.active`, `:disabled`.
- **Скругления только через `--r`**: `var(--r)`, `var(--r-sm)`, `var(--r-xs)`, `calc(var(--r) * k)`, пилюли `var(--r-pill)`, круглые кнопки `var(--r-round)`. Литералы в px запрещены (кроме 0 и намеренных кругов вроде пластинки): ползунок «Скругление» в настройках должен менять весь интерфейс. «Радиус как в стиле» — поле `radius` в json.
- Горизонтальную навигацию стилизуй через `[data-nav-axis='h']`, боковой плеер через `[data-dock-axis='v']`, а не через конкретную сторону.
- Цвета пользователя: у стилей с `ownColors` можно заменить акценты (`theme.skinColors[id]`), поэтому кнопки/выделение/прогресс — только через `var(--accent)`/`var(--accent2)`.
- Движение: уважай `html[data-motion='reduce']` (база уже глушит transition/animation).

## Атрибуты на `<html>`
`data-skin`, `data-theme` (light|dark), `data-nav` (left|right|top|bottom), `data-rail` / `data-narrow` (true — навигация иконками), `data-dock` (bottom|top|left|right — сбоку плеер вертикальной колонкой), `data-float` (true — парящие панели с зазором, false — прижатые к краям), `data-density` (compact|regular|comfortable), `data-motion`, `data-translucent`, `data-glass`, `data-lens`.
Скин обязан выглядеть цельно **во всех раскладках**: проверяй хотя бы left, top, bottom+dock top, right+rail+dock right, rail+float=false. Переменные геометрии: `--main-l/--main-r/--main-top/--main-b`, `--col-l/--col-r`, `--dock-t/--dock-b`.

## Крючки (классы продукта)
| класс | что |
|---|---|
| `#bg`, `.lay-mesh`, `.lay-cover`, `.bg-dim`, `.bg-grain` | фон окна (под всем) |
| `.titlebar`, `.brand`, `.brand-name`, `.wb` | заголовок окна поверх, бренд, кнопки окна |
| `.sidebar.glass` → `.nav`, `.nav-item` (`.active`), `.side-head`, `.pl-list`, `.side-settings`, `.nav-blob` | навигация |
| `.content` → `.view-head` (`h1#viewTitle`, `#viewSub`, `.vh-actions`), `.search.glass-soft`, `.btn`, `.ib` | шапка раздела |
| `.list-head`, `.row` (`.cur`, `.sel`, `:hover`), `.c-num`, `.cv`, `.t`, `.a`, `.c-album`, `.c-dur`, `.eqi` | список треков |
| `.grid`, `.card`, `.card-art`, `.card.round` | альбомы, исполнители |
| `.empty`, `.empty-art`, `.empty-btns` | пустой экран |
| `.viz-main` (canvas) | визуализатор под списком |
| `.dock.glass` → `.d-left`, `.d-cover`, `.d-title`, `.d-artist`, `.d-center`, `.d-ctl`, `.play`, `.ib.tgl.on`, `.d-seek`, `.time`, `.slider` (`.sl-track`, `.sl-fill`, `.sl-thumb`, `.sl-tip`, `.drag`), `.slider.vol`, `.d-right` | плеер-бар |
| `.np` → `.np-stage`, `.np-cover`, `.np-art`, `.np-title`, `.np-artist`, `.np-queue`, `.q-item` | экран «Сейчас играет» |
| `.drawer.glass` → `.dr-head`, `.tabs`, `.tab.on`, `.dr-body`, `.sec`, `.fld`, `.sw[aria-checked]`, `.seg button.on`, `input[type=range]`, `.chip.on`, `.keycap`, `.preset`, `.skin-card` | настройки |
| `.menu.glass` → `.mi`, `.mi-sep`, `.mi-label`; `.modal-wrap` → `.modal`; `.toast`; `.drop` | всплывающие |
| `#mini` → `.m-cover`, `.m-title`, `.m-ctl`, `.m-prog` | мини-режим |

## Проверка
```
cd <проект>
env -u ELECTRON_RUN_AS_NODE npx electron . --devscript="$PWD/test/<dir>/steps.json" --userdata="$PWD/test/ud-<dir>"
```
`steps.json` — массив шагов `{ size:[w,h], js:"...", wait:ms, shot:"file.png" }`, снимки и `log.txt` появятся рядом. Отладочные ручки: `__aura.addPaths([...])`, `__aura.playList(__aura.V.list, 0)`, `__aura.setView('albums')`, `__aura.toggleNP(true)`, `__aura.openSettings()`, `__aura.closeSettings()`, `__aura.toast('текст')`; переключение вида: `__aura.S.settings.theme.skin='deck'; __aura.S.settings.theme.mode='light'; __aura.S.settings.layout.nav='top'; __set()`.
Тестовая музыка: `test/music`.
