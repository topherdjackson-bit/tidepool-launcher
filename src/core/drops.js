'use strict';
// Files dropped onto an instance, and things dragged from one instance to another.
// If Modrinth knows the file but it's for a different Minecraft or loader, the matching version is fetched instead.
const fsp = require('node:fs/promises'), path = require('node:path');
const http = require('./http'), modrinth = require('./modrinth'), { readFromZip, eachEntry, inside } = require('./files');
const NAMES = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

// Works out what a file is by looking inside it, not by trusting its name.
async function kind(file) {
  const names = new Set(); await eachEntry(file, (n) => { names.add(n); });
  if (/\.jar$/i.test(file)) {
    const loaders = []; if (names.has('fabric.mod.json')) loaders.push('fabric'); if (names.has('quilt.mod.json')) loaders.push('quilt'); if (names.has('META-INF/neoforge.mods.toml')) loaders.push('neoforge'); if (names.has('META-INF/mods.toml') || names.has('mcmod.info')) loaders.push('forge');
    return { type: 'mod', loaders };
  }
  if ([...names].some((n) => n.startsWith('shaders/'))) return { type: 'shader' };
  if (names.has('pack.mcmeta')) return { type: 'resourcepack' };
  return null;
}
const runs = (install, loaders) => loaders.some((l) => modrinth.loadersFor(install.loader).includes(l)) || (install.loader === 'neoforge' && install.mc === '1.20.1' && loaders.includes('forge'));

async function one(installs, id, file, name) {
  const m = await installs.get(id), base = modrinth.safeName(name || path.basename(file));
  const k = await kind(file); if (!k) throw new Error(`${base} isn't a mod, resource pack or shader`);
  if (k.type === 'mod' && m.loader === 'vanilla') throw new Error(`${m.name} has no mod loader, so it can't use mods`);
  const sha512 = await http.hashFile(file, 'sha512'), known = (await modrinth.byHash([sha512]).catch(() => ({})))[sha512];
  if (known) {
    const right = known.game_versions.includes(m.mc) && (k.type !== 'mod' || runs(m, known.loaders));
    const r = await installs.add(id, known.project_id, right ? known.id : null);
    return { title: r.title, swapped: !right, notes: r.notes };
  }
  if (k.type === 'mod' && k.loaders.length && !runs(m, k.loaders)) throw new Error(`${base} is made for ${k.loaders.map((l) => NAMES[l]).join(' and ')}, but ${m.name} uses ${NAMES[m.loader]}`);
  const rel = `${modrinth.FOLDER[k.type]}/${base}`, to = inside(installs.path(id), rel);
  if (path.resolve(file) !== to) { await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.copyFile(file, to); await fsp.rm(`${to}.disabled`, { force: true }); await installs.edit(id, (x) => { delete x.content[rel]; }); }
  return { title: base, unknown: true, notes: [] };
}

async function add(installs, id, files, report) {
  const added = [], problems = []; let n = 0; report('Adding files', 0, files.length);
  for (const f of files) {
    try {
      if (!path.isAbsolute(f) || !/\.(jar|zip)$/i.test(f) || !(await fsp.stat(f)).isFile()) throw new Error(`${path.basename(f)} isn't a mod, resource pack or shader file`);
      added.push(await one(installs, id, f));
    } catch (e) { problems.push(e.message); }
    report('Adding files', ++n, files.length);
  }
  return { added, problems };
}
async function copy(installs, from, file, to) {
  const f = (await installs.files(from)).find((x) => x.file === file); if (!f) throw new Error("That file isn't there any more");
  if (from === to) return { added: [], problems: [] };
  if (f.project) { const r = await installs.add(to, f.project); return { added: [{ title: f.title, notes: r.notes }], problems: [] }; }
  return { added: [await one(installs, to, inside(installs.path(from), f.on ? file : `${file}.disabled`), path.basename(file))], problems: [] };
}
module.exports = { add, copy, kind };
