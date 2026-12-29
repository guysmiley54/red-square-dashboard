/* sales.html against sales-explorer-test.html, on the same rows, through the real SQL.
   ROWS=<json array of SalesFeed rows> NODE_FROM=<folder with node_modules>/x.js node tests/test-sales-page.mjs */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert';
const need = createRequire(process.env.NODE_FROM), { JSDOM } = need('jsdom'), { PGlite } = need('@electric-sql/pglite');
const root = new URL('..', import.meta.url).pathname, rd = f => fs.readFileSync(root + f, 'utf8');
const NOW = '2026-12-28T14:00:00+11:00', U = '00000000-0000-0000-0000-000000000001', KEY = 'sb-avnxhtuopruolpwzmgdl-auth-token';
const rows = JSON.parse(fs.readFileSync(process.env.ROWS)).filter(r => r[1] >= '2026-10-31' && r[1] <= '2026-12-28');
const V = { 'Red Square Cambridge': 1, 'Luma Kitchen': 2, 'Red Square Glenorchy': 3 };
const setup = rd('tests/test-sales-sql.mjs').match(/await db\.exec\(`create role anon[\s\S]*?insert into app_users/)[0].replace('await db.exec(`', '').replace(/insert into app_users$/, '');
const db = new PGlite(); await db.exec(setup); await db.exec(rd('supabase/sales-page.sql')); await db.exec(`insert into app_users values ('${U}','Own','owner')`);
const q = v => v === '' || v == null ? '' : '"' + String(v).replace(/"/g, '""') + '"';
await db.query(`copy sales_lines(ts,trade_date,venue_id,category,department,item,qty,sales) from '/dev/blob' with (format csv)`, [], { blob: new Blob([rows.filter(r => (r[5] || '').trim()).map(r => [r[0], r[1], V[r[2]], q(r[3]), q(r[4]), q(r[5]), r[6] || 0, r[7] || 0].join(',')).join('\n')]) });
const OV = [['kind', 'from', 'group', 'type', 'service'], ['department', 'Coffee / Tea', 'Coffee & Tea', 'Beverage', ''], ['department', 'D/H Modifier', 'Modifiers', '', ''], ['item', 'Chips', 'Kitchen requests', '', '']], IM = [['item_from', 'maps_to'], ['Almond milk', 'Almond Milk']];
for (const o of OV.slice(1)) await db.query('insert into sales_overrides values ((select count(*) from sales_overrides),$1,$2,$3,$4,$5)', o.map(x => x || null)); await db.query('insert into item_map values ($1,$2)', IM[1]);
const csv = t => t.map(r => r.map(q).join(',')).join('\n');
const SH = csv([['date', 'venue', 'kind', 'area', 'employee', 'start', 'end', 'hours', 'cost', 'costed', 'rate'], ['2026-12-28', 'Red Square Cambridge', 'shift', 'FOH', 'Pat', '08:00', '14:00', '6', '180', 'final', '']]);
const HEAD = 'timestamp,date,venue,category,department,item,qty,sales'.split(',');
let net = [], down = false, me = { owner: true };
const sheet = async u => { net.push(u); if (down) throw new Error('offline'); const p = new URL(u).searchParams, tab = p.get('sheet'); let t;
  if (tab === 'SalesFeed') { const sp = [...p.get('tq').matchAll(/B (>=|=) date '([\d-]+)'(?: and B <= date '([\d-]+)')?/g)].map(m => [m[2], m[3] || m[2]]); t = csv([HEAD, ...rows.filter(r => sp.some(s => r[1] >= s[0] && r[1] <= s[1]))]); }
  else t = { Overrides: csv(OV), ItemMap: csv(IM), DeputyShifts: SH }[tab]; return { ok: true, status: 200, text: async () => t }; };
const calls = [], sizes = []; let failOne = false;
const rpc = async (n, a) => { calls.push(n); if (a && a.p_days) { sizes.push(a.p_days.length); if (failOne) { failOne = false; return { data: null, error: { message: 'timeout' } }; } } if (down) return { data: null, error: { message: 'offline' } }; if (n === 'log_view') return {};
  await db.exec(`set test.uid='${U}'; set role authenticated`);
  try { const r = n === 'sales_start' ? await db.query('select sales_start() x') : await db.query('select sales_days($1::date[]) x', ['{' + a.p_days.join(',') + '}']); return { data: r.rows[0].x }; } catch (e) { return { data: null, error: e }; } finally { await db.exec('reset role'); } };
let chain = Promise.resolve(); const serial = (...a) => chain = chain.then(() => rpc(...a));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(file, { store = {}, session = null, lib = true, now = NOW } = {}) {
  let cb; const errs = []; const cookie = {};
  const d = new JSDOM(rd(file), { url: 'https://x.test/' + file, runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(w) {
    const R = w.Date, off = new Date(now) - Date.now(); w.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } };
    w.fetch = sheet; w.TextEncoder = TextEncoder; for (const k in store) w.localStorage.setItem(k, store[k]);
    w.addEventListener('error', e => errs.push(e.message)); w.setInterval = (f, ms) => { (w.__t ||= []).push([f, ms]); return 1; };
    w.supabase = { createClient: () => ({ rpc: serial, auth: { onAuthStateChange: f => { cb = f; setTimeout(() => f('INITIAL_SESSION', session && { user: { id: session } }), 0); }, signOut: async () => { cb('SIGNED_OUT', null); }, signInWithPassword: async c => { if (c.password !== 'ok') return { error: { status: 400 } }; w.localStorage.setItem(KEY, '{}'); cb('SIGNED_IN', { user: { id: U } }); return {}; } } }) };
    const ap = w.Element.prototype.append; w.Element.prototype.append = function (...n) { for (const x of n) if (x.src && /supabase/.test(x.src)) { w.__lib = x; assert(x.integrity); if (lib) setTimeout(() => x.onload(), 0); return; } return ap.apply(this, n); };
  } }); const w = d.window; return { w, errs, app: () => w.document.getElementById('app'), text: () => w.document.getElementById('app').textContent, emit: (...a) => cb(...a), close: () => w.close() };
}
async function settle(p, f, ms = 60000) { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('never settled: ' + p.text().slice(0, 200) + p.errs); await wait(15); } await wait(30); }
const drawn = p => () => /Products \(/.test(p.text()) && p.app().style.opacity !== '0.45' && !p.w.eval('UPDATING');
const clean = h => h.replace(/ data-[a-z]+="\d{13}"/g, '');
const tok = { [KEY]: JSON.stringify({ user: { id: U }, refresh_token: 'r' }) };

// 1. Same rows, same answers, on every view
const a = await open('sales-explorer-test.html'), b = await open('sales.html', { store: tok, session: U }); await settle(a, drawn(a)); await settle(b, drawn(b));
let views = 0, total = new Set();
for (const per of ['day', 'week', 'month']) for (const off of [0, -1]) for (const ven of ['', 'Luma Kitchen', 'Red Square Glenorchy']) for (const lab of [false, true]) {
  for (const p of [a, b]) { p.w.eval(`setPeriod('${per}');setOffset(${off});F.venues=${ven ? `['${ven}']` : '[]'};F.labour=${lab};render()`); }
  await settle(a, drawn(a)); await settle(b, drawn(b)); const x = clean(a.app().innerHTML), y = clean(b.app().innerHTML);
  if (x !== y) { let i = 0; while (x[i] === y[i]) i++; assert.fail(`${per} ${off} ${ven} ${lab}\nold ${x.slice(i - 80, i + 160)}\nnew ${y.slice(i - 80, i + 160)}`); }
  total.add(x); views++;
}
assert(total.size > 15, 'views really differ'); assert.deepEqual([...a.errs, ...b.errs], []);
console.log(views, 'views identical,', total.size, 'distinct');

// 2. Only labour touches the Sheet
net = []; const c = await open('sales.html', { store: tok, session: U }); await settle(c, drawn(c)); assert(net.length && net.every(u => /DeputyShifts/.test(u))); assert(calls.includes('log_view'));
const kept = { ...tok, 'se-snap-v1-db': c.w.localStorage.getItem('se-snap-v1-db') }; assert(kept['se-snap-v1-db']);
// 3. Instant open from the kept copy before the sign-in code arrives; another person's copy is never used
const i1 = await open('sales.html', { store: kept, lib: false }); await settle(i1, () => /Products \(/.test(i1.text())); 
const i2 = await open('sales.html', { store: { ...kept, [KEY]: JSON.stringify({ user: { id: 'other' }, refresh_token: 'r' }) }, lib: false }); await wait(300); assert(!/Products \(/.test(i2.text()));
const i3 = await open('sales.html', { store: { 'se-snap-v1-db': kept['se-snap-v1-db'] } }); await settle(i3, () => i3.w.document.getElementById('signin')); assert.equal(i3.w.localStorage.getItem('se-snap-v1-db'), null, 'signed out wipes the copy');
// 4. No reception: figures stay, marked not updated
down = true; const o = await open('sales.html', { store: kept, session: null }); await wait(500); assert(/Products \(/.test(o.text())); assert(/couldn/.test(o.w.document.getElementById('bld').textContent)); assert(o.w.localStorage.getItem('se-snap-v1-db'));
const o2 = await open('sales.html', { store: tok, session: U }); await settle(o2, () => /Couldn't load/.test(o2.text())); down = false; o2.w.eval('load(true)'); await settle(o2, drawn(o2));
// 4b. Long spans go in pieces, and one failed piece means no figures rather than short ones
assert(Math.max(...sizes) <= 14); o2.w.eval("setPeriod('month')"); await settle(o2, drawn(o2)); failOne = true; o2.w.eval('DAYS={};render()'); await settle(o2, () => /Couldn't load/.test(o2.text())); o2.w.eval('render()'); await settle(o2, drawn(o2));
// 5. Wrong password, then right; shared device keeps nothing and times out
const s = await open('sales.html'); const form = async (pw, sh) => { await settle(s, () => s.w.document.getElementById('signin') && !s.w.document.querySelector('#signin button').disabled); const f = s.w.document.getElementById('signin'); f.elements.email.value = 'a@b.c'; f.elements.pw.value = pw; f.elements.shared.checked = sh; f.dispatchEvent(new s.w.Event('submit', { cancelable: true })); };
await form('no', true); await settle(s, () => /don't match/.test(s.text())); await form('ok', true); await settle(s, drawn(s)); assert.equal(s.w.localStorage.getItem('se-snap-v1-db'), null);
s.w.eval('checkIdle()'); assert(/Products \(/.test(s.text())); s.w.localStorage.setItem('bg-seen', String(s.w.Date.now() - 16 * 60000)); s.w.eval('checkIdle()'); await settle(s, () => s.w.document.getElementById('signin')); assert(!/\$\d/.test(s.w.document.body.textContent.replace(/<script[\s\S]*/, '').split('Build marker')[0])); assert.equal(s.w.eval('ROWS.length'), 0); assert.equal(s.w.localStorage.getItem(KEY), null);
// 6. One-venue login: one venue, no wages, Sheet never touched
await db.exec(`update app_users set role='staff'; insert into user_venues values ('${U}',2)`); net = []; const v = await open('sales.html', { store: tok, session: U }); await settle(v, drawn(v));
assert.equal(net.length, 0); assert.equal(v.w.eval('VENUES.join()'), 'Luma Kitchen'); assert(v.w.eval('ROWS.length>0&&ROWS.every(r=>r.venue==="Luma Kitchen")')); assert.equal(v.w.eval('SHIFTS.length'), 0); assert(!/Glenorchy|Cambridge/.test(v.text() + v.w.document.getElementById('filters').textContent));
await db.exec('delete from user_venues'); const z = await open('sales.html', { store: tok, session: U }); await settle(z, () => /isn't set up/.test(z.text()));
for (const p of [b, c, i1, i3, o, o2, s, v, z]) assert.deepEqual(p.errs, []);
console.log('sales page: all checks pass'); process.exit(0);
