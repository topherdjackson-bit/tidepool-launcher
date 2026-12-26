'use strict';
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path');
const yauzl = require('yauzl');

const readJson = async (file, fallback) => { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; } };
// Written beside the old file and swapped in, so a crash never leaves half a file.
async function writeJson(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, file);
}

// Joins an untrusted relative path (from a pack or archive) and refuses anything that would leave the folder.
function inside(root, rel) {
  const clean = String(rel).replace(/\\/g, '/');
  if (!clean || clean.includes('\0') || /^([a-z]:|\/)/i.test(clean) || clean.split('/').some((s) => s === '..' || s.includes(':'))) throw new Error(`Unsafe file path in this pack: ${rel}`);
  const full = path.resolve(root, clean);
  if (full !== path.resolve(root) && !full.startsWith(path.resolve(root) + path.sep)) throw new Error(`Unsafe file path in this pack: ${rel}`);
  return full;
}

// Walks a zip. `visit(name, read, save)` is called for each file.
function eachEntry(zipPath, visit) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(new Error(`${path.basename(zipPath)} isn't a readable archive`));
      const open = (entry) => new Promise((ok, no) => zip.openReadStream(entry, (e, s) => (e ? no(e) : ok(s))));
      zip.on('error', reject); zip.on('end', resolve);
      zip.on('entry', async (entry) => {
        try {
          if (!entry.fileName.endsWith('/')) await visit(entry.fileName, async () => {
            const chunks = []; for await (const c of await open(entry)) chunks.push(c);
            return Buffer.concat(chunks);
          }, async (dest) => {
            await fsp.mkdir(path.dirname(dest), { recursive: true });
            await require('node:stream/promises').pipeline(await open(entry), fs.createWriteStream(dest));
          });
          zip.readEntry();
        } catch (e) { zip.close(); reject(e); }
      });
      zip.readEntry();
    });
  });
}
async function readFromZip(zipPath, name) {
  let out = null;
  await eachEntry(zipPath, async (n, read) => { if (n === name) out = await read(); });
  return out;
}
async function walk(dir, base = dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p, base)); else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
module.exports = { readJson, writeJson, inside, eachEntry, readFromZip, walk };
