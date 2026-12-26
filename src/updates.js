'use strict';
// Looks for a newer Tidepool, downloads it quietly, and swaps it in when the person says so or closes the app.
const { app } = require('electron');
let state = { status: 'idle', version: null };
function updates(send) {
  const say = (s) => { state = { ...state, ...s }; send('update', state); };
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return { get: () => ({ ...state, status: 'off', now: app.getVersion() }), check: async () => {}, apply: () => {} };
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true; autoUpdater.logger = null;
  autoUpdater.on('update-available', (i) => say({ status: 'getting', version: i.version }));
  autoUpdater.on('update-not-available', () => say({ status: 'none' }));
  autoUpdater.on('update-downloaded', (i) => say({ status: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => { console.error('update', e.message); if (state.status !== 'ready') say({ status: 'failed' }); });
  const check = async () => { if (['checking', 'getting', 'ready'].includes(state.status)) return; say({ status: 'checking' }); await autoUpdater.checkForUpdates().catch(() => {}); };
  setTimeout(check, 4000); setInterval(check, 4 * 3600e3);
  return { get: () => ({ ...state, now: app.getVersion() }), check, apply: () => { if (state.status === 'ready') autoUpdater.quitAndInstall(true, true); } };
}
module.exports = { updates };
