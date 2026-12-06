// Рисует иконки приложения из SVG: npm run icons → assets/icon.png, icon.ico, tray.png, tb-*.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'assets');

const appIcon = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 256 256">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12313c"/><stop offset="1" stop-color="#06141a"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffb36b"/><stop offset="1" stop-color="#5ee0d0"/></linearGradient>
<radialGradient id="h" cx=".25" cy=".1" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect x="12" y="12" width="232" height="232" rx="58" fill="url(#g)"/><rect x="12" y="12" width="232" height="232" rx="58" fill="url(#h)"/>
<rect x="13.5" y="13.5" width="229" height="229" rx="56.5" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="3"/>
<text x="128" y="182" text-anchor="middle" font-family="-apple-system, 'SF Pro Display', 'Segoe UI', sans-serif" font-weight="700" font-size="160" fill="url(#b)">V</text></svg>`;
const glyph = (d, s = 32) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 24 24" fill="#fff">${d}</svg>`;
const G = {
  play: '<path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12.1-7.4a1 1 0 0 0 0-1.7L8.52 3.75A1 1 0 0 0 7 4.6z"/>',
  pause: '<rect x="5.5" y="4" width="4.6" height="16" rx="1.4"/><rect x="13.9" y="4" width="4.6" height="16" rx="1.4"/>',
  next: '<path d="M4.5 5.6v12.8a1 1 0 0 0 1.56.83L15.5 13v5.3a1.3 1.3 0 0 0 2.6 0V5.7a1.3 1.3 0 0 0-2.6 0V11L6.06 4.77A1 1 0 0 0 4.5 5.6z"/>',
  prev: '<path d="M19.5 5.6v12.8a1 1 0 0 1-1.56.83L8.5 13v5.3a1.3 1.3 0 0 1-2.6 0V5.7a1.3 1.3 0 0 1 2.6 0V11l9.44-6.23a1 1 0 0 1 1.56.83z"/>',
};

async function render(win, svg, size) {
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="margin:0;background:transparent">${svg}</body>`));
  win.setContentSize(size, size);
  await new Promise((r) => setTimeout(r, 150));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  return img.resize({ width: size, height: size }).toPNG();
}
function ico(pngs) { // ICO-контейнер с PNG внутри
  const head = Buffer.alloc(6 + 16 * pngs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => {
    const p = 6 + i * 16; head[p] = size >= 256 ? 0 : size; head[p + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(data.length, p + 8); head.writeUInt32LE(off, p + 12); off += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 300, height: 300, show: false, frame: false, transparent: true, webPreferences: { offscreen: true, zoomFactor: 1 } });
  const sizes = [256, 64, 48, 32, 16], pngs = [];
  for (const s of sizes) pngs.push({ size: s, data: await render(win, appIcon(s), s) });
  fs.writeFileSync(path.join(out, 'icon.png'), pngs[0].data);
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(pngs));
  fs.writeFileSync(path.join(out, 'tray.png'), pngs[3].data);
  for (const [n, d] of Object.entries(G)) fs.writeFileSync(path.join(out, `tb-${n}.png`), await render(win, glyph(d), 32));

  // macOS: иконка по сетке Apple (рисунок 824 из 1024, вокруг поле) и шаблонный значок строки меню
  const macIcon = (s) => appIcon(s).replace('viewBox="0 0 256 256"', 'viewBox="-16 -16 288 288"');
  fs.writeFileSync(path.join(out, 'icon-mac-1024.png'), await render(win, macIcon(1024), 1024));
  const trayGlyph = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 18 18" fill="#000">
<text x="9" y="14.6" text-anchor="middle" font-family="-apple-system, 'Segoe UI', sans-serif" font-weight="700" font-size="15">V</text></svg>`;
  fs.writeFileSync(path.join(out, 'trayTemplate.png'), await render(win, trayGlyph(18), 18));
  fs.writeFileSync(path.join(out, 'trayTemplate@2x.png'), await render(win, trayGlyph(36), 36));
  console.log('icons ok');
  app.quit();
});
