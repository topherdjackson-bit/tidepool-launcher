'use strict';
// Modrinth is where mods, modpacks, resource packs and shaders come from.
const fsp = require('node:fs/promises'), path = require('node:path');
const http = require('./http'), { inside } = require('./files');
const API = 'https://api.modrinth.com/v2';
const FOLDER = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();
// Quilt can run Fabric mods, so both count there.
const loadersFor = (loader) => (loader === 'quilt' ? ['quilt', 'fabric'] : [loader]);

async function search({ query = '', type = 'mod', game, loader, category, sort = 'relevance', offset = 0, limit = 20 }) {
  const facets = [[`project_type:${type}`]];
  if (category) facets.push([`categories:${category}`]);
  if (game) facets.push([`versions:${game}`]);
  if (loader && loader !== 'vanilla' && (type === 'mod' || type === 'modpack')) facets.push(loadersFor(loader).map((l) => `categories:${l}`));
  const r = await http.json(`${API}/search?${q({ query, facets: JSON.stringify(facets), index: sort, offset, limit })}`);
  return { total: r.total_hits, hits: r.hits.map((h) => ({ id: h.project_id, slug: h.slug, type: h.project_type, title: h.title, about: h.description, icon: h.icon_url, author: h.author, downloads: h.downloads, client: h.client_side })) };
}
// The categories Modrinth sorts each kind of thing into, such as Adventure or Storage.
let shelves = null;
async function categories(type) {
  shelves ||= await http.json(`${API}/tag/category`);
  return shelves.filter((c) => c.project_type === type).map((c) => ({ name: c.name, group: c.header }));
}
const versions = (project, { game, loader, type } = {}) => http.json(`${API}/project/${encodeURIComponent(project)}/version?${q({ game_versions: game && JSON.stringify([game]), loaders: loader && loader !== 'vanilla' && type === 'mod' ? JSON.stringify(loadersFor(loader)) : null })}`);
const version = (id) => http.json(`${API}/version/${encodeURIComponent(id)}`);
const projects = async (ids) => (ids.length ? http.json(`${API}/projects?${q({ ids: JSON.stringify(ids) })}`) : []);
const byHash = async (hashes) => (hashes.length ? http.post(`${API}/version_files`, { hashes, algorithm: 'sha512' }) : {});
const updates = async (hashes, { mc, loader }, type = 'mod') => (hashes.length ? http.post(`${API}/version_files/update`, { hashes, algorithm: 'sha512', game_versions: [mc], ...(type === 'mod' ? { loaders: loadersFor(loader) } : {}) }) : {});
const newest = (list) => list.find((v) => v.version_type === 'release') || list[0];
const mainFile = (v) => v.files.find((f) => f.primary) || v.files[0];
const safeName = (n) => { if (!n || /[\\/:*?"<>|\0]/.test(n) || n.startsWith('.')) throw new Error('This download has an unsafe file name'); return n; };

// Works out a project plus everything it needs to run. Things the install already has are left alone.
async function plan(install, projectId, versionId) {
  const have = new Set(Object.values(install.content || {}).map((c) => c.project)), out = [], seen = new Set(), notes = [];
  const visit = async (id, vid, required) => {
    if (id && (seen.has(id) || (required && have.has(id)))) return;
    let v = vid ? await version(vid) : null;
    if (v && (seen.has(v.project_id) || (required && have.has(v.project_id)))) return;
    const [p] = await projects([v?.project_id || id]); if (!p) throw new Error('That project is no longer on Modrinth');
    const mod = p.project_type === 'mod';
    if (v && required && (!v.game_versions.includes(install.mc) || (mod && !v.loaders.some((l) => loadersFor(install.loader).includes(l))))) v = null;
    if (!v) v = newest(await versions(p.id, { game: install.mc, loader: install.loader, type: p.project_type }));
    if (!v) { if (!required) throw new Error(`${p.title} has no version for Minecraft ${install.mc}${mod ? ' with this mod loader' : ''}`); notes.push(`${p.title} is needed but has no version for Minecraft ${install.mc}`); return; }
    seen.add(p.id); if (id) seen.add(id);
    const clash = v.dependencies.find((d) => d.dependency_type === 'incompatible' && d.project_id && have.has(d.project_id));
    if (clash) notes.push(`${p.title} says it doesn't work with ${Object.values(install.content).find((c) => c.project === clash.project_id).title}`);
    out.push({ project: p, version: v });
    if (mod) for (const d of v.dependencies) if (d.dependency_type === 'required' && (d.project_id || d.version_id)) await visit(d.project_id, d.version_id, true);
  };
  await visit(projectId, versionId, false);
  return { items: out, notes };
}

// For each install: can this go in, and which version would it get? Installs that match share one lookup.
async function fits(installs, project) {
  const [p] = await projects([project]); if (!p) throw new Error('That project is no longer on Modrinth');
  const mod = p.project_type === 'mod', asked = new Map();
  return Promise.all(installs.map(async (m) => {
    const have = Object.values(m.content || {}).find((c) => c.project === p.id);
    if (have) return { id: m.id, state: 'have', number: have.number };
    if (mod && m.loader === 'vanilla') return { id: m.id, state: 'loader' };
    const key = mod ? `${m.mc}|${m.loader}` : m.mc;
    if (!asked.has(key)) asked.set(key, versions(p.id, { game: m.mc, loader: m.loader, type: p.project_type }));
    const v = newest(await asked.get(key));
    return v ? { id: m.id, state: 'ok', number: v.version_number } : { id: m.id, state: 'none' };
  }));
}

async function fetchItem(gameDir, { project: p, version: v }) {
  const f = mainFile(v), folder = FOLDER[p.project_type]; if (!f || !folder) throw new Error(`${p.title} can't be added to an instance`);
  const file = `${folder}/${safeName(f.filename)}`;
  await http.download({ url: f.url, dest: inside(gameDir, file), sha512: f.hashes.sha512, size: f.size });
  return { file, info: { project: p.id, version: v.id, title: p.title, icon: p.icon_url || null, number: v.version_number, type: p.project_type } };
}
async function removeFile(gameDir, file) { for (const f of [file, `${file}.disabled`]) await fsp.rm(inside(gameDir, f), { force: true }); }

module.exports = { categories, fits, search, versions, version, projects, byHash, updates, newest, mainFile, plan, fetchItem, removeFile, FOLDER, loadersFor, safeName };
