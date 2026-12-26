'use strict';
// Microsoft sign-in, in the person's own browser. The launcher never sees a password.
const nodeHttp = require('node:http'), crypto = require('node:crypto');
const http = require('./http');
const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0', SCOPE = 'XboxLive.signin offline_access', MCS = 'https://api.minecraftservices.com';
const XERR = { 2148916227: 'This account is banned from Xbox', 2148916233: 'This Microsoft account has no Xbox profile yet. Make one at xbox.com, then try again', 2148916235: "Xbox Live isn't available in this account's country", 2148916236: 'This account needs adult verification at xbox.com', 2148916237: 'This account needs adult verification at xbox.com', 2148916238: 'This is a child account. An adult has to add it to a Microsoft family first' };
const b64 = (b) => b.toString('base64url');

const token = (body) => http.json(`${LOGIN}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });

async function minecraft(ms, clientId) {
  const xbl = await http.post('https://user.auth.xboxlive.com/user/authenticate', { Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${ms.access_token}` }, RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' });
  const xsts = await http.post('https://xsts.auth.xboxlive.com/xsts/authorize', { Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] }, RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT' }).catch((e) => { let c; try { c = JSON.parse(e.body).XErr; } catch {} throw new Error(XERR[c] || 'Xbox sign-in was refused'); });
  const mc = await http.post(`${MCS}/authentication/login_with_xbox`, { identityToken: `XBL3.0 x=${xsts.DisplayClaims.xui[0].uhs};${xsts.Token}` }).catch((e) => { throw e.status === 403 ? new Error("Microsoft hasn't approved this app ID for Minecraft yet") : e; });
  const auth = { headers: { Authorization: `Bearer ${mc.access_token}` } };
  const owned = await http.json(`${MCS}/entitlements/mcstore`, auth);
  const p = await http.json(`${MCS}/minecraft/profile`, auth).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!p || (!owned.items?.length && !p.id)) throw new Error("This account doesn't own Minecraft: Java Edition, or has no player name yet");
  return { name: p.name, uuid: p.id, token: mc.access_token, until: Date.now() + (mc.expires_in - 300) * 1000, refresh: ms.refresh_token, clientId, xuid: xsts.DisplayClaims.xui[0].xid || '' };
}

function signIn(clientId, openBrowser) {
  const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(16)); let server, timer;
  return new Promise((resolve, reject) => {
    server = nodeHttp.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://localhost'); if (u.pathname !== '/') return res.writeHead(404).end();
      if (u.searchParams.get('state') !== state) return res.writeHead(400).end();
      const code = u.searchParams.get('code'), page = (m) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:#24272E;color:#F3F5F8;font:700 24px 'Segoe UI',sans-serif">${m}`);
      if (!code) { page('Sign-in was cancelled. You can close this tab.'); return reject(new Error('Sign-in was cancelled')); }
      page('You can close this tab and go back to Tidepool.');
      try { resolve(await minecraft(await token({ client_id: clientId, grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier, scope: SCOPE }), clientId)); } catch (e) { reject(e); }
    });
    let redirect; server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      redirect = `http://localhost:${server.address().port}`;
      openBrowser(`${LOGIN}/authorize?${new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, scope: SCOPE, state, code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', prompt: 'select_account' })}`);
    });
    timer = setTimeout(() => reject(new Error('Sign-in took too long. Try again')), 300e3);
  }).finally(() => { clearTimeout(timer); server.close(); });
}
const refresh = async (a) => (a.until > Date.now() ? a : minecraft(await token({ client_id: a.clientId, grant_type: 'refresh_token', refresh_token: a.refresh, scope: SCOPE }), a.clientId));
module.exports = { signIn, refresh };
