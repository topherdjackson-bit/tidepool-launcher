'use strict';
// Fabric, Quilt, NeoForge and Forge: which builds exist for a Minecraft version, and how to add one to `root`.
const fsp = require('node:fs/promises'), path = require('node:path'), { spawn } = require('node:child_process');
const http = require('./http'), mc = require('./minecraft'), { writeJson, readFromZip } = require('./files');

const META = { fabric: 'https://meta.fabricmc.net/v2', quilt: 'https://meta.quiltmc.org/v3' };
const MAVEN = { neoforge: 'https://maven.neoforged.net/releases/net/neoforged/neoforge', forge: 'https://maven.minecraftforge.net/net/minecraftforge/forge' };
const NAMES = { vanilla: 'No mods', fabric: 'Fabric', quilt: 'Quilt', neoforge: 'NeoForge', forge: 'Forge' };

// NeoForge names its builds after Minecraft: 21.1.x is for 1.21.1, and 26.4.1.x is for 26.4.1.
function neoPrefix(game) {
  const p = game.split('.');
  if (p.some((x) => !/^\d+$/.test(x))) return null;
  return p[0] === '1' ? `${p[1]}.${p[2] || 0}.` : `${p[0]}.${p[1]}.${p[2] || 0}.`;
}
const numeric = (a, b) => { const x = a.split(/[.\-+]/), y = b.split(/[.\-+]/); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (parseInt(y[i], 10) || 0) - (parseInt(x[i], 10) || 0); if (d) return d; } return /-/.test(a) - /-/.test(b); };

// Newest first, as { version, stable }.
async function list(loader, game) {
  if (META[loader]) {
    const rows = await http.json(`${META[loader]}/versions/loader/${encodeURIComponent(game)}`).catch((e) => { if (e.status === 400 || e.status === 404) return []; throw e; });
    return rows.map((r) => ({ version: r.loader.version, stable: r.loader.stable ?? !/-(beta|alpha|pre|rc)/.test(r.loader.version) })).sort((a, b) => numeric(a.version, b.version)); // Quilt's list arrives unsorted
  }
  const prefix = loader === 'forge' ? `${game}-` : neoPrefix(game);
  if (!prefix) return [];
  const xml = await http.text(`${MAVEN[loader]}/maven-metadata.xml`);
  return [...xml.matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]).filter((v) => v.startsWith(prefix)).sort((a, b) => numeric(a.slice(loader === 'forge' ? prefix.length : 0), b.slice(loader === 'forge' ? prefix.length : 0))).map((version) => ({ version, stable: !/alpha|beta/.test(version) }));
}
const best = (rows) => (rows.find((r) => r.stable) || rows[0])?.version;

const profileUrl = (loader, game, v) => `${META[loader]}/versions/loader/${encodeURIComponent(game)}/${encodeURIComponent(v)}/profile/json`;
// The newest stable build that can really be downloaded. Quilt sometimes lists builds whose files are missing.
async function pick(loader, game) {
  const rows = await list(loader, game); if (!META[loader]) return best(rows);
  for (const r of [...rows.filter((x) => x.stable), ...rows.filter((x) => !x.stable)].slice(0, 5)) try { await http.json(profileUrl(loader, game, r.version)); return r.version; } catch (e) { if (e.status !== 404) throw e; }
}

const run = (cmd, args, cwd) => new Promise((ok, no) => {
  let tail = ''; const p = spawn(cmd, args, { cwd, windowsHide: true });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { tail = (tail + d).slice(-4000); });
  p.on('error', no); p.on('close', (code) => (code ? no(Object.assign(new Error('The loader installer stopped with a problem'), { detail: tail })) : ok(tail)));
});

// Returns the version id to launch. `runtimeRoot` is where Java is kept.
async function add(root, runtimeRoot, { loader, loaderVersion, mc: game }, report) {
  if (loader === 'vanilla') return game;
  report(`Adding ${NAMES[loader]}`);
  if (META[loader]) {
    const known = `${loader}-loader-${loaderVersion}-${game}`;
    if (await http.exists(mc.jsonPath(root, known))) return known;
    const profile = await http.json(profileUrl(loader, game, loaderVersion));
    if (!/^[\w.+-]+$/.test(profile.id)) throw new Error('The loader sent an unexpected answer');
    await writeJson(mc.jsonPath(root, profile.id), profile);
    return profile.id;
  }
  const jar = path.join(runtimeRoot, 'installers', `${loader}-${loaderVersion}.jar`), url = `${MAVEN[loader]}/${loaderVersion}/${loader}-${loaderVersion}-installer.jar`;
  const sha1 = (await http.text(`${url}.sha1`)).trim();
  await http.download({ url, dest: jar, sha1 });
  const about = JSON.parse(await readFromZip(jar, 'install_profile.json')), id = about.version || about.versionInfo?.id;
  if (!id || !/^[\w.+ -]+$/.test(id)) throw new Error(`This ${NAMES[loader]} build can't be installed automatically`);
  const done = path.join(root, 'versions', id, '.tidepool-ready');
  if (await http.exists(done) && await http.exists(mc.jsonPath(root, id))) return id;
  // The installer refuses to run in a folder the official launcher has never used.
  const profiles = path.join(root, 'launcher_profiles.json');
  if (!(await http.exists(profiles)) && !(await http.exists(path.join(root, 'launcher_profiles_microsoft_store.json')))) await writeJson(profiles, { profiles: {}, settings: {}, version: 3 });
  const base = await mc.versionJson(root, game), exe = (await mc.java(runtimeRoot, base.javaVersion?.component, report)).replace(/javaw\.exe$/, 'java.exe');
  // Having the game file ready saves the installer from fetching it through an older address.
  const c = base.downloads.client; await http.download({ url: c.url, sha1: c.sha1, size: c.size, dest: path.join(root, 'versions', game, `${game}.jar`) });
  report(`Setting up ${NAMES[loader]}. This can take a minute`);
  await run(exe, ['-jar', jar, loader === 'neoforge' ? '--install-client' : '--installClient', root], path.dirname(jar));
  if (!(await http.exists(mc.jsonPath(root, id)))) throw new Error(`${NAMES[loader]} didn't finish installing`);
  await fsp.writeFile(done, '');
  return id;
}
module.exports = { list, best, pick, add, neoPrefix, NAMES };
