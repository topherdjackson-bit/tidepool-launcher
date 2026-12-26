'use strict';
// Installs and describes a playable Minecraft version inside `root`, a folder laid out like .minecraft.
const fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const http = require('./http'), { readJson, writeJson, eachEntry, inside } = require('./files');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const RUNTIMES = 'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const ASSETS = 'https://resources.download.minecraft.net';
const LIBS = 'https://libraries.minecraft.net/';
const OS = { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform], ARCH = process.arch;

let cache = null;
// The list of every Minecraft version. Falls back to the last copy when offline.
async function manifest(root) {
  if (cache && Date.now() - cache.at < 600e3) return cache.data;
  const file = path.join(root, 'version_manifest_v2.json');
  try { const data = await http.json(MANIFEST); await writeJson(file, data); cache = { at: Date.now(), data }; return data; }
  catch (e) { const old = await readJson(file, null); if (old) return old; throw e; }
}

function allowed(rules, features = {}) {
  if (!rules) return true;
  let ok = false;
  for (const r of rules) {
    const o = r.os || {};
    const hit = (!o.name || o.name === OS) && (!o.arch || o.arch === (ARCH === 'ia32' ? 'x86' : ARCH)) && (!o.version || new RegExp(o.version).test(os.release()))
      && Object.entries(r.features || {}).every(([k, v]) => !!features[k] === v);
    if (hit) ok = r.action === 'allow';
  }
  return ok;
}

function mavenPath(name) {
  const [coord, ext = 'jar'] = name.split('@'), [g, a, v, c] = coord.split(':');
  return `${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}${c ? '-' + c : ''}.${ext}`;
}

const jsonPath = (root, id) => path.join(root, 'versions', id, `${id}.json`);

async function versionJson(root, id) {
  const file = jsonPath(root, id), entry = (await manifest(root).catch(() => null))?.versions.find((v) => v.id === id);
  if (entry) await http.download({ url: entry.url, dest: file, sha1: entry.sha1 });
  const j = await readJson(file, null);
  if (!j) throw new Error(`Minecraft ${id} wasn't found`);
  return j;
}

// Combines a loader's description with the plain Minecraft version it builds on.
async function resolve(root, id) {
  const v = await versionJson(root, id);
  if (!v.inheritsFrom) return { ...v, jar: v.id };
  const base = await resolve(root, v.inheritsFrom), key = (l) => { const [c, e = ''] = l.name.split('@'), p = c.split(':'); return [p[0], p[1], p[3] || '', e, l.natives ? 'n' : ''].join(':'); };
  const mine = new Set((v.libraries || []).map(key));
  return { ...base, ...v, jar: base.jar, assetIndex: v.assetIndex || base.assetIndex, assets: v.assets || base.assets, downloads: base.downloads, javaVersion: v.javaVersion || base.javaVersion, logging: v.logging?.client ? v.logging : base.logging,
    libraries: [...(v.libraries || []), ...base.libraries.filter((l) => !mine.has(key(l)))],
    minecraftArguments: v.minecraftArguments || base.minecraftArguments,
    arguments: v.arguments || base.arguments ? { game: [...(base.arguments?.game || []), ...(v.arguments?.game || [])], jvm: [...(base.arguments?.jvm || []), ...(v.arguments?.jvm || [])] } : undefined };
}

// Which library files this computer needs, and which of those are native code to unpack (older versions only).
function libraries(root, v) {
  const out = [], dir = path.join(root, 'libraries');
  for (const l of v.libraries) {
    if (!allowed(l.rules)) continue;
    const a = l.downloads?.artifact;
    if (a) out.push({ url: a.url, sha1: a.sha1, size: a.size, dest: inside(dir, a.path || mavenPath(l.name)), cp: true });
    else if (!l.natives && !l.downloads) { const p = mavenPath(l.name); out.push({ url: (l.url || LIBS).replace(/\/?$/, '/') + p, sha1: l.sha1, size: l.size, dest: inside(dir, p), cp: true }); }
    const nat = l.natives?.[OS]?.replace('${arch}', ARCH === 'ia32' ? '32' : '64'), n = nat && l.downloads?.classifiers?.[nat];
    if (n) out.push({ url: n.url, sha1: n.sha1, size: n.size, dest: inside(dir, n.path), native: true, exclude: l.extract?.exclude || [] });
  }
  return out;
}

const clientJar = (root, v) => path.join(root, 'versions', v.jar, `${v.jar}.jar`);
const nativesDir = (root, v) => path.join(root, 'natives', v.id);

async function install(root, id, report) {
  report('Getting version details');
  const v = await resolve(root, id), libs = libraries(root, v), c = v.downloads.client;
  // A Forge installer makes some libraries itself; those have no address and are already here.
  const files = [{ url: c.url, sha1: c.sha1, size: c.size, dest: clientJar(root, v) }, ...libs.filter((l) => l.url)];
  const log = v.logging?.client?.file;
  if (log) files.push({ url: log.url, sha1: log.sha1, size: log.size, dest: inside(path.join(root, 'assets/log_configs'), log.id) });
  await http.pool(files, http.download, { onProgress: (d, t) => report('Downloading Minecraft', d, t) });

  const idx = v.assetIndex, idxFile = path.join(root, 'assets/indexes', `${idx.id}.json`);
  await http.download({ url: idx.url, sha1: idx.sha1, size: idx.size, dest: idxFile });
  const index = await readJson(idxFile), objects = Object.entries(index.objects), at = (h) => path.join(root, 'assets/objects', h.slice(0, 2), h);
  const unique = [...new Map(objects.map(([, o]) => [o.hash, o])).values()];
  // Checking a file's size is enough here: each was hash-checked when it arrived, and there are thousands.
  const missing = []; await http.pool(unique, async (o) => { if (!(await http.matches(at(o.hash), { size: o.size }))) missing.push(o); }, { size: 32 });
  await http.pool(missing, (o) => http.download({ url: `${ASSETS}/${o.hash.slice(0, 2)}/${o.hash}`, sha1: o.hash, size: o.size, dest: at(o.hash) }), { size: 24, onProgress: (d, t) => report('Downloading sounds and textures', d, t) });
  let legacyAssets = null;
  if (index.virtual || index.map_to_resources) {
    legacyAssets = path.join(root, 'assets/virtual', idx.id);
    for (const [name, o] of objects) { const to = inside(legacyAssets, name); if (!(await http.matches(to, { size: o.size }))) { await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.copyFile(at(o.hash), to); } }
  }
  const nat = nativesDir(root, v); await fsp.mkdir(nat, { recursive: true });
  for (const l of libs.filter((x) => x.native)) await eachEntry(l.dest, async (name, _r, save) => { if (!l.exclude.some((e) => name.startsWith(e))) { const to = inside(nat, name); if (!(await http.exists(to))) await save(to); } });
  return { version: v, legacyAssets };
}

// Java comes from Mojang too, in the exact version each Minecraft needs. Nothing to install by hand.
async function java(root, component = 'jre-legacy', report = () => {}) {
  const plat = { win32: { x64: 'windows-x64', arm64: 'windows-arm64', ia32: 'windows-x86' }, linux: { x64: 'linux' }, darwin: { x64: 'mac-os', arm64: 'mac-os-arm64' } }[process.platform]?.[ARCH];
  const home = path.join(root, 'runtime', component), exe = path.join(home, process.platform === 'darwin' ? 'jre.bundle/Contents/Home/bin/java' : process.platform === 'win32' ? 'bin/javaw.exe' : 'bin/java');
  const stamp = path.join(home, '.ready'); if (await http.exists(stamp) && await http.exists(exe)) return exe;
  const all = await http.json(RUNTIMES), found = all[plat]?.[component]?.[0] || (plat === 'windows-arm64' && all['windows-x64']?.[component]?.[0]);
  if (!found) throw new Error(`Mojang has no Java (${component}) for this computer`);
  const list = Object.entries((await http.json(found.manifest.url)).files);
  const files = list.filter(([, f]) => f.type === 'file');
  await http.pool(files, async ([p, f]) => { const dest = inside(home, p); await http.download({ url: f.downloads.raw.url, sha1: f.downloads.raw.sha1, size: f.downloads.raw.size, dest }); if (f.executable && process.platform !== 'win32') await fsp.chmod(dest, 0o755); }, { onProgress: (d, t) => report('Downloading Java', d, t) });
  if (process.platform !== 'win32') for (const [p, f] of list) if (f.type === 'link') { const to = inside(home, p); inside(home, path.posix.join(path.posix.dirname(p), f.target)); await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.symlink(f.target, to).catch(() => {}); }
  await fsp.writeFile(stamp, found.version?.name || component);
  return exe;
}

function command(root, { version: v, legacyAssets }, { gameDir, memory, account }) {
  const assets = path.join(root, 'assets'), libDir = path.join(root, 'libraries'), nat = nativesDir(root, v);
  const cp = [...new Set([...libraries(root, v).filter((l) => l.cp).map((l) => l.dest), clientJar(root, v)])];
  const vars = { auth_player_name: account.name, version_name: v.id, game_directory: gameDir, assets_root: assets, game_assets: legacyAssets || assets, assets_index_name: v.assetIndex.id, auth_uuid: account.uuid, auth_access_token: account.token, auth_session: `token:${account.token}:${account.uuid}`, clientid: account.clientId || '', auth_xuid: account.xuid || '', user_type: 'msa', version_type: v.type, user_properties: '{}', natives_directory: nat, launcher_name: 'tidepool', launcher_version: require('../../package.json').version, classpath: cp.join(path.delimiter), classpath_separator: path.delimiter, library_directory: libDir };
  const fillIn = (s) => s.replace(/\$\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  const flat = (list) => list.flatMap((a) => (typeof a === 'string' ? [a] : allowed(a.rules) ? [].concat(a.value) : [])).map(fillIn);
  const jvm = v.arguments?.jvm?.length ? flat(v.arguments.jvm) : [`-Djava.library.path=${nat}`, '-cp', vars.classpath];
  const log = v.logging?.client; if (log) jvm.push(log.argument.replace('${path}', path.join(assets, 'log_configs', log.file.id)));
  const game = v.minecraftArguments ? v.minecraftArguments.split(' ').map(fillIn) : flat(v.arguments.game);
  return [`-Xmx${memory}M`, ...jvm, v.mainClass, ...game];
}

module.exports = { manifest, versionJson, resolve, libraries, install, java, command, allowed, mavenPath, jsonPath };
