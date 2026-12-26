'use strict';
// Run by the release workflow against the installed app: makes an instance, adds a real mod, and takes a picture.
if (!process.env.CI) return;
const fs = require('node:fs');
(async () => {
  const page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
  let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); };
  const send = (method, params) => new Promise((ok) => { waiting.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async (code) => { const r = (await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description)); return r.result.value; };
  console.log('update check:', await run("return launcher.call('updateState')"));
  const mods = await run("const m = await launcher.call('create', { name: 'Windows check', mc: '1.21.1', loader: 'fabric' }); await launcher.call('add', m.id, 'AANobbMI', 'Sodium'); return (await launcher.call('files', m.id)).map((f) => f.title)");
  if (!mods.includes('Sodium')) throw new Error('Sodium was not added'); console.log('added:', mods);
  await new Promise((ok) => setTimeout(ok, 2000)); fs.writeFileSync('check.png', Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
