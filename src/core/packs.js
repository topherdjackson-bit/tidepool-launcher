'use strict';
// Reads and writes .mrpack files, the open modpack format that Modrinth, Prism and others also use.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), yazl = require('yazl');
const { pipeline } = require('node:stream/promises');
const http = require('./http'), modrinth = require('./modrinth'), { eachEntry, readFromZip, inside, walk } = require('./files');

const DEP = { 'fabric-loader': 'fabric', 'quilt-loader': 'quilt', neoforge: 'neoforge', forge: 'forge' };
const HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com'];
// Never packed: worlds, logs, and anything tied to one person or one computer.
const PRIVATE = /^(saves|logs|crash-reports|screenshots|backups|downloads|\.|servers\.dat|usercache\.json|usernamecache\.json|realms_persistence\.json|command_history\.txt|launcher_|tidepool\.json|natives|debug)/i;

async function inspect(file) {
  const raw = await readFromZip(file, 'modrinth.index.json');
  if (!raw) throw new Error("This isn't a modpack file. Pick one that ends in .mrpack");
  const x = JSON.parse(raw);
  if (x.formatVersion !== 1 || x.game !== 'minecraft' || !x.dependencies?.minecraft) throw new Error('This modpack uses a format the launcher does not know');
  const dep = Object.keys(DEP).find((d) => x.dependencies[d]), loader = dep ? DEP[dep] : 'vanilla';
  let loaderVersion = dep ? x.dependencies[dep] : null;
  if (loader === 'forge' && !loaderVersion.startsWith(`${x.dependencies.minecraft}-`)) loaderVersion = `${x.dependencies.minecraft}-${loaderVersion}`;
  if (![x.dependencies.minecraft, loaderVersion || ''].every((v) => /^[\w.+ -]*$/.test(v))) throw new Error('This modpack names a version that makes no sense');
  return { index: x, name: x.name, summary: x.summary || '', number: x.versionId, mc: x.dependencies.minecraft, loader, loaderVersion };
}

async function unpack(file, installs, extra, report) {
  report('Opening the modpack');
  const p = await inspect(file), wanted = p.index.files.filter((f) => f.env?.client !== 'unsupported');
  for (const f of wanted) { // Everything is checked before anything is written.
    inside('/x', f.path); f.from = f.downloads.find((u) => { try { const a = new URL(u); return a.protocol === 'https:' && HOSTS.includes(a.hostname); } catch { return false; } });
    if (!f.from) throw new Error(`${path.basename(f.path)} comes from a site modpacks aren't allowed to use`);
    if (!f.hashes?.sha512 && !f.hashes?.sha1) throw new Error(`${path.basename(f.path)} can't be checked, so it wasn't downloaded`);
  }
  const m = await installs.create({ name: extra.name || p.name, mc: p.mc, loader: p.loader, loaderVersion: p.loaderVersion, pack: { name: p.name, number: p.number, summary: p.summary, project: extra.project || null, icon: extra.icon || null } }), dir = installs.path(m.id);
  try {
    // Optional files arrive switched off, for the person to turn on.
    await http.pool(wanted, (f) => http.download({ url: f.from, dest: inside(dir, f.path) + (f.env?.client === 'optional' ? '.disabled' : ''), sha512: f.hashes.sha512, sha1: f.hashes.sha1, size: f.fileSize }), { size: 8, onProgress: (d, t) => report('Downloading mods', d, t) });
    report('Adding the pack’s settings');
    for (const folder of ['overrides/', 'client-overrides/']) await eachEntry(file, async (name, _r, save) => { if (name.startsWith(folder) && name.length > folder.length && name.slice(folder.length) !== 'tidepool.json') await save(inside(dir, name.slice(folder.length))); });
    report('Looking up mod names'); await installs.identify(m.id).catch(() => {});
    return installs.get(m.id);
  } catch (e) { await fsp.rm(dir, { recursive: true, force: true }); throw e; }
}

// What could go in a pack made from this instance, besides its mods.
async function extras(installs, id) {
  const files = (await walk(installs.path(id))).filter((f) => !PRIVATE.test(f) && !/^(mods|resourcepacks|shaderpacks)\//.test(f) && !f.endsWith('.part')), groups = new Map();
  for (const f of files) { const k = f.includes('/') ? f.split('/')[0] : f; groups.set(k, (groups.get(k) || 0) + 1); }
  return [...groups].map(([name, count]) => ({ name, count, on: name === 'config' || name === 'options.txt' }));
}

async function build(installs, id, { name, number, summary, skip = [], include = [] }, dest, report) {
  const m = await installs.get(id), dir = installs.path(id); report('Checking your mods');
  const mine = new Map([...await installs.hashes(id)].filter(([, f]) => f.on && !skip.includes(f.file))), known = await modrinth.byHash([...mine.keys()]);
  const files = [], loose = [];
  for (const [sha512, f] of mine) {
    const hit = known[sha512]?.files.find((x) => x.hashes.sha512 === sha512);
    if (hit) files.push({ path: f.file, hashes: { sha1: hit.hashes.sha1, sha512 }, env: { client: 'required', server: 'required' }, downloads: [hit.url], fileSize: hit.size });
    else loose.push(f.file);
  }
  const dep = Object.keys(DEP).find((d) => DEP[d] === m.loader), ver = m.loader === 'forge' ? m.loaderVersion.replace(`${m.mc}-`, '') : m.loaderVersion;
  const index = { formatVersion: 1, game: 'minecraft', versionId: String(number || '1.0.0'), name: String(name || m.name), ...(summary ? { summary: String(summary) } : {}), files, dependencies: { minecraft: m.mc, ...(dep ? { [dep]: ver } : {}) } };
  const other = (await walk(dir)).filter((f) => !PRIVATE.test(f) && !/^(mods|resourcepacks|shaderpacks)\//.test(f) && include.includes(f.split('/')[0]));
  report('Saving the pack');
  const zip = new yazl.ZipFile(), tmp = `${dest}.part`;
  zip.addBuffer(Buffer.from(JSON.stringify(index, null, 2)), 'modrinth.index.json');
  for (const f of [...loose, ...other]) zip.addFile(inside(dir, f), `overrides/${f}`);
  zip.end(); await pipeline(zip.outputStream, fs.createWriteStream(tmp)); await fsp.rm(dest, { force: true }); await fsp.rename(tmp, dest);
  return { linked: files.length, packed: loose.length, settings: other.length, dest };
}
module.exports = { inspect, unpack, extras, build };
