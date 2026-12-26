'use strict';
// Every request the launcher makes goes through here: checked, resumable by hash, and retried.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const { Readable } = require('node:stream'), { pipeline } = require('node:stream/promises');
const UA = 'tidepool-launcher/' + require('../../package.json').version;

let doFetch = (...a) => fetch(...a);
const setFetch = (f) => { doFetch = f; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class HttpError extends Error { constructor(status, url, body) { super(`${new URL(url).host} answered ${status}`); this.status = status; this.body = body; } }

async function request(url, opts = {}, tries = 3) {
  for (let n = 1; ; n++) {
    try {
      const r = await doFetch(url, { ...opts, headers: { 'User-Agent': UA, ...opts.headers } });
      if (r.ok) return r;
      const err = new HttpError(r.status, url, await r.text().catch(() => ''));
      if (r.status < 500 && r.status !== 429) throw Object.assign(err, { final: true });
      if (r.status === 429) await wait(Math.min(60, +r.headers.get('x-ratelimit-reset') || 5) * 1000);
      throw err;
    } catch (e) {
      if (e.final || n >= tries) {
        if (e instanceof HttpError) throw e;
        throw Object.assign(new Error(`Couldn't reach ${new URL(url).host}. Check your internet connection.`), { cause: e, offline: true });
      }
      await wait(400 * n * n);
    }
  }
}
const json = async (url, opts) => (await request(url, opts)).json();
const text = async (url, opts) => (await request(url, opts)).text();
const post = (url, body) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });

async function hashFile(file, algo) {
  const h = crypto.createHash(algo);
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}
const exists = (p) => fsp.access(p).then(() => true, () => false);

async function matches(file, { sha512, sha1, size } = {}) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile() || (size != null && st.size !== size)) return false;
  if (sha512) return (await hashFile(file, 'sha512')) === sha512.toLowerCase();
  if (sha1) return (await hashFile(file, 'sha1')) === sha1.toLowerCase();
  return true;
}

let serial = 0;
async function download({ url, dest, onBytes, ...check }) {
  if (await matches(dest, check)) return dest;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const part = `${dest}.${process.pid}.${serial++}.part`;
  for (let n = 1; ; n++) {
    try {
      const r = await request(url);
      const body = Readable.fromWeb(r.body);
      if (onBytes) body.on('data', (c) => onBytes(c.length));
      await pipeline(body, fs.createWriteStream(part));
      if (!(await matches(part, check))) throw new Error(`${path.basename(dest)} arrived damaged`);
      await fsp.rm(dest, { force: true });
      await fsp.rename(part, dest);
      return dest;
    } catch (e) {
      await fsp.rm(part, { force: true });
      if (n >= 3 || e.final || e.offline) throw e;
      await wait(400 * n);
    }
  }
}

// Runs jobs a few at a time and reports how many are finished. The first failure stops the rest.
async function pool(items, work, { size = 12, onProgress } = {}) {
  let next = 0, done = 0, failed = false;
  onProgress?.(0, items.length);
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length && !failed) {
      try { await work(items[next++]); } catch (e) { failed = true; throw e; }
      onProgress?.(++done, items.length);
    }
  }));
}

module.exports = { UA, setFetch, request, json, text, post, hashFile, exists, matches, download, pool, HttpError };
