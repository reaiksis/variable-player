const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

const listen = (channel) => (fn) => {
  const h = (_e, data) => fn(data);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  saveLibrary: (l) => ipcRenderer.invoke('library:save', l),
  pickFiles: () => ipcRenderer.invoke('pick:files'),
  pickFolder: () => ipcRenderer.invoke('pick:folder'),
  pickFont: () => ipcRenderer.invoke('pick:font'),
  removeFont: (file) => ipcRenderer.invoke('font:remove', file),
  pickBackground: (kind) => ipcRenderer.invoke('pick:background', kind),
  scan: (paths) => ipcRenderer.invoke('scan', paths),
  exists: (p) => ipcRenderer.invoke('exists', p),
  reveal: (p) => ipcRenderer.send('reveal', p),
  win: (action) => ipcRenderer.send('win', action),
  nowPlaying: (np) => ipcRenderer.send('np', np),
  overlayTest: () => ipcRenderer.send('overlay:test'),
  overlayHover: (h) => ipcRenderer.send('overlay:hover', h),
  overlayCmd: (cmd) => ipcRenderer.send('overlay:cmd', cmd),
  traffic: (x, y) => ipcRenderer.send('traffic', { x: Math.round(x), y: Math.round(y) }),
  pauseHotkeys: (p) => ipcRenderer.send('hotkeys:pause', p),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  setZoom: (f) => { if (Math.abs(webFrame.getZoomFactor() - f) > 0.001) webFrame.setZoomFactor(f); },
  onCmd: listen('cmd'),
  onScanProgress: listen('scan:progress'),
  onWinState: listen('win:state'),
  onOpenFiles: listen('open-files'),
  onOverlayData: listen('overlay:data'),
  onOverlayShow: listen('overlay:show'),
  onOverlayHide: listen('overlay:hide'),
  onNotchHover: listen('overlay:notch'),
});
