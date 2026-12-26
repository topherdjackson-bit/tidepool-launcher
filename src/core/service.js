'use strict';
// Everything the window can ask for. The window has no other way to touch files or the network.
const fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), fs = require('node:fs'), { spawn } = require('node:child_process');
const { readJson, writeJson } = require('./files'), { Installs } = require('./installs');
const http = require('./http'), mc = require('./minecraft'), loaders = require('./loaders'), modrinth = require('./modrinth'), packs = require('./packs'), drops = require('./drops'), account = require('./account'), official = require('./official');

const DEFAULTS = { accent: '#4fd1d9', motion: true, playWith: 'official', clientId: '', memory: null, selected: null, hideOnPlay: true };
const TYPES = { accent: (v) => /^#[0-9a-f]{6}$/i.test(v), motion: (v) => typeof v === 'boolean', playWith: (v) => ['official', 'direct'].includes(v), clientId: (v) => v === '' || /^[0-9a-f-]{36}$/i.test(v), selected: (v) => typeof v === 'string', hideOnPlay: (v) => typeof v === 'boolean' };

// `ui` supplies what only the desktop shell can do: send, openUrl, openPath, pickPack, savePack, lock, unlock, window.
function service(dir, ui) {
  const root = path.join(dir, 'game'), installs = new Installs(path.join(dir, 'installs')), settingsFile = path.join(dir, 'settings.json'), accountFile = path.join(dir, 'account.json');
  const jobs = new Map(), playing = new Map(); let serial = 0, who = null;
  const total = Math.floor(os.totalmem() / 1048576), standard = Math.max(2048, Math.min(6144, Math.round(total / 4 / 512) * 512));
  const settings = async () => ({ ...DEFAULTS, ...await readJson(settingsFile, {}) });
  const memoryOf = (m) => Math.min(m.memory || standard, total);
  const me = async () => { if (who) return who; const s = (await readJson(accountFile, null))?.sealed; try { who = s ? JSON.parse(ui.unlock(s)) : null; } catch { who = null; } return who; };
  const keep = async (a) => { who = a; await writeJson(accountFile, { sealed: ui.lock(JSON.stringify(a)) }); };
  const changed = () => ui.send('changed');

  // Long work shows up in the window as a job with a stage and, where it can be counted, progress.
  async function job(key, title, work) {
    if ([...jobs.values()].some((j) => j.key === key)) throw new Error('That is already being worked on');
    const j = { id: ++serial, key, title, stage: 'Starting', done: 0, total: 0 }; jobs.set(j.id, j); ui.send('job', j); let last = 0;
    const report = (stage, done = 0, all = 0) => { const now = Date.now(); if (stage === j.stage && done !== all && now - last < 90) return; last = now; Object.assign(j, { stage, done, total: all }); ui.send('job', { ...j }); };
    try { return await work(report); } finally { jobs.delete(j.id); ui.send('job', { ...j, over: true }); changed(); }
  }

  const api = {
    async state() {
      const s = await settings(), list = (await installs.list()).map((m) => ({ ...m, content: undefined, memory: memoryOf(m), projects: Object.values(m.content).map((c) => c.project) })), a = await me();
      return { settings: { ...s, selected: list.some((m) => m.id === s.selected) ? s.selected : list[0]?.id || null }, installs: list, memory: { total, standard }, account: a && { name: a.name, uuid: a.uuid }, jobs: [...jobs.values()], playing: [...playing.keys()], official: await official.ready() };
    },
    async set(key, value) { if (!TYPES[key]?.(value)) throw new Error('That setting is not valid'); await writeJson(settingsFile, { ...await settings(), [key]: value }); changed(); },

    async versions() { const m = await mc.manifest(root); return { latest: m.latest, list: m.versions.map((v) => ({ id: v.id, type: v.type, date: v.releaseTime })) }; },
    loaderVersions: (loader, game) => loaders.list(loader, game),
    async create({ name, mc: game, loader, loaderVersion }) {
      if (loader !== 'vanilla' && !loaderVersion) loaderVersion = await loaders.pick(loader, game);
      if (loader !== 'vanilla' && !loaderVersion) throw new Error(`${loaders.NAMES[loader]} isn't out for Minecraft ${game} yet`);
      const m = await installs.create({ name, mc: game, loader, loaderVersion: loader === 'vanilla' ? null : loaderVersion }); await api.set('selected', m.id); return m;
    },
    async rename(id, name) { name = String(name).trim().slice(0, 60); if (!name) throw new Error('Give it a name'); await installs.edit(id, (m) => { m.name = name; }); changed(); },
    async setMemory(id, mb) { mb = Math.round(mb / 512) * 512; if (!(mb >= 1024 && mb <= total)) throw new Error("This computer doesn't have that much memory"); await installs.edit(id, (m) => { m.memory = mb; }); changed(); },
    async duplicate(id) { return job(`copy:${id}`, 'Copying', () => installs.duplicate(id)); },
    async deleteInstall(id) { if (playing.has(id)) throw new Error('Close the game first'); if ([...jobs.values()].some((j) => j.key.endsWith(`:${id}`))) throw new Error('Wait until the current work on it is done'); await installs.get(id); await ui.trash(installs.path(id)); await official.removeProfile(id).catch(() => {}); changed(); },
    async openFolder(id) { await installs.get(id); await ui.openPath(installs.path(id)); },

    files: (id) => installs.files(id),
    async toggle(id, file, on) { await installs.toggle(id, file, on); changed(); },
    async remove(id, file) { await installs.remove(id, file); changed(); },
    identify: (id) => installs.identify(id),
    findUpdates: (id) => installs.findUpdates(id),
    update: (id, list) => job(`content:${id}`, 'Updating mods', (r) => installs.update(id, list, r)),

    search: (o) => modrinth.search(o),
    categories: (type) => modrinth.categories(type),
    fits: async (project) => modrinth.fits(await installs.list(), project),
    drop: (id, paths) => job(`content:${id}`, 'Adding files', (r) => drops.add(installs, id, paths, r)),
    copyTo: (from, file, to) => job(`content:${to}`, 'Adding', (r) => drops.copy(installs, from, file, to, r)),
    async add(id, project, title) { return job(`add:${project}:${id}`, `Adding ${title}`, (r) => installs.add(id, project, null, r)); },
    async addPack(project, title, icon) {
      return job(`pack:${project}`, title, async (r) => {
        r('Finding the newest version'); const v = modrinth.newest(await modrinth.versions(project)); if (!v) throw new Error(`${title} has nothing to download yet`);
        const f = modrinth.mainFile(v), tmp = path.join(dir, 'downloads', `${v.id}.mrpack`);
        await http.download({ url: f.url, dest: tmp, sha512: f.hashes.sha512, size: f.size });
        try { const m = await packs.unpack(tmp, installs, { name: title, project, icon }, r); await api.set('selected', m.id); return m; } finally { await fsp.rm(tmp, { force: true }); }
      });
    },
    async openPack() { const file = await ui.pickPack(); return file ? api.importPack(file) : null; },
    importPack: (file) => job(`file:${file}`, path.basename(file), async (r) => { const m = await packs.unpack(file, installs, {}, r); await api.set('selected', m.id); return m; }),
    packExtras: (id) => packs.extras(installs, id),
    async savePack(id, options) {
      const name = String(options.name || '').trim(); if (!name) throw new Error('Give your pack a name');
      const dest = await ui.savePack(`${name.replace(/[^\w .-]+/g, '')} ${String(options.number || '1.0.0').replace(/[^\w.-]+/g, '')}.mrpack`); if (!dest) return null;
      await installs.edit(id, (m) => { m.draft = { name, number: options.number, summary: options.summary, skip: options.skip, include: options.include }; });
      return job(`save:${id}`, `Saving ${name}`, (r) => packs.build(installs, id, { ...options, name }, dest, r));
    },

    async signIn() { const { clientId } = await settings(); if (!clientId) throw new Error('Add your Microsoft app ID in Settings first'); const a = await account.signIn(clientId, ui.openUrl); await keep(a); await api.set('playWith', 'direct'); return { name: a.name }; },
    async signOut() { who = null; await fsp.rm(accountFile, { force: true }); await api.set('playWith', 'official'); },

    async play(id) {
      const m = await installs.get(id), s = await settings(), gameDir = installs.path(id), memory = memoryOf(m);
      if (playing.has(id)) throw new Error('It is already running');
      return job(`play:${id}`, m.name, async (r) => {
        if (s.playWith === 'official') {
          if (!(await official.ready())) throw new Error('Open the official Minecraft Launcher once and sign in, then try again');
          if (await official.isOpen()) throw new Error('Close the Minecraft Launcher first, so it can pick up this instance');
          const v = await loaders.add(official.home(), root, m, r);
          r('Opening the Minecraft Launcher'); await official.writeProfile(m, gameDir, v, memory); await official.open();
          await installs.edit(id, (x) => { x.played = Date.now(); }); return { via: 'official' };
        }
        let a = await me(); if (!a) throw new Error('Sign in first');
        r('Signing in'); const fresh = await account.refresh(a); if (fresh !== a) await keep(fresh); a = fresh;
        const v = await loaders.add(root, root, m, r), ready = await mc.install(root, v, r), java = await mc.java(root, ready.version.javaVersion?.component, r);
        r('Starting Minecraft'); await fsp.mkdir(path.join(gameDir, 'logs'), { recursive: true });
        const log = fs.openSync(path.join(gameDir, 'logs', 'launcher.log'), 'w');
        const p = spawn(java, mc.command(root, ready, { gameDir, memory, account: a }), { cwd: gameDir, detached: true, stdio: ['ignore', log, log] });
        await new Promise((ok, no) => { p.once('spawn', ok); p.once('error', no); }); fs.closeSync(log);
        playing.set(id, p); p.unref(); await installs.edit(id, (x) => { x.played = Date.now(); }); if (s.hideOnPlay) ui.window('hide');
        p.on('exit', (code) => { playing.delete(id); ui.window('show'); if (code) ui.send('crashed', { id, name: m.name }); changed(); });
        return { via: 'direct' };
      });
    },
    openLink: (kind, value) => ui.openUrl(kind === 'project' ? `https://modrinth.com/project/${encodeURIComponent(value)}` : { register: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade', approve: 'https://aka.ms/mce-reviewappid', official: 'https://www.minecraft.net/download' }[kind] || (() => { throw new Error('Unknown link'); })()),
  };
  return { api, installs, root };
}
module.exports = { service };
