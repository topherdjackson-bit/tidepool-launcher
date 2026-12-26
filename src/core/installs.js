'use strict';
// An instance is its own Minecraft: a version, a mod loader, and a folder with its own mods, worlds and settings.
const fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const { readJson, writeJson, inside } = require('./files'), http = require('./http'), modrinth = require('./modrinth');
const FOLDERS = Object.entries(modrinth.FOLDER), META = 'tidepool.json';

class Installs {
  constructor(dir) { this.dir = dir; this.queue = new Map(); }
  path(id) { if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Unknown instance'); return path.join(this.dir, id); }
  async get(id) { const m = await readJson(path.join(this.path(id), META), null); if (!m) throw new Error("That instance isn't there any more"); return m; }
  async list() {
    const out = [];
    for (const e of await fsp.readdir(this.dir, { withFileTypes: true }).catch(() => [])) if (e.isDirectory() && /^[a-z0-9-]+$/.test(e.name)) { const m = await readJson(path.join(this.dir, e.name, META), null); if (m) out.push({ ...m, mods: (await this.files(m.id, 'mod')).filter((f) => f.on).length }); }
    return out.sort((a, b) => (b.played || b.created) - (a.played || a.created));
  }
  // Changes to one instance happen one after another, so two quick clicks never overwrite each other.
  edit(id, change) {
    const next = (this.queue.get(id) || Promise.resolve()).catch(() => {}).then(async () => { const m = await this.get(id); await change(m); await writeJson(path.join(this.path(id), META), m); return m; });
    this.queue.set(id, next); return next;
  }
  async create({ name, mc, loader = 'vanilla', loaderVersion = null, memory = null, pack = null }) {
    name = String(name || '').trim().slice(0, 60) || `Minecraft ${mc}`;
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'install'}-${crypto.randomBytes(3).toString('hex')}`;
    const m = { id, name, mc, loader, loaderVersion, memory, pack, created: Date.now(), played: null, content: {} };
    await fsp.mkdir(this.path(id), { recursive: true }); await writeJson(path.join(this.path(id), META), m);
    return m;
  }
  async duplicate(id) {
    const from = await this.get(id), to = await this.create({ ...from, name: `${from.name} copy` });
    await fsp.cp(this.path(id), this.path(to.id), { recursive: true, filter: (s) => ![META, 'logs', 'crash-reports'].includes(path.relative(this.path(id), s)) });
    return this.edit(to.id, (m) => { m.content = from.content; });
  }
  async files(id, only) {
    const m = await this.get(id), out = [];
    for (const [type, folder] of FOLDERS) {
      if (only && only !== type) continue;
      for (const e of await fsp.readdir(path.join(this.path(id), folder), { withFileTypes: true }).catch(() => [])) {
        const on = !e.name.endsWith('.disabled'), base = on ? e.name : e.name.slice(0, -9);
        if (!e.isFile() || !(type === 'mod' ? /\.jar$/i : /\.zip$/i).test(base)) continue;
        const file = `${folder}/${base}`, c = m.content[file];
        out.push({ file, type, on, title: c?.title || base.replace(/\.(jar|zip)$/i, ''), icon: c?.icon || null, number: c?.number || null, project: c?.project || null });
      }
    }
    return out.sort((a, b) => a.title.localeCompare(b.title));
  }
  async toggle(id, file, on) { const at = inside(this.path(id), file); await fsp.rename(on ? `${at}.disabled` : at, on ? at : `${at}.disabled`); }
  async remove(id, file) { await modrinth.removeFile(this.path(id), file); return this.edit(id, (m) => { delete m.content[file]; }); }

  async add(id, projectId, versionId, report = () => {}) {
    const m = await this.get(id); report('Checking what it needs');
    const { items, notes } = await modrinth.plan(m, projectId, versionId), got = [];
    await http.pool(items, async (it) => { got.push(await modrinth.fetchItem(this.path(id), it)); }, { size: 6, onProgress: (d, t) => report('Downloading', d, t) });
    const stale = [];
    await this.edit(id, (x) => { for (const g of got) { for (const [f, c] of Object.entries(x.content)) if (c.project === g.info.project && f !== g.file) { stale.push(f); delete x.content[f]; } x.content[g.file] = g.info; } });
    for (const f of stale) await modrinth.removeFile(this.path(id), f);
    return { title: items[0].project.title, added: got.map((g) => g.info.title), notes };
  }

  async hashes(id, types = ['mod', 'resourcepack', 'shader']) {
    const out = new Map();
    for (const f of await this.files(id)) if (types.includes(f.type)) out.set(await http.hashFile(inside(this.path(id), f.on ? f.file : `${f.file}.disabled`), 'sha512'), f);
    return out;
  }
  // Looks up files someone dropped into the folder by hand, so they get a name and can be updated.
  async identify(id) {
    const unknown = [...await this.hashes(id)].filter(([, f]) => !f.project); if (!unknown.length) return 0;
    const found = await modrinth.byHash(unknown.map(([h]) => h)), info = new Map((await modrinth.projects([...new Set(Object.values(found).map((v) => v.project_id))])).map((p) => [p.id, p]));
    await this.edit(id, (m) => { for (const [h, f] of unknown) { const v = found[h], p = v && info.get(v.project_id); if (p) m.content[f.file] = { project: p.id, version: v.id, title: p.title, icon: p.icon_url || null, number: v.version_number, type: f.type }; } });
    return Object.keys(found).length;
  }
  async findUpdates(id) {
    const m = await this.get(id), out = [];
    for (const type of m.loader === 'vanilla' ? ['resourcepack'] : ['mod', 'resourcepack']) {
      const mine = await this.hashes(id, [type]), found = await modrinth.updates([...mine.keys()], m, type);
      for (const [h, v] of Object.entries(found)) { const f = mine.get(h); if (f?.on && !v.files.some((x) => x.hashes.sha512 === h)) out.push({ file: f.file, title: f.title, from: f.number, to: v.version_number, project: v.project_id, version: v.id }); }
    }
    return out;
  }
  async update(id, list, report) {
    let n = 0; report('Updating', 0, list.length);
    for (const u of list) { await this.add(id, u.project, u.version); const m = await this.get(id); if (!m.content[u.file]) await modrinth.removeFile(this.path(id), u.file); report('Updating', ++n, list.length); }
  }
}
module.exports = { Installs, META };
