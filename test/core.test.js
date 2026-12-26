'use strict';
// These use small made-up answers in place of Mojang, Fabric and Modrinth, to check the launcher's own logic.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), yazl = require('yazl');
const { pipeline } = require('node:stream/promises');
const http = require('../src/core/http'), { inside, readFromZip, readJson, writeJson } = require('../src/core/files'), { Installs } = require('../src/core/installs'), packs = require('../src/core/packs'), loaders = require('../src/core/loaders'), mc = require('../src/core/minecraft'), official = require('../src/core/official');
const sha = (a, b) => crypto.createHash(a).update(b).digest('hex'), tmp = () => fsp.mkdtemp(path.join(os.tmpdir(), 'tp-'));
const jar = (s) => { const b = Buffer.from(s); return { b, sha1: sha('sha1', b), sha512: sha('sha512', b) }; };
const A = jar('mod a v1'), A2 = jar('mod a v2'), L = jar('library'), sent = [];
const V = (id, project, f, name, more = {}) => ({ id, project_id: project, version_number: id, version_type: 'release', game_versions: ['26.4.1'], loaders: ['fabric'], dependencies: [], files: [{ primary: true, filename: name, url: `https://cdn.modrinth.com/${name}`, size: f.b.length, hashes: { sha1: f.sha1, sha512: f.sha512 } }], ...more });
const vers = { a1: V('a1', 'A', A, 'a-1.jar', { dependencies: [{ project_id: 'LIB', dependency_type: 'required' }] }), a2: V('a2', 'A', A2, 'a-2.jar'), l1: V('l1', 'LIB', L, 'lib.jar', { dependencies: [{ project_id: 'A', dependency_type: 'required' }] }) };
const proj = { A: { id: 'A', title: 'Alpha', project_type: 'mod' }, LIB: { id: 'LIB', title: 'Library', project_type: 'mod' } };
http.setFetch(async (url, o = {}) => {
  const u = new URL(url); sent.push(o.headers); const J = (x) => new Response(JSON.stringify(x));
  if (u.host === 'cdn.modrinth.com') { const f = { 'a-1.jar': A, 'a-2.jar': A2, 'lib.jar': L }[u.pathname.slice(1)]; return f ? new Response(f.b) : new Response('evil', { status: 200 }); }
  if (u.pathname === '/v2/projects') return J(JSON.parse(u.searchParams.get('ids')).map((i) => proj[i]).filter(Boolean));
  const m = u.pathname.match(/^\/v2\/project\/(\w+)\/version$/); if (m) return J(Object.values(vers).filter((v) => v.project_id === m[1] && JSON.parse(u.searchParams.get('game_versions'))[0] === '26.4.1' && v.id !== 'a2'));
  if (u.pathname.startsWith('/v2/version/')) return J(vers[u.pathname.split('/').pop()]);
  if (u.pathname === '/v2/version_files') { const h = JSON.parse(o.body).hashes; return J(Object.fromEntries(Object.values(vers).flatMap((v) => (h.includes(v.files[0].hashes.sha512) ? [[v.files[0].hashes.sha512, v]] : [])))); }
  if (u.pathname === '/v2/version_files/update') { const h = JSON.parse(o.body).hashes; return J(h.includes(A.sha512) ? { [A.sha512]: vers.a2 } : {}); }
  if (u.pathname.endsWith('maven-metadata.xml')) return new Response('<version>21.1.9</version><version>21.1.100</version><version>26.4.0.3</version><version>26.4.1.2-beta</version><version>26.4.1.10</version><version>1.20.1-47.2.0</version><version>1.20.1-47.10.0</version>');
  return new Response('no', { status: 404 });
});
const fresh = async () => { const i = new Installs(path.join(await tmp(), 'installs')); return [i, await i.create({ name: 'My Pack!', mc: '26.4.1', loader: 'fabric', loaderVersion: '0.18.4' })]; };

test('unsafe paths are refused', () => { for (const p of ['../x', 'a/../../x', '/etc/x', 'C:\\x', 'a\\..\\..\\x', 'mods/x:stream', '']) assert.throws(() => inside('/tmp/z', p), p); assert.equal(inside('/tmp/z', 'mods/a.jar'), path.resolve('/tmp/z/mods/a.jar')); });
test('a damaged download is rejected and leaves nothing behind', async () => { const d = await tmp(); await assert.rejects(http.download({ url: 'https://cdn.modrinth.com/bad.jar', dest: path.join(d, 'x.jar'), sha512: A.sha512 })); assert.deepEqual(await fsp.readdir(d), []); });
test('NeoForge and Forge builds match their Minecraft version, newest first', async () => {
  const names = async (l, g) => (await loaders.list(l, g)).map((x) => x.version);
  assert.deepEqual(await names('neoforge', '1.21.1'), ['21.1.100', '21.1.9']); assert.deepEqual(await names('neoforge', '26.4'), ['26.4.0.3']); assert.deepEqual(await names('neoforge', '26.4.1'), ['26.4.1.10', '26.4.1.2-beta']);
  const n = require('../src/core/loaders').best([{ version: '2-beta', stable: false }, { version: '1', stable: true }]); assert.equal(n, '1');
  assert.deepEqual(await names('forge', '1.20.1'), ['1.20.1-47.10.0', '1.20.1-47.2.0']); assert.deepEqual(await names('neoforge', '26w14a'), []);
});
test('adding a mod brings what it needs, updating replaces the old file, toggling and removing work', async () => {
  const [i, m] = await fresh(); assert.deepEqual((await i.add(m.id, 'A')).added.sort(), ['Alpha', 'Library']);
  const up = await i.findUpdates(m.id); assert.equal(up.length, 1); assert.equal(up[0].to, 'a2'); await i.update(m.id, up, () => {});
  assert.deepEqual((await fsp.readdir(path.join(i.path(m.id), 'mods'))).sort(), ['a-2.jar', 'lib.jar']);
  await i.toggle(m.id, 'mods/a-2.jar', false); assert.equal((await i.files(m.id)).find((f) => f.title === 'Alpha').on, false); assert.equal((await i.list())[0].mods, 1);
  await i.remove(m.id, 'mods/a-2.jar'); assert.deepEqual(await fsp.readdir(path.join(i.path(m.id), 'mods')), ['lib.jar']);
});
test('a mod with no matching version says so', async () => { const i = new Installs(await tmp()), m = await i.create({ name: 'old', mc: '1.8.9', loader: 'fabric' }); await assert.rejects(i.add(m.id, 'A'), /no version for Minecraft 1\.8\.9/); });
test('quick edits to one instance do not overwrite each other', async () => { const [i, m] = await fresh(); await Promise.all(Array.from({ length: 20 }, (_, n) => i.edit(m.id, (x) => { x.content[n] = n; }))); assert.equal(Object.keys((await i.get(m.id)).content).length, 20); });
test('a pack survives being saved and opened again, without worlds or server lists', async () => {
  const [i, m] = await fresh(), d = i.path(m.id); await i.add(m.id, 'A');
  for (const [f, t] of [['config/a.json', '{}'], ['options.txt', 'fov:1'], ['saves/World/level.dat', 'x'], ['servers.dat', 'x'], ['mods/homemade.jar', 'mine']]) { await fsp.mkdir(path.dirname(path.join(d, f)), { recursive: true }); await fsp.writeFile(path.join(d, f), t); }
  assert.deepEqual((await packs.extras(i, m.id)).map((x) => x.name).sort(), ['config', 'options.txt']);
  const out = path.join(await tmp(), 'p.mrpack'), r = await packs.build(i, m.id, { name: 'Pack', number: '2', include: ['config', 'options.txt', 'saves'] }, out, () => {}); assert.deepEqual([r.linked, r.packed, r.settings], [2, 1, 2]);
  const x = JSON.parse(await readFromZip(out, 'modrinth.index.json')); assert.deepEqual(x.dependencies, { minecraft: '26.4.1', 'fabric-loader': '0.18.4' });
  const n = await packs.unpack(out, i, {}, () => {}); assert.equal(n.loader, 'fabric'); assert.deepEqual((await fsp.readdir(path.join(i.path(n.id), 'mods'))).sort(), ['a-1.jar', 'homemade.jar', 'lib.jar']);
  assert.equal(await fsp.readFile(path.join(i.path(n.id), 'options.txt'), 'utf8'), 'fov:1'); assert.equal(fs.existsSync(path.join(i.path(n.id), 'saves')), false); assert.equal((await i.files(n.id)).find((f) => f.file === 'mods/a-1.jar').title, 'Alpha');
});
test('a hostile pack is refused and nothing is left', async () => {
  const [i] = await fresh();
  for (const f of [{ path: '../../evil.jar', hashes: { sha1: 'x' }, downloads: ['https://cdn.modrinth.com/a-1.jar'] }, { path: 'mods/a.jar', hashes: { sha1: 'x' }, downloads: ['https://evil.example/a.jar'] }, { path: 'mods/a.jar', hashes: { sha512: A.sha512 }, downloads: ['https://cdn.modrinth.com/bad.jar'] }]) {
    const z = new yazl.ZipFile(), out = path.join(await tmp(), 'x.mrpack'); z.addBuffer(Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', versionId: '1', name: 'x', files: [f], dependencies: { minecraft: '26.4.1' } })), 'modrinth.index.json'); z.end(); await pipeline(z.outputStream, fs.createWriteStream(out));
    await assert.rejects(packs.unpack(out, i, {}, () => {})); assert.equal((await i.list()).length, 1);
  }
});
test('a loader description is combined with the Minecraft it builds on', async () => {
  const r = await tmp(); await writeJson(mc.jsonPath(r, 'base'), { id: 'base', type: 'release', mainClass: 'M', assetIndex: { id: '9' }, downloads: { client: {} }, libraries: [{ name: 'org.ow2.asm:asm:1' }, { name: 'x:y:1' }], arguments: { game: ['--username', '${auth_player_name}', { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' }], jvm: ['-cp', '${classpath}'] } });
  await writeJson(mc.jsonPath(r, 'fab'), { id: 'fab', inheritsFrom: 'base', mainClass: 'Knot', libraries: [{ name: 'org.ow2.asm:asm:2', url: 'https://maven.fabricmc.net/' }], arguments: { game: [], jvm: ['-DFabric=1'] } });
  const v = await mc.resolve(r, 'fab'); assert.equal(v.mainClass, 'Knot'); assert.deepEqual(v.libraries.map((l) => l.name), ['org.ow2.asm:asm:2', 'x:y:1']);
  const c = mc.command(r, { version: v }, { gameDir: r, memory: 2048, account: { name: 'Sam Lee', uuid: 'u', token: 't' } }); assert.ok(c.includes('Sam Lee') && c.includes('-DFabric=1') && !c.includes('--demo') && c[0] === '-Xmx2048M'); assert.ok(c[c.indexOf('-cp') + 1].endsWith(path.join('versions', 'base', 'base.jar')));
});
test('the official launcher keeps its other profiles and gets a backup', async () => {
  process.env.TIDEPOOL_DOTMC = await tmp(); const f = path.join(process.env.TIDEPOOL_DOTMC, 'launcher_profiles.json'); await assert.rejects(official.writeProfile({ id: 'x', name: 'X' }, '/g', 'v', 2048));
  await writeJson(f, { profiles: { mine: { name: 'Mine' } }, settings: { a: 1 }, version: 3 }); await official.writeProfile({ id: 'x', name: 'X' }, '/g', 'v', 2048);
  const d = await readJson(f); assert.equal(d.profiles.mine.name, 'Mine'); assert.equal(d.profiles['tidepool-x'].lastVersionId, 'v'); assert.equal(d.settings.a, 1); assert.ok(fs.existsSync(`${f}.before-tidepool`)); await official.removeProfile('x'); assert.deepEqual(Object.keys((await readJson(f)).profiles), ['mine']);
});
test('every request names the launcher and nothing about the person', () => assert.ok(sent.every((h) => /^tidepool-launcher\/[\d.]+$/.test(h['User-Agent']))));
const drops = require('../src/core/drops');
const zipOf = async (name, files) => { const z = new yazl.ZipFile(), out = path.join(await tmp(), name); for (const f of files) z.addBuffer(Buffer.from('x'), f); z.end(); await pipeline(z.outputStream, fs.createWriteStream(out)); return out; };
test('dropped files go to the right folder, and the wrong kind is refused', async () => {
  const [i, m] = await fresh(), files = [await zipOf('mine.jar', ['fabric.mod.json']), await zipOf('look.zip', ['pack.mcmeta', 'assets/a']), await zipOf('glow.zip', ['shaders/final.fsh']), await zipOf('wrong.jar', ['META-INF/mods.toml']), await zipOf('photos.zip', ['a.png']), '/nope/x.jar'];
  const r = await drops.add(i, m.id, files, () => {}); assert.equal(r.added.length, 3); assert.equal(r.problems.length, 3); assert.match(r.problems[0], /made for Forge/);
  assert.deepEqual((await i.files(m.id)).map((f) => f.file).sort(), ['mods/mine.jar', 'resourcepacks/look.zip', 'shaderpacks/glow.zip']);
});
test('a known mod made for another version is swapped for the one that fits', async () => {
  const old = await zipOf('alpha-old.jar', ['fabric.mod.json']), b = await fsp.readFile(old); vers.old = V('old', 'A', { b, sha1: sha('sha1', b), sha512: sha('sha512', b) }, 'alpha-old.jar', { game_versions: ['1.21'] });
  const [i, m] = await fresh(), r = await drops.add(i, m.id, [old], () => {}); delete vers.old;
  assert.deepEqual(r.problems, []); assert.equal(r.added[0].swapped, true); assert.equal(r.added[0].title, 'Alpha'); assert.deepEqual((await fsp.readdir(path.join(i.path(m.id), 'mods'))).sort(), ['a-1.jar', 'lib.jar']);
});
test('the picker says which instances a mod fits, and copying brings the right version', async () => {
  const [i, m] = await fresh(), old = await i.create({ name: 'old', mc: '1.8.9', loader: 'fabric' }), plain = await i.create({ name: 'p', mc: '26.4.1' }), two = await i.create({ name: 'two', mc: '26.4.1', loader: 'fabric' }); await i.add(m.id, 'A');
  const f = Object.fromEntries((await require('../src/core/modrinth').fits(await i.list(), 'A')).map((x) => [x.id, x.state])); assert.deepEqual([f[m.id], f[old.id], f[plain.id], f[two.id]], ['have', 'none', 'loader', 'ok']);
  await drops.copy(i, m.id, 'mods/a-1.jar', two.id); assert.equal((await i.files(two.id)).length, 2);
});
