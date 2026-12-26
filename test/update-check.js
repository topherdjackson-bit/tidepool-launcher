'use strict';
// Run by the update-check workflow against an installed older copy.
(async () => {
  const page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
  let n = 0; const waiting = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result?.result?.value); };
  const run = (expression) => new Promise((ok) => { waiting.set(++n, ok); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await run("launcher.call('create', { name: 'Keep me', mc: '1.21.1', loader: 'vanilla' })");
  for (let i = 0; i < 60; i++) { const s = await run("launcher.call('updateState')"); if (i % 5 === 0) console.log(s); if (s.status === 'ready') { console.log(s); run("launcher.call('applyUpdate')"); return setTimeout(() => process.exit(0), 3000); } if (s.status === 'failed') break; await new Promise((ok) => setTimeout(ok, 2000)); }
  console.error('The update never became ready'); process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
