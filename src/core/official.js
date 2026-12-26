'use strict';
// Plays through the official Minecraft Launcher, which is already signed in: adds the install there as a profile and opens it.
const fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), { execFile, spawn } = require('node:child_process');
const { readJson, writeJson } = require('./files'), http = require('./http');
const FILES = ['launcher_profiles.json', 'launcher_profiles_microsoft_store.json'];
const home = () => process.env.TIDEPOOL_DOTMC || (process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData/Roaming'), '.minecraft') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Application Support/minecraft') : path.join(os.homedir(), '.minecraft'));

async function ready() { for (const f of FILES) if (await http.exists(path.join(home(), f))) return true; return false; }
const isOpen = () => new Promise((ok) => { if (process.platform !== 'win32') return ok(false); execFile('tasklist', ['/FI', 'IMAGENAME eq MinecraftLauncher.exe', '/NH'], { windowsHide: true }, (e, out) => ok(!e && /MinecraftLauncher\.exe/i.test(out))); });

async function writeProfile(install, gameDir, versionId, memory) {
  let wrote = 0;
  for (const f of FILES) {
    const file = path.join(home(), f); if (!(await http.exists(file))) continue;
    const data = await readJson(file), key = `tidepool-${install.id}`, now = new Date().toISOString();
    if (!(await http.exists(`${file}.before-tidepool`))) await fsp.copyFile(file, `${file}.before-tidepool`);
    data.profiles ||= {};
    data.profiles[key] = { ...data.profiles[key], created: data.profiles[key]?.created || now, lastUsed: now, name: install.name, type: 'custom', icon: 'Water', gameDir, lastVersionId: versionId, javaArgs: `-Xmx${memory}M` };
    await writeJson(file, data); wrote++;
  }
  if (!wrote) throw new Error('Open the official Minecraft Launcher once and sign in, then try again');
}
async function removeProfile(id) { for (const f of FILES) { const file = path.join(home(), f), d = await readJson(file, null); if (d?.profiles?.[`tidepool-${id}`]) { delete d.profiles[`tidepool-${id}`]; await writeJson(file, d); } } }

async function open() {
  if (process.platform !== 'win32') return;
  const classic = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Minecraft Launcher', 'MinecraftLauncher.exe');
  const [cmd, args] = await http.exists(classic) ? [classic, []] : ['explorer.exe', ['shell:AppsFolder\\Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft']];
  await new Promise((ok, no) => { const p = spawn(cmd, args, { detached: true, stdio: 'ignore' }); p.on('error', () => no(new Error("Couldn't open the Minecraft Launcher. Open it yourself and press Play there"))); p.on('spawn', () => { p.unref(); ok(); }); });
}
module.exports = { home, ready, isOpen, writeProfile, removeProfile, open };
