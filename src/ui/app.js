'use strict';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const COLORS = [['Aqua', '#4fd1d9'], ['Hot pink', '#ff1493'], ['Bubblegum', '#ff69b4'], ['Violet', '#a99bff'], ['Blue', '#5b9bff'], ['Green', '#5fd68b']];
const TABS = ['play', 'installs', 'get', 'make'], reduced = matchMedia('(prefers-reduced-motion: reduce)');
const LOADERS = { vanilla: 'No mods', fabric: 'Fabric', neoforge: 'NeoForge', forge: 'Forge', quilt: 'Quilt' };
const KINDS = { mod: 'Mods', modpack: 'Modpacks', resourcepack: 'Resource packs', shader: 'Shaders' };
const { call } = window.launcher;

let S = { settings: { accent: '#4fd1d9', motion: true }, installs: [], memory: { total: 8192, standard: 2048 }, jobs: [], playing: [] };
let tab = 'play', busy = false, box = null, clock = 0, back = null;
const find = { type: 'mod', query: '', sort: 'relevance', target: null, category: '', hits: [], total: 0, state: 'idle', run: 0, groups: {}, shelves: new Map(), known: new Map() };
const make = { id: null, files: null, extras: null, skip: new Set(), include: new Set(), name: '', number: '1.0.0', summary: '' };

const moving = () => S.settings.motion && !reduced.matches;
const current = () => S.installs.find((m) => m.id === S.settings.selected), byId = (id) => S.installs.find((m) => m.id === id);
const about = (m) => `Minecraft ${m.mc}${m.loader === 'vanilla' ? '' : ` with ${LOADERS[m.loader]}`}`;
const count = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const gb = (mb) => `${+(mb / 1024).toFixed(1)} GB`;
const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const pic = (url, name) => `<span class="pic in">${/^https:\/\/cdn\.modrinth\.com\//.test(url || '') ? `<img src="${esc(url)}" alt="" loading="lazy" draggable="false">` : esc((name || '?').trim()[0]?.toUpperCase())}</span>`;
const sw = (act, on, label, extra = '') => `<span class="word">${on ? 'On' : 'Off'}</span><button class="switch in" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${act}" ${extra}></button>`;
const chips = (act, list, now) => `<div class="line">${list.map(([v, n]) => `<button class="chip ${v === now ? 'in' : 'upbtn'}" aria-pressed="${v === now}" data-act="${act}" data-v="${esc(v)}">${esc(n)}</button>`).join('')}</div>`;
const X = '<button class="round upbtn" data-act="shut" aria-label="Close"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2 2 14 14M14 2 2 14"/></svg></button>';
const working = (test) => S.jobs.find((j) => test(j.key));

function toast(text, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = text; $('#toasts').append(t);
  setTimeout(() => t.remove(), bad ? 9000 : 5000);
}
const attempt = async (work) => { try { return await work(); } catch (e) { toast(e.message.replace(/^Error: /, ''), true); return undefined; } };

/* ---------- Pages ---------- */
const PAGES = {
  play() {
    if (!S.installs.length) return `<section class="up pop panel hero" style="padding:60px 32px"><div class="stack" style="text-align:center;align-items:center;max-width:560px"><h2>Make your first instance</h2><p class="muted">An instance is its own copy of Minecraft, with its own version, mods and worlds. You can have as many as you like.</p><button class="btn main big" data-act="new">New instance</button></div></section>`;
    return `<div class="row">
      <section class="up pop panel" style="flex:999 1 520px;display:flex"><div class="hero"><div class="dial up"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40"/><circle class="arc" cx="50" cy="50" r="40" transform="rotate(-90 50 50)" stroke-dasharray="0 400"/></svg><span class="in" id="dial"></span></div>
        <div class="stack" style="flex:1 1 280px"><h2 id="name"></h2><p class="muted" id="what"></p><div class="line"><button class="btn main big" data-act="play" id="go">Play</button><button class="btn upbtn" data-act="manage" id="mng">Manage</button></div><p class="muted small" id="how"></p></div></div></section>
      <section class="up pop side tap"><span class="name">Memory</span><span class="tank in"><canvas id="tank" aria-hidden="true"></canvas><span class="glass"></span></span><b style="font-size:30px;line-height:1.1" id="ram"></b><span class="muted" id="ramText"></span><div class="line"><button class="round upbtn sign" data-act="mem" data-v="-1024" aria-label="Less memory">&minus;</button><button class="round upbtn sign" data-act="mem" data-v="1024" aria-label="More memory">+</button></div></section>
    </div>
    <section class="up pop panel stack"><div class="line between"><h2>Switch instance</h2><button class="btn upbtn" data-act="new">New instance</button></div><div class="line" id="switch"></div></section>`;
  },
  installs() {
    const cards = S.installs.map((m) => `<section class="up pop panel stack" data-drop="${m.id}"><div class="line" style="flex-wrap:nowrap">${pic(m.pack?.icon, m.name)}<div class="grow"><h3 class="clip" title="${esc(m.name)}">${esc(m.name)}</h3><p class="muted">${esc(about(m))}</p></div></div><p class="muted">${m.loader === 'vanilla' ? 'Plain Minecraft' : `${count(m.mods, 'mod')} on`}. ${m.played ? `Last played ${new Date(m.played).toLocaleDateString()}` : 'Not played yet'}.</p><div class="line"><button class="btn upbtn" data-act="play" data-id="${m.id}">Play</button><button class="btn upbtn" data-act="manage" data-id="${m.id}">Manage</button></div></section>`).join('');
    return `<section class="up pop panel line between"><div class="grow"><h2>Your instances</h2><p class="muted">Each one keeps its own version, mods and worlds. Drop files on one to add them.</p></div><div class="line"><button class="btn upbtn" data-act="open-pack">Open a pack file</button><button class="btn main" data-act="new">New instance</button></div></section><div class="grid">${cards}</div>`;
  },
  get() {
    return `<section class="up pop panel stack"><div id="kinds">${chips('kind', Object.entries(KINDS), find.type)}</div>
      <div class="line"><input class="field in grow" id="q" type="search" placeholder="Search Modrinth" aria-label="Search Modrinth" value="${esc(find.query)}"><select class="field in third" id="cat" aria-label="Category"></select><select class="field in third" id="target" aria-label="Show"></select><select class="field in third" id="sort" aria-label="Sort by">${[['relevance', 'Popular first'], ['downloads', 'Most downloaded'], ['newest', 'Newest'], ['updated', 'Recently updated']].map(([v, n]) => `<option value="${v}" ${v === find.sort ? 'selected' : ''}>${n}</option>`).join('')}</select></div><p class="muted" id="hint"></p></section>
      <div id="results"></div>`;
  },
  make() {
    if (!S.installs.length) return `<section class="up pop panel"><p class="empty">Make an instance first. Your pack is built from the mods inside it.</p></section>`;
    return `<section class="up pop panel stack"><h2>Start from an instance</h2><p class="muted">Set up an instance the way you like it, then turn it into a pack anyone can open.</p><select class="field in" id="from" aria-label="Instance to pack">${S.installs.map((m) => `<option value="${m.id}" ${m.id === make.id ? 'selected' : ''}>${esc(m.name)} (${esc(about(m))})</option>`).join('')}</select></section>
      <div class="grid"><section class="up pop panel stack"><h2>About your pack</h2><label class="label">Name<input class="field in" id="pn" maxlength="60" value="${esc(make.name)}"></label><label class="label">Version<input class="field in" id="pv" maxlength="24" value="${esc(make.number)}"></label><label class="label">What it's about<input class="field in" id="ps" maxlength="200" placeholder="Optional" value="${esc(make.summary)}"></label><div><button class="btn main" data-act="save-pack" id="savep">Save pack file</button></div><p class="muted small">Works in this launcher, the Modrinth App, Prism and others that open .mrpack files. Worlds and server lists are never included.</p></section>
      <section class="up pop panel stack"><div class="line between"><h2>What goes in</h2><button class="btn upbtn" data-act="more-mods">Add mods</button></div><div id="inside"></div></section></div>`;
  },
};

/* ---------- Pieces that change while a page is open ---------- */
function headline() {
  const j = S.jobs[S.jobs.length - 1], m = current();
  if (j) return `${j.stage}${j.total > 1 ? `, ${Math.floor(j.done / j.total * 100)}%` : ''}`;
  if (S.playing.length) return `Playing ${byId(S.playing[0])?.name || 'Minecraft'}.`;
  return m ? 'Ready to play.' : 'Welcome to Tidepool.';
}
function paintPlay() {
  const m = current(); if (!m || !$('#dial')) return;
  const j = working((k) => k === `play:${m.id}`), on = S.playing.includes(m.id), pct = j ? (j.total > 1 ? Math.floor(j.done / j.total * 100) : null) : 100;
  const word = on ? 'Playing' : !j ? 'Ready' : pct == null ? 'Busy' : `${pct}%`;
  const d = $('#dial').parentElement; d.style.color = 'var(--a)'; d.style.setProperty('--fs', /%/.test(word) ? .22 : .14); $('#dial').textContent = word;
  $('.arc', d).setAttribute('stroke-dasharray', `${((pct ?? 12) * 2.51).toFixed(0)} 400`);
  $('#name').textContent = m.name; $('#what').textContent = about(m) + (m.loader === 'vanilla' ? '.' : `. ${count(m.mods, 'mod')} on.`);
  const direct = S.settings.playWith === 'direct';
  $('#go').disabled = !!j || on; $('#how').textContent = j ? j.stage : direct ? (S.account ? `Playing as ${S.account.name}.` : 'Sign in to play.') : S.official ? 'Opens the Minecraft Launcher with this instance picked. Press Play there.' : 'Open the official Minecraft Launcher once and sign in, so instances can be added to it.';
  const p = m.memory / S.memory.total * 100; $('#ram').textContent = gb(m.memory); $('#ramText').textContent = `of ${gb(S.memory.total)} in this computer`;
  tank.set(p, p >= 80 ? '#ffb84d' : ACCENT, moving());
  $('#switch').innerHTML = S.installs.slice(0, 12).map((x) => `<button class="chip ${x.id === m.id ? 'in' : 'upbtn'}" aria-pressed="${x.id === m.id}" data-act="pick" data-id="${x.id}" data-drop="${x.id}">${esc(x.name)}</button>`).join('');
}
const WORDS = { worldgen: 'World generation', gui: 'Menus', pbr: 'PBR textures', locale: 'Languages', '8x-': '8x or lower', '512x+': '512x or higher', social: 'Social', potato: 'Runs on anything', low: 'Light on your computer', medium: 'Medium on your computer', high: 'Heavy on your computer', screenshot: 'Made for screenshots' };
const nice = (c) => WORDS[c] || (/^\d+x$/.test(c) ? `${c} textures` : c[0].toUpperCase() + c.slice(1).replace(/-/g, ' '));
const GROUPS = { categories: 'Categories', features: 'Features', resolutions: 'Resolution', 'performance impact': 'Performance' };
const browsing = () => !find.query.trim() && !find.category, isPack = () => find.type === 'modpack';
const wanted = () => { const m = !isPack() && byId(find.target); return m ? { game: m.mc, loader: m.loader } : {}; };
const remember = (hits) => hits.forEach((h) => find.known.set(h.id, h));
const addBtn = (h) => `<button class="btn upbtn addb" data-act="get" data-v="${esc(h.id)}">${isPack() ? 'Install' : 'Add'}</button>`;
const carry = (h) => (isPack() ? '' : `draggable="true" data-carry="${esc(h.id)}"`);
let watch = null;
// Draws the results. Only done when they change, so a drag or a scroll is never interrupted by progress updates.
function drawGet() {
  const box = $('#results'); if (!box) return; watch?.disconnect();
  if (browsing()) {
    const list = find.groups[find.type]; if (!list) { box.innerHTML = '<section class="up pop panel"><p class="empty">Getting the categories</p></section>'; return; }
    box.innerHTML = list.map((c) => `<section class="up pop panel stack" data-shelf="${esc(c.name)}"><div class="line between"><h2>${esc(nice(c.name))}</h2><button class="btn upbtn" data-act="shelf" data-v="${esc(c.name)}">See all</button></div><div class="tiles"></div></section>`).join('');
    watch = new IntersectionObserver((all) => all.forEach((e) => { if (e.isIntersecting) { watch.unobserve(e.target); shelf(e.target); } }), { rootMargin: '500px' });
    $$('[data-shelf]', box).forEach((el) => watch.observe(el)); return;
  }
  const rows = find.hits.map((h) => `<div class="item" ${carry(h)}>${pic(h.icon, h.title)}<div class="grow"><h3>${esc(h.title)}</h3><p class="muted two">${esc(h.about)}</p><p class="muted small">${short(h.downloads)} downloads, by ${esc(h.author)}</p></div><button class="btn upbtn" data-act="more" data-v="${esc(h.id)}">Details</button>${addBtn(h)}</div>`).join('');
  box.innerHTML = `<section class="up pop panel">${find.category ? `<div class="line between" style="padding-bottom:10px"><h2>${esc(nice(find.category))}</h2><button class="btn upbtn" data-act="shelf" data-v="">All categories</button></div>` : ''}${find.state === 'loading' && !rows ? '<p class="empty">Looking on Modrinth</p>' : find.state === 'bad' ? `${rows}<p class="empty">${esc(find.error)}</p><div class="line" style="justify-content:center"><button class="btn upbtn" data-act="again">Try again</button></div>` : !rows ? '<p class="empty">Nothing matched. Try fewer words, or show everything.</p>' : rows + (find.hits.length < find.total ? '<div class="line" style="justify-content:center;padding-top:18px"><button class="btn upbtn" data-act="next">Show more</button></div>' : '')}</section>`;
  paintGet();
}
async function shelf(el) {
  const name = el.dataset.shelf, w = wanted(), key = [find.type, name, find.sort, w.game, w.loader].join('|'), into = $('.tiles', el);
  try {
    if (!find.shelves.has(key)) { const p = call('search', { type: find.type, category: name, sort: find.sort, limit: 6, ...w }); find.shelves.set(key, p); p.catch(() => find.shelves.delete(key)); }
    const r = await find.shelves.get(key); remember(r.hits); if (!el.isConnected) return;
    into.innerHTML = r.hits.map((h) => `<div class="tile2" ${carry(h)}><button class="line tilego" data-act="more" data-v="${esc(h.id)}">${pic(h.icon, h.title)}<span class="grow"><b class="two">${esc(h.title)}</b><span class="muted small">${short(h.downloads)} downloads</span></span></button>${addBtn(h)}</div>`).join('') || '<p class="muted">Nothing here for this instance yet.</p>'; paintGet();
  } catch (e) { if (el.isConnected) into.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
}
function paintGet() {
  if (!$('#results')) return;
  const pack = isPack(); if (!byId(find.target)) find.target = null;
  const m = byId(find.target), t = $('#target'), c = $('#cat'); t.hidden = pack;
  const opts = (el, html) => { if (el.dataset.was !== html && document.activeElement !== el) { el.innerHTML = html; el.dataset.was = html; } };
  opts(t, `<option value="">Any instance</option>${S.installs.map((x) => `<option value="${x.id}" ${x.id === find.target ? 'selected' : ''}>For ${esc(x.name)}</option>`).join('')}`); if (document.activeElement !== t) t.value = find.target || '';
  const by = Object.groupBy(find.groups[find.type] || [], (x) => x.group);
  opts(c, `<option value="">All categories</option>${Object.entries(by).map(([g, l]) => `<optgroup label="${esc(GROUPS[g] || g)}">${l.map((x) => `<option value="${esc(x.name)}">${esc(nice(x.name))}</option>`).join('')}</optgroup>`).join('')}`); if (document.activeElement !== c) c.value = find.category;
  $('#hint').textContent = pack ? 'A modpack becomes its own instance, so nothing you already have changes.' : m && find.type === 'mod' && m.loader === 'vanilla' ? `${m.name} has no mod loader, so it can't use mods.` : 'Press Add to pick an instance, or drag something onto one. You always get the version that fits.';
  $$('.addb').forEach((b) => {
    const id = b.dataset.v, j = working((k) => (pack ? k === `pack:${id}` : k.startsWith(`add:${id}:`))), has = m?.projects.includes(id);
    const label = j ? (j.total > 1 ? `${Math.floor(j.done / j.total * 100)}%` : 'Adding') : has ? 'Added' : pack ? 'Install' : 'Add';
    if (b.textContent !== label) b.textContent = label; b.disabled = pack && !!j;
  });
}
async function search(more) {
  const run = ++find.run; if (more !== true) { find.hits = []; find.total = 0; }
  if (!find.groups[find.type]) { const type = find.type; drawGet(); const g = await attempt(() => call('categories', type)); if (g) find.groups[type] = [...g.filter((x) => x.group === 'categories'), ...g.filter((x) => x.group !== 'categories')]; if (run !== find.run) return; paintGet(); if (!g && browsing()) { find.category = ''; $('#results') && ($('#results').innerHTML = '<section class="up pop panel"><p class="empty">Couldn\'t get the categories.</p><div class="line" style="justify-content:center"><button class="btn upbtn" data-act="again">Try again</button></div></section>'); return; } }
  if (browsing()) { find.state = 'done'; return drawGet(); }
  find.state = 'loading'; if (more !== true) drawGet();
  try {
    const r = await call('search', { query: find.query, type: find.type, sort: find.sort, category: find.category || null, offset: find.hits.length, ...wanted() });
    if (run !== find.run) return; remember(r.hits); find.hits.push(...r.hits); find.total = r.total; find.state = 'done';
  } catch (e) { if (run !== find.run) return; find.state = 'bad'; find.error = e.message; }
  drawGet();
}
async function loadMake(id) {
  const m = byId(id) || current(); if (!m) return;
  if (make.id !== m.id) { const d = m.draft || {}; Object.assign(make, { id: m.id, files: null, extras: null, name: d.name || m.name, number: d.number || '1.0.0', summary: d.summary || '', skip: new Set(d.skip), include: null, saved: d.include }); }
  const r = await attempt(() => Promise.all([call('files', m.id), call('packExtras', m.id)])); if (!r || make.id !== m.id) return;
  [make.files, make.extras] = r; make.include ||= new Set(make.saved || make.extras.filter((x) => x.on).map((x) => x.name)); paintMake();
}
function paintMake() {
  if (!$('#inside')) return;
  if (!make.files) { $('#inside').innerHTML = '<p class="empty">Looking inside</p>'; return; }
  const on = make.files.filter((f) => f.on);
  $('#inside').innerHTML = (on.map((f) => `<div class="item">${pic(f.icon, f.title)}<div class="grow"><b>${esc(f.title)}</b><p class="muted small">${f.type === 'mod' ? 'Mod' : f.type === 'shader' ? 'Shader' : 'Resource pack'}${f.number ? ` ${esc(f.number)}` : ''}</p></div><div class="line">${sw('pack-file', !make.skip.has(f.file), f.title, `data-v="${esc(f.file)}"`)}</div></div>`).join('') || '<p class="empty">This instance has no mods yet.</p>')
    + make.extras.map((x) => `<div class="item"><div class="grow"><b>${x.name === 'config' ? 'Mod settings' : x.name === 'options.txt' ? 'Game settings and key binds' : esc(x.name)}</b><p class="muted small">${x.name === 'options.txt' ? 'From this instance' : count(x.count, 'file')}</p></div><div class="line">${sw('pack-extra', make.include.has(x.name), x.name, `data-v="${esc(x.name)}"`)}</div></div>`).join('');
  $('#savep').disabled = !!working((k) => k === `save:${make.id}`);
}

function paint() {
  const [a, on] = tune(S.settings.accent), root = document.documentElement.style; ACCENT = RIPPLE = a; root.setProperty('--a', a); root.setProperty('--af', on);
  document.body.classList.toggle('still', !S.settings.motion);
  $$('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab)); pill.set(TABS.indexOf(tab), moving());
  if ($('#headline').textContent !== headline()) $('#headline').textContent = headline();
  $('#upd').hidden = U.status !== 'ready';
  $('#who').textContent = S.account ? S.account.name : 'Account';
  if (tab === 'play') paintPlay(); if (tab === 'get') paintGet(); if (tab === 'make') paintMake();
}
function fill() {
  $('#page').innerHTML = PAGES[tab](); tank.ref($('canvas#tank'));
  if (tab === 'get') { if (find.state === 'idle' || !find.groups[find.type]) search(); else drawGet(); } if (tab === 'make') { if (!make.id) { const m = current(); if (m) { Object.assign(make, { name: m.draft?.name || m.name }); } } loadMake(make.id).then(() => { if (tab === 'make' && $('#pn')) { $('#pn').value = make.name; $('#pv').value = make.number; $('#ps').value = make.summary; $('#from').value = make.id; } }); }
}
function go(to) { // The pill moves at once; the page follows when the old one is fully under.
  if (to === tab) return;
  const swap = () => { fill(); paint(); scrollTo(0, 0); }; tab = to; paint();
  if (!moving() || !water.ready()) return swap();
  if (busy) return;
  busy = true; const page = $('#page'); page.className = 'page sink';
  water.sink(() => { busy = false; swap(); page.className = 'page lift'; water.rise(() => { page.className = 'page'; }); });
}
let shape = '';
async function refresh() {
  const next = await attempt(() => call('state')); if (!next) return; S = next;
  const now = JSON.stringify([S.installs.map((m) => [m.id, m.name, m.mods, m.played, m.memory]), S.settings.selected]), changed = now !== shape; shape = now;
  if (changed && !busy) { if (tab === 'installs' || (tab === 'play' && !!$('#dial') !== !!S.installs.length) || (tab === 'make' && !!$('#from') !== !!S.installs.length)) fill(); else if (tab === 'make') loadMake(make.id); }
  if (box?.live) box.live(); paint();
}

/* ---------- Windows over the page ---------- */
const head = (t) => `<div class="line between" style="padding-bottom:18px;flex-wrap:nowrap"><h2 id="vt" style="font-size:28px;overflow-wrap:anywhere;min-width:0">${esc(t)}</h2>${X}</div>`;
function show(b) { if ($('#veil').hidden) back = document.activeElement; box = b; $('#veil').hidden = false; if (b.drop) $('#box').dataset.drop = b.drop; else delete $('#box').dataset.drop; $('#box').innerHTML = b.html(); $('#box').scrollTop = 0; $('[data-act=shut]', $('#box')).focus(); }
function redraw() { if (!box) return; const y = $('#box').scrollTop, w = $('.well')?.scrollTop, act = document.activeElement?.dataset; const sel = act?.act && `[data-act="${act.act}"]${act.v ? `[data-v="${CSS.escape(act.v)}"]` : ''}`; $('#box').innerHTML = box.html(); $('#box').scrollTop = y; if (w && $('.well')) $('.well').scrollTop = w; if (sel) $(sel, $('#box'))?.focus(); }
const shut = () => { box = null; $('#veil').hidden = true; back?.isConnected && back.focus(); };

function newInstall() {
  const f = { kind: 'new', name: '', type: 'release', list: null, mc: null, loader: 'fabric', builds: null, build: '', run: 0 };
  const builds = async () => { const run = ++f.run; f.builds = null; f.build = ''; if (f.loader !== 'vanilla' && f.mc) { const r = await call('loaderVersions', f.loader, f.mc).catch((e) => ({ error: e.message })); if (run !== f.run) return; f.builds = r; } if (box === f) redraw(); };
  f.pick = (k, v) => { if (k === 'name') { f.name = v; return; } f[k] = v; if (k === 'type') f.mc = f.list?.list.find((x) => x.type === v)?.id; if (k !== 'build') builds(); if (k !== 'build') redraw(); };
  f.html = () => {
    const none = Array.isArray(f.builds) && !f.builds.length;
    return `${head('New instance')}<div class="stack" style="gap:22px"><label class="label">Name<input class="field in" data-in="name" maxlength="60" placeholder="${f.mc ? `Minecraft ${esc(f.mc)}` : 'My instance'}" value="${esc(f.name)}"></label>
    <div class="stack"><div class="line between"><b>Minecraft version</b>${chips('n-type', [['release', 'Releases'], ['snapshot', 'Snapshots']], f.type)}</div><div class="well in">${f.error ? `<p class="empty">${esc(f.error)}</p>` : f.list ? f.list.list.filter((v) => v.type === f.type).map((v) => `<button data-act="n-mc" data-v="${esc(v.id)}" aria-pressed="${v.id === f.mc}"><span>${esc(v.id)}</span><span class="small">${new Date(v.date).toLocaleDateString()}</span></button>`).join('') : '<p class="empty">Getting the list</p>'}</div></div>
    <div class="stack"><b>Mod loader</b>${chips('n-loader', Object.entries(LOADERS), f.loader)}<p class="muted">${f.loader === 'vanilla' ? 'Plain Minecraft, no mods.' : none ? `${LOADERS[f.loader]} isn't out for ${esc(f.mc)} yet.` : f.builds?.error ? esc(f.builds.error) : f.builds ? '' : 'Checking which builds exist'}</p>${f.loader !== 'vanilla' && f.builds?.length ? `<select class="field in" data-in="build" aria-label="Loader build"><option value="">${f.builds.some((b) => b.stable) ? 'Newest stable build' : 'Newest build (test version)'}</option>${f.builds.slice(0, 60).map((b) => `<option ${b.version === f.build ? 'selected' : ''} value="${esc(b.version)}">${esc(b.version)}${b.stable ? '' : ' (test build)'}</option>`).join('')}</select>` : ''}</div>
    <div><button class="btn main" data-act="n-go" ${!f.mc || none || f.saving ? 'disabled' : ''}>Create</button></div></div>`;
  };
  f.go = async () => { f.saving = true; redraw(); const m = await attempt(() => call('create', { name: f.name || `Minecraft ${f.mc}`, mc: f.mc, loader: f.loader, loaderVersion: f.build || null })); f.saving = false; if (!m) return redraw(); shut(); await refresh();  toast(m.loader === 'vanilla' ? `${m.name} is ready.` : `${m.name} is ready. Add mods from Get mods.`); };
  show(f); call('versions').then((r) => { f.list = r; f.mc = r.latest.release; if (box === f) redraw(); builds(); }, (e) => { f.error = e.message; if (box === f) redraw(); });
}

// Which instance should this go in? Shows the version each one would get. `it` is { title, project } or { title, files }.
function choose(it) {
  const f = { kind: 'choose', fits: null, busy: new Set() }, load = async () => { if (!it.project) return; const r = await attempt(() => call('fits', it.project)); if (r) { f.fits = new Map(r.map((x) => [x.id, x])); if (box === f) redraw(); } };
  f.live = load;
  f.html = () => {
    const rows = [...S.installs].sort((a, b) => (b.id === find.target) - (a.id === find.target)).map((m) => {
      const x = it.project ? f.fits?.get(m.id) : { state: 'ok' }, wait = f.busy.has(m.id);
      const note = !x ? 'Checking' : x.state === 'ok' ? (x.number ? `Gets version ${x.number}` : '') : x.state === 'have' ? `Has version ${x.number || 'unknown'}` : x.state === 'loader' ? 'Has no mod loader' : 'No version fits this instance yet';
      return `<div class="item">${pic(m.pack?.icon, m.name)}<div class="grow"><b>${esc(m.name)}</b><p class="muted small">${esc(about(m))}${note ? `. ${esc(note)}` : ''}</p></div><button class="btn ${x?.state === 'have' ? 'in' : 'upbtn'}" style="min-width:104px" data-act="c-add" data-v="${m.id}" ${x?.state !== 'ok' || wait ? 'disabled' : ''} ${['none', 'loader'].includes(x?.state) ? 'hidden' : ''}>${wait ? 'Adding' : x?.state === 'have' ? 'Added' : 'Add'}</button></div>`;
    }).join('');
    return `${head(`Add ${it.title}`)}${rows || '<p class="empty">You have no instances yet.</p>'}<div class="line" style="padding-top:20px"><button class="btn upbtn" data-act="new">New instance</button></div>`;
  };
  f.add = async (id) => { f.busy.add(id); redraw(); it.project ? await addTo(id, it) : await dropOn(id, it.files); f.busy.delete(id); if (it.files) { if (box === f) shut(); } else await load(); };
  show(f); load();
}
async function addTo(id, it) {
  const m = byId(id), r = await attempt(() => call('add', id, it.project, it.title)); if (!r) return;
  const x = r.added.length - 1; toast(`${it.title} added to ${m.name}${x > 0 ? `, with ${count(x, 'other')} it needs` : ''}.`); r.notes.forEach((n) => toast(n, true));
}
function told(r, m) {
  const same = r.added.filter((a) => !a.swapped), swapped = r.added.filter((a) => a.swapped);
  if (same.length) toast(`${same.length === 1 ? same[0].title : count(same.length, 'file')} added to ${m.name}.`);
  if (swapped.length) toast(`${swapped.map((a) => a.title).join(', ')} ${swapped.length === 1 ? 'was' : 'were'} made for another version, so ${m.name} got the one that fits.`);
  r.added.flatMap((a) => a.notes || []).concat(r.problems).slice(0, 4).forEach((n) => toast(n, true));
}
const dropOn = async (id, files) => { const m = byId(id), r = await attempt(() => call('drop', id, files)); if (r) told(r, m); };

function manage(id) {
  const f = { kind: 'manage', id, drop: id, view: 'things', files: null, updates: null, sure: false };
  const load = async () => { const r = await attempt(() => call('files', id)); if (r) { f.files = r; if (box === f) redraw(); } };
  f.live = () => { if (byId(id)) load(); else shut(); };
  f.html = () => {
    const m = byId(id), j = working((k) => k === `content:${id}`), locked = S.playing.includes(id); if (!m) return head('Gone');
    const things = () => `${f.updates?.length ? `<div class="line between" style="padding-bottom:12px"><span>${count(f.updates.length, 'update')} ready</span><button class="btn main" data-act="m-update" ${j ? 'disabled' : ''}>${j ? 'Updating' : 'Update all'}</button></div>` : ''}<div class="line"><button class="btn upbtn" data-act="m-add">Add more</button><button class="btn upbtn" data-act="m-check" ${f.checking || j ? 'disabled' : ''}>${f.checking ? 'Checking' : 'Check for updates'}</button><button class="btn upbtn" data-act="m-folder">Open folder</button></div>
      <div style="padding-top:12px">${!f.files ? '<p class="empty">Looking inside</p>' : f.files.map((x) => `<div class="item" draggable="true" data-move="${esc(x.file)}">${pic(x.icon, x.title)}<div class="grow"><b>${esc(x.title)}</b><p class="muted small">${esc(x.number || x.file.split('/')[1])}</p></div><div class="line" style="flex-wrap:nowrap">${sw('m-toggle', x.on, x.title, `data-v="${esc(x.file)}" ${locked ? 'disabled' : ''}`)}<button class="btn upbtn danger" data-act="m-remove" data-v="${esc(x.file)}" ${locked ? 'disabled' : ''}>Remove</button></div></div>`).join('') || '<p class="empty">Nothing added yet. Drop mods, resource packs or shaders here.</p>'}</div>`;
    const more = () => `<label class="label">Name<input class="field in" data-in="rename" maxlength="60" value="${esc(m.name)}"></label>
      <div class="set" style="margin-top:22px"><div><b>Version</b><div class="muted">${esc(about(m))}${m.loaderVersion ? ` ${esc(m.loaderVersion)}` : ''}</div></div></div>
      <div class="set"><div><b>Memory</b><div class="muted">${gb(m.memory)} of ${gb(S.memory.total)}</div></div><div class="line"><button class="round upbtn sign" data-act="mem" data-id="${id}" data-v="-1024" aria-label="Less memory">&minus;</button><button class="round upbtn sign" data-act="mem" data-id="${id}" data-v="1024" aria-label="More memory">+</button></div></div>
      <div class="set"><div><b>Make a copy</b><div class="muted">Try changes without touching this one.</div></div><button class="btn upbtn" data-act="m-copy">Copy</button></div>
      <div class="set"><div><b>Delete</b><div class="muted">Its mods and worlds go to the Recycle Bin.</div></div><button class="btn upbtn danger" data-act="m-delete" ${locked ? 'disabled' : ''}>${f.sure ? 'Yes, delete it' : 'Delete'}</button></div>`;
    return `${head(m.name)}${chips('m-view', [['things', 'Mods and packs'], ['more', 'Options']], f.view)}<div style="padding-top:22px">${f.view === 'things' ? things() : more()}</div>`;
  };
  show(f); load(); call('identify', id).then((n) => { if (n && box === f) load(); }, () => {});
}

let U = { status: 'off' };
const upText = () => ({ off: 'Updates work in the installed app.', idle: 'Checks by itself.', none: 'You have the newest one.', checking: 'Checking.', getting: `Downloading ${U.version}.`, ready: `Version ${U.version} is ready.`, failed: "Couldn't check just now." })[U.status];
const settings = () => show({ kind: 'settings', live: redraw, html: () => {
  const s = S.settings; return `${head('Settings')}
  <div class="set"><div><b>Color</b><div class="muted">Dark ones are brightened so they stay visible.</div></div><div class="line">${COLORS.map(([n, c]) => `<button class="round ${c === s.accent ? 'in' : 'upbtn'}" aria-pressed="${c === s.accent}" data-act="color" data-v="${c}" aria-label="${n}" title="${n}"><span class="dot" style="background:${c}"></span></button>`).join('')}<label class="pick upbtn"><input type="color" data-in="color" value="${s.accent}">Any color</label></div></div>
  <div class="set"><div><b>Animations</b><div class="muted">Off means everything changes instantly.</div></div><div class="line">${sw('flip', s.motion, 'Animations', 'data-v="motion"')}</div></div>
  <div class="set"><div class="grow"><b>Start games with</b><div class="muted">${s.playWith === 'official' ? 'The official launcher, using the account you already have there.' : 'Tidepool, using your Microsoft sign-in.'}</div></div>${chips('with', [['official', 'Minecraft Launcher'], ['direct', 'Tidepool']], s.playWith)}</div>
  ${s.playWith === 'direct' ? `<div class="set"><div><b>Minimize while playing</b><div class="muted">Comes back when you close the game.</div></div><div class="line">${sw('flip', s.hideOnPlay, 'Minimize while playing', 'data-v="hideOnPlay"')}</div></div>` : ''}
  <div class="set"><div><b>Tidepool ${esc(U.now || '')}</b><div class="muted">${esc(upText())}</div></div>${U.status === 'ready' ? '<button class="btn main" data-act="up-go">Restart to update</button>' : `<button class="btn upbtn" data-act="up-check" ${['off', 'checking', 'getting'].includes(U.status) ? 'disabled' : ''}>Check for updates</button>`}</div>`; } });

const accountBox = () => { const f = { kind: 'account', live: redraw, wait: false, html: () => {
  if (S.account) return `${head(S.account.name)}<p class="muted" style="padding-bottom:20px">Signed in with Microsoft. Your sign-in is kept encrypted on this computer.</p><button class="btn upbtn danger" data-act="out">Sign out</button>`;
  return `${head('Account')}<div class="stack"><p>You don't need to sign in here. Tidepool can start games through the official Minecraft Launcher, which already knows your account.</p><p class="muted">To skip that launcher, Microsoft has to approve this app first:</p>
  <ol class="steps muted"><li>Register an app. Choose Personal Microsoft accounts only. Under Authentication, add the mobile and desktop address http://localhost and turn on Allow public client flows.</li><li>Paste its app ID below.</li><li>Ask for that ID to be approved for Minecraft. The answer can take days or weeks.</li><li>Sign in.</li></ol>
  <div class="line"><button class="btn upbtn" data-act="link" data-v="register">Register an app</button><button class="btn upbtn" data-act="link" data-v="approve">Ask for approval</button></div>
  <label class="label">Microsoft app ID<input class="field in" data-in="client" value="${esc(S.settings.clientId)}" placeholder="00000000-0000-0000-0000-000000000000" spellcheck="false"></label><div><button class="btn main" data-act="in" ${S.settings.clientId && !f.wait ? '' : 'disabled'}>${f.wait ? 'Finish in your browser' : 'Sign in with Microsoft'}</button></div></div>`; } }; show(f); };

const details = (h) => show({ kind: 'details', html: () => `${head(h.title)}<div class="stack"><div class="line" style="flex-wrap:nowrap">${pic(h.icon, h.title)}<p class="grow">${esc(h.about)}</p></div><p class="muted">${h.downloads.toLocaleString()} downloads. Made by ${esc(h.author)}.</p><div><button class="btn upbtn" data-act="page" data-v="${esc(h.id)}">Read more on Modrinth</button> ${isPack() ? '' : `<button class="btn main" data-act="get" data-v="${esc(h.id)}">Add to an instance</button>`}</div></div>` });

/* ---------- What the buttons do ---------- */
const set = async (k, v) => { await attempt(() => call('set', k, v)); await refresh(); if (box) redraw(); };
const play = (id) => attempt(async () => {
  if (S.settings.playWith === 'direct' && !S.account) return accountBox();
  if (S.settings.playWith === 'official' && !S.official) { toast('Open the official Minecraft Launcher once and sign in, then try again.', true); return call('openLink', 'official'); }
  const r = await call('play', id); if (r.via === 'official') toast('The Minecraft Launcher is opening. Press Play there.');
});
const toGet = (id) => { find.target = id; find.category = ''; if (isPack()) find.type = 'mod'; find.state = 'idle'; shut(); if (tab === 'get') { fill(); paint(); } else go('get'); };
const ACTS = {
  new: newInstall, settings, account: accountBox, shut, manage: (b) => manage(b.dataset.id || current().id),
  play: async (b) => { const id = b.dataset.id || current().id; if (b.dataset.id) { await call('set', 'selected', id); await refresh(); go('play'); } play(id); },
  pick: (b) => set('selected', b.dataset.id),
  mem: async (b) => { const m = byId(b.dataset.id) || current(), v = Math.max(1024, Math.min(Math.floor(S.memory.total / 512) * 512, m.memory + +b.dataset.v)); if (v === m.memory) return; m.memory = v; paint(); await attempt(() => call('setMemory', m.id, v)); },
  'open-pack': async () => { const m = await attempt(() => call('openPack')); if (m) toast(`${m.name} is ready.`); },
  kind: (b) => { find.type = b.dataset.v; find.category = ''; $('#kinds').innerHTML = chips('kind', Object.entries(KINDS), find.type); search(); }, again: () => search(), next: () => search(true),
  shelf: (b) => { find.category = b.dataset.v; paintGet(); search(); scrollTo({ top: 0, behavior: moving() ? 'smooth' : 'auto' }); }, 'c-add': (b) => box.add(b.dataset.v), more: (b) => details(find.known.get(b.dataset.v)), page: (b) => attempt(() => call('openLink', 'project', b.dataset.v)), link: (b) => attempt(() => call('openLink', b.dataset.v)),
  get: async (b) => { const h = find.known.get(b.dataset.v); if (!isPack()) return choose({ title: h.title, project: h.id }); const r = await attempt(() => call('addPack', h.id, h.title, h.icon)); if (r) toast(`${r.name} is ready to play.`); },
  'n-type': (b) => box.pick('type', b.dataset.v), 'n-mc': (b) => box.pick('mc', b.dataset.v), 'n-loader': (b) => box.pick('loader', b.dataset.v), 'n-go': () => box.go(),
  'm-view': (b) => { box.view = b.dataset.v; box.sure = false; redraw(); }, 'm-add': () => toGet(box.id), 'm-folder': () => attempt(() => call('openFolder', box.id)),
  'm-toggle': (b) => attempt(() => call('toggle', box.id, b.dataset.v, b.getAttribute('aria-checked') === 'true')), 'm-remove': (b) => attempt(() => call('remove', box.id, b.dataset.v)),
  'm-check': async () => { const f = box; f.checking = true; redraw(); const r = await attempt(() => call('findUpdates', f.id)); f.checking = false; if (r) { f.updates = r; if (!r.length) toast('Everything is up to date.'); } if (box === f) redraw(); },
  'm-update': async () => { const f = box, list = f.updates; const p = attempt(() => call('update', f.id, list)); await p; f.updates = null; if (box === f) redraw(); },
  'm-copy': async () => { const id = box.id; shut(); const m = await attempt(() => call('duplicate', id)); if (m) toast(`${m.name} is ready.`); },
  'm-delete': async () => { if (!box.sure) { box.sure = true; return redraw(); } const id = box.id; shut(); await attempt(() => call('deleteInstall', id)); },
  'up-go': () => call('applyUpdate'), 'up-check': () => call('checkUpdate'),
  color: (b) => set('accent', b.dataset.v), flip: (b) => set(b.dataset.v, !S.settings[b.dataset.v]), with: (b) => set('playWith', b.dataset.v),
  in: async () => { const f = box; f.wait = true; redraw(); const r = await attempt(() => call('signIn')); f.wait = false; if (r) { toast(`Signed in as ${r.name}.`); if (box === f) shut(); } else if (box === f) redraw(); }, out: async () => { await attempt(() => call('signOut')); shut(); },
  'more-mods': () => toGet(make.id),
  'pack-file': (b) => { const v = b.dataset.v; make.skip.has(v) ? make.skip.delete(v) : make.skip.add(v); }, 'pack-extra': (b) => { const v = b.dataset.v; make.include.has(v) ? make.include.delete(v) : make.include.add(v); },
  'save-pack': async () => { const r = await attempt(() => call('savePack', make.id, { name: make.name, number: make.number, summary: make.summary, skip: [...make.skip], include: [...(make.include || [])] })); if (r) toast(`Pack saved.${r.packed ? ` ${count(r.packed, 'file')} not on Modrinth went inside it. Check you're allowed to share ${r.packed === 1 ? 'it' : 'them'}.` : ''}`); },
};
addEventListener('click', (e) => {
  if (e.target.id === 'veil') return shut();
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.tab) return go(b.dataset.tab);
  if (b.getAttribute('role') === 'switch') { const on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', on); const w = b.previousElementSibling; if (w) w.textContent = on ? 'On' : 'Off'; }
  attempt(async () => ACTS[b.dataset.act]?.(b));
});
addEventListener('input', (e) => {
  const t = e.target, k = t.dataset.in;
  if (t.id === 'q') { find.query = t.value; clearTimeout(clock); clock = setTimeout(search, 350); }
  if (t.id === 'pn') make.name = t.value; if (t.id === 'pv') make.number = t.value; if (t.id === 'ps') make.summary = t.value;
  if (k === 'name') box.pick('name', t.value);
});
addEventListener('change', (e) => {
  const t = e.target, k = t.dataset.in;
  if (t.id === 'target') { find.target = t.value || null; t.blur(); search(); } if (t.id === 'cat') { find.category = t.value; t.blur(); search(); } if (t.id === 'sort') { find.sort = t.value; search(); }
  if (t.id === 'from') { make.id = null; $('#inside').innerHTML = ''; const id = t.value; loadMake(id).then(() => { $('#pn').value = make.name; $('#pv').value = make.number; $('#ps').value = make.summary; }); }
  if (k === 'build') box.pick('build', t.value); if (k === 'color') set('accent', t.value);
  if (k === 'rename') attempt(() => call('rename', box.id, t.value)); if (k === 'client') set('clientId', t.value.trim());
});
addEventListener('keydown', (e) => {
  if ($('#veil').hidden) return; if (e.key === 'Escape') return shut();
  if (e.key === 'Tab') { const all = $$('button:not(:disabled),input,select', $('#box')), a = all[0], z = all[all.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
});
/* ---------- Drag and drop ---------- */
// While something is being dragged, every instance rises at the bottom of the window as a place to drop it.
let held = null, over = null;
function lift(what) {
  if (held) return; held = what; document.body.classList.add('dragging');
  $('#dock').innerHTML = `<b>${S.installs.length ? 'Drop it on an instance' : 'Make an instance first'}</b><div class="line docks">${S.installs.map((m) => `<div class="spot upbtn" data-drop="${m.id}"><b class="clip">${esc(m.name)}</b><span class="muted small clip">${esc(m.mc)} ${m.loader === 'vanilla' ? '' : LOADERS[m.loader]}</span></div>`).join('')}</div>`; $('#dock').hidden = false;
}
function letGo() { held = null; aim(null); document.body.classList.remove('dragging'); $('#dock').hidden = true; }
function aim(el) { if (el === over) return; over?.classList.remove('aimed'); over = el; el?.classList.add('aimed'); }
addEventListener('dragstart', (e) => {
  const el = e.target.closest?.('[data-carry],[data-move]'); if (!el) return e.preventDefault();
  e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', ''); const p = $('.pic', el); if (p) e.dataTransfer.setDragImage(p, 30, 30);
  const what = el.dataset.carry ? { project: el.dataset.carry, title: find.known.get(el.dataset.carry).title } : { from: box.id, file: el.dataset.move };
  setTimeout(() => lift(what)); // changing the page during dragstart cancels the drag
});
addEventListener('dragenter', (e) => { if (!held && e.dataTransfer.types.includes('Files')) lift({ files: true }); });
addEventListener('dragover', (e) => {
  if (!held) return; const el = e.target.closest?.('[data-drop]'); aim(el); if (el || held.files) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget && held?.files) letGo(); });
addEventListener('dragend', letGo);
addEventListener('drop', (e) => {
  e.preventDefault(); const what = held, id = e.target.closest?.('[data-drop]')?.dataset.drop, files = [...e.dataTransfer.files].map((f) => window.launcher.pathOf(f)).filter(Boolean); letGo(); if (!what) return;
  if (!what.files) { if (!id) return; if (what.project) return addTo(id, what); if (id === what.from) return; return attempt(async () => told(await call('copyTo', what.from, what.file, id), byId(id))); }
  const packs = files.filter((f) => /\.mrpack$/i.test(f)), rest = files.filter((f) => !/\.mrpack$/i.test(f));
  packs.forEach((f) => attempt(async () => { const m = await call('importPack', f); toast(`${m.name} is ready.`); }));
  if (rest.length) id ? dropOn(id, rest) : choose({ title: rest.length === 1 ? rest[0].split(/[\\/]/).pop() : count(rest.length, 'file'), files: rest });
});
reduced.addEventListener('change', paint);
window.launcher.on((name, data) => {
  if (name === 'changed') return refresh();
  if (name === 'update') { U = { ...U, ...data }; paint(); if (box?.kind === 'settings') redraw(); return; }
  if (name === 'crashed') return toast(`${data.name} closed with a problem. Its folder has a logs folder with the details.`, true);
  if (name === 'job') { S.jobs = S.jobs.filter((j) => j.id !== data.id); if (!data.over) S.jobs.push(data); paint(); }
});
(async () => { U = await call('updateState').catch(() => U); await refresh(); pill.canvas($('.rings')); pill.svg($('.drop')); fill(); paint(); })();
