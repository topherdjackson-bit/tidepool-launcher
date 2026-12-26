'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage, net, session } = require('electron'), path = require('node:path');
const http = require('./core/http'), { service } = require('./core/service'), { updates } = require('./updates');

if (process.env.TIDEPOOL_DATA) app.setPath('userData', process.env.TIDEPOOL_DATA);
app.setAppUserModelId('app.tidepool.launcher');
let win = null;
const UI = path.join(__dirname, 'ui/index.html');

function open() {
  win = new BrowserWindow({ width: 1280, height: 860, minWidth: 760, minHeight: 600, show: false, backgroundColor: '#24272E', title: 'Tidepool', icon: path.join(__dirname, 'ui/icon.png'), autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#24272E', symbolColor: '#B4BBC7', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadFile(UI);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(() => {
    http.setFetch((url, o) => net.fetch(url, o)); // uses the computer's own proxy settings
    session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false));
    const filters = [{ name: 'Modpack', extensions: ['mrpack'] }];
    const { api } = service(app.getPath('userData'), {
      send: (name, data) => win?.webContents.send('event', name, data),
      openUrl: (u) => shell.openExternal(u), openPath: (p) => shell.openPath(p), trash: (p) => shell.trashItem(p),
      pickPack: async () => (await dialog.showOpenDialog(win, { properties: ['openFile'], filters })).filePaths[0],
      savePack: async (name) => (await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters })).filePath,
      lock: (s) => { if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't store your sign-in safely right now"); return safeStorage.encryptString(s).toString('base64'); },
      unlock: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')),
      window: (what) => { if (what === 'hide') win?.minimize(); else if (win) { win.restore(); win.show(); } },
    });
    const up = updates((name, data) => win?.webContents.send('event', name, data));
    Object.assign(api, { updateState: async () => up.get(), checkUpdate: () => up.check(), applyUpdate: async () => { if ((await api.state()).jobs.length) throw new Error('Wait until the current download is done'); up.apply(); } });
    ipcMain.handle('call', async (e, name, args) => {
      if (e.senderFrame?.parent || !Object.hasOwn(api, name)) return { error: 'Not allowed' };
      try { return { ok: await api[name](...args) }; }
      catch (err) { console.error(name, err, err.detail || ''); return { error: err.message || 'Something went wrong' }; }
    });
    open();
  });
  app.on('window-all-closed', () => app.quit());
}
