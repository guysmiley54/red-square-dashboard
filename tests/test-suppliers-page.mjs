/* suppliers.html against supplier-explorer.html, on the same tabs, through the real copy script and SQL.
   NODE_FROM=<folder with node_modules>/x.js [REAL=<json of real tabs>] node tests/test-suppliers-page.mjs
   Made-up rows by default. REAL: {Invoices, InvoiceLines, SupplierConfig, ProductMerge, ManualPurchases, Sales, StaffInvoices,
   FixedCosts, WeeklyCambridge, WeeklyGlenorchy, DeputyShifts: [[text]] heading first, Daily: [[date, venue, sales]]}. */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert'; import crypto from 'crypto';
const need = createRequire(process.env.NODE_FROM), { JSDOM } = need('jsdom'), { PGlite } = need('@electric-sql/pglite'), vm = need('node:vm');
const root = new URL('..', import.meta.url).pathname, rd = f => fs.readFileSync(root + f, 'utf8');
const U = '00000000-0000-0000-0000-000000000001', M = U.slice(0, -1) + 2, KEY = 'sb-avnxhtuopruolpwzmgdl-auth-token';
const C = 'Red Square Cambridge', L = 'Luma Kitchen', G = 'Red Square Glenorchy', V = { [C]: 1, [L]: 2, [G]: 3 };
const real = process.env.REAL && JSON.parse(fs.readFileSync(process.env.REAL, 'utf8')), NOW = real ? '2027-01-02T15:30:00+11:00' : '2026-12-20T15:30:00+11:00';
const S = real || (() => { const inv = [['scanned', 'venue', 'supplier', 'invoice_number', 'invoice_date', 'subtotal', 'gst', 'freight', 'total', 'category', 'type', 'status', 'source', 'pdf_url', 'cdl', 'order_ref']], lin = [['invoice_number', 'supplier', 'venue', 'item_code', 'description', 'qty', 'unit', 'unit_price', 'line_total']];
  const sup = [['PFD Food Services', 'Food'], ['Bega, "Dairy" & Drinks', 'Food'], ['Elders Real Estate', 'Rent'], ['Asahi', 'Beverage']], day = n => new Date(Date.UTC(2026, 9, 1 + n)).toISOString().slice(0, 10);
  for (let n = 0; n < 80; n++) { const [s, cat] = sup[n % 4], v = [C, L, G][n % 3], no = (n % 7 ? 'INV' : '00') + (1000 + n), q = 1 + n % 5, p = 10 + n % 9 + 0.55, t = +(q * p).toFixed(2), cr = n % 19 === 5;
    inv.push([`${day(n).split('-').reverse().join('/')} 09:0${n % 10}:00`, v, s, no, n === 33 ? '4/11/26' : n === 41 ? '' : day(n), String(cr ? -t : t), cat === 'Food' ? '0' : String(+(t / 10).toFixed(2)), '0', String(cr ? -t : +(cat === 'Food' ? t : t * 1.1).toFixed(2)), cat, cr ? 'credit_note' : n % 23 === 7 ? 'superseded' : 'invoice', n % 11 ? 'OK' : 'CHECK', 'email: <a@b.c> / x.pdf', n % 2 ? 'https://drive.google.com/file/d/x' + n + '/view' : '', '0', '']);
    lin.push([no, s, v, n % 6 ? 'C' + (n % 8) : '', `Thing ${n % 8}, "large"`, String(cr ? -q : q), 'ea', String(p), String(cr ? -t : t)]); }
  const wk = n => new Date(Date.UTC(2026, 5, 7 + 7 * n)).toISOString().slice(0, 10).split('-').reverse().join('/');
  return { Invoices: inv, InvoiceLines: lin, SupplierConfig: [['supplier', 'merge_into', 'group', 'active'], ['Elders Real Estate', '', 'Rent', ''], ['Asahi', '', '', '']], ProductMerge: [['supplier', 'match', 'into'], ['Asahi', 'Thing 1, "large"', 'Thing 3, "large"']],
    ManualPurchases: [['date', 'shop', 'venue', 'amount', 'entered_by', 'logged_at', 'category'], ['05/11/2026', 'Woolworths', G, '110', 'Steve', '05/11/2026 09:11:34']], Sales: [['Date', 'Venue', 'Sales', 'Wages'], ...[0, 1, 2, 3].flatMap(n => [[wk(n), C, '45,705.08', '13,348.72'], [wk(n), G, '40,000', '12,000']])],
    StaffInvoices: [['date', 'venue', 'supplier', 'amount'], ['05/10/2026', C, 'PFD', '25.1'], ['06/10/2026', G, 'Asahi', '99']], FixedCosts: [['name', 'group', 'venue', 'basis', 'amount', 'from', 'to', 'supplier_match', 'note'], ['Super', 'Wages', '', 'pct_wages', '11', '', '', '', ''], ['Deputy', 'Software', '', 'monthly', '700', '', '', '', 'x']],
    WeeklyCambridge: [['Timestamp', 'Week Ending', 'Total Gross Sales - Cafe', 'Wage cost Cafe', 'Total Gross Sales - Luma', 'Wage cost Luma', 'Notes'], ...[0, 1, 2, 3, 4, 5, 6, 7].map(n => ['x', wk(n), '45,705.08', '13,348.72', '9,000.00', '4,000.00', 'n'])], WeeklyGlenorchy: [['Timestamp', 'Week Ending', 'Total Gross Sales', 'Wage cost'], [], ...[0, 1, 2, 3, 4, 5].map(n => ['x', wk(n), '40,000.00', '12,000.00'])],
    DeputyShifts: [['date', 'venue', 'kind', 'area', 'employee', 'start', 'end', 'hours', 'cost', 'costed', 'rate'], ...Array.from({ length: 240 }, (_, n) => [day(n % 80), [C, L, G][n % 3], n % 50 === 9 ? 'leave' : 'shift', 'FOH', 'Person ' + (n % 9), '07:00', '15:00', '7.5', n % 9 === 2 ? '288.46' : n > 225 ? '0' : '240', n % 9 === 2 ? 'salary' : n > 225 ? 'pending' : 'final', n % 9 === 2 ? '37.9555' : ''])],
    Daily: Array.from({ length: 240 }, (_, n) => [day(Math.floor(n / 3)), [C, L, G][n % 3], 5000 + (n * 37) % 900 + 0.5]) }; })();

const db = new PGlite();
await db.exec(rd('tests/test-sales-sql.mjs').match(/await db\.exec\(`create role anon[\s\S]*?insert into app_users/)[0].replace('await db.exec(`', '').replace(/insert into app_users$/, ''));
await db.exec(`insert into app_users values ('${U}','Own','owner'),('${M}','Man','manager'); insert into user_venues values ('${M}',1); create role service_role bypassrls; grant usage on schema public to service_role; grant select on venues to service_role; alter table venues add unique (name)`);
for (const f of ['sales-page', 'shifts', 'invoices', 'suppliers-page', 'suppliers-page']) await db.exec(rd(`supabase/${f}.sql`));
const as = async (role, uid, q, p) => { await db.exec(`set test.uid='${uid}'; set role ${role}`); try { return (await db.query(q, p)).rows; } finally { await db.exec('reset role'); } };

/* The tabs go in the real way: through invoices-copy.gs and the sync functions. */
const pad = (r, n) => Array.from({ length: n }, (_, i) => r[i] ?? ''), num = s => Number(String(s).replace(/[$,]/g, ''));
const tab = name => S[name] && ({ getDataRange: () => { const n = Math.max(...S[name].map(r => r.length)), t = S[name].map(r => pad(r, n)); return { getDisplayValues: () => t, getValues: () => t.map(r => r.map(c => /^-?[\d,]*\.?\d+$/.test(c) ? num(c) : c)) }; } });
const WK = { '10e898xL_QX9THVnxE3UJPdIe5uY7qBvC6PJfdn4k6qQ': [345653728, 'WeeklyCambridge'], '1WQF6KzCH8JqV3q2ssr0RE8Qsn1fwF6lI6g0NAoMLWUo': [369747867, 'WeeklyGlenorchy'] };
const sent = [], props = {}, gs = { Logger: { log() {} }, SF: { SPREADSHEET_ID: 'sales' }, Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (a, t) => crypto.createHash('md5').update(t).digest(), base64Encode: b => b.toString('base64') },
  SpreadsheetApp: { openById: id => ({ getSheetByName: tab, getSheets: () => WK[id] ? [{ getSheetId: () => WK[id][0], ...tab(WK[id][1]) }] : [] }) }, sbProps_: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }), sbFetch_: (m, p, b) => { sent.push([p, JSON.parse(JSON.stringify(b))]); return null; } };
vm.createContext(gs); vm.runInContext(rd('apps-script/sales-feed/invoices-copy.gs'), gs); gs.pushInvoices(); gs.pushOpsTabs(); gs.pushWeeklyTabs();
for (const [p, b] of sent) { const k = Object.keys(b); await as('service_role', '', `select public.${p.slice(4)}(${k.map((n, i) => `${n} => $${i + 1}${n === 'p_name' ? '' : '::jsonb'}`)})`, k.map(n => n === 'p_name' ? b[n] : JSON.stringify(b[n]))); }
await as('service_role', '', 'select replace_shifts($1::jsonb)', [JSON.stringify(S.DeputyShifts.slice(1).filter(r => r[0]).map(r => ({ d: r[0], v: V[r[1]], k: r[2] || 'shift', a: r[3] || '', n: r[4], s: r[5] || '', e: r[6] || '', h: num(r[7]) || 0, c: num(r[8]) || 0, b: r[9] || 'pending', r: num(r[10]) ? String(num(r[10])) : '' })))]);
await db.query('insert into daily_venue_sales select (r->>0)::date, (r->>1)::smallint, (r->>2)::numeric from jsonb_array_elements($1::jsonb) r', [JSON.stringify(S.Daily.map(r => [r[0], V[r[1]], r[2]]))]);

/* Who gets what from the database. */
const head = async (u, f) => (await as('authenticated', u, `select ${f}() x`))[0].x;
assert.equal((await head(U, 'supplier_invoices')).split('\n').length, S.Invoices.filter(r => r.some(c => c.trim())).length);
for (const f of ['supplier_invoices', 'supplier_lines']) assert.equal((await head(M, f)).split('\n').length, 1, 'a manager gets the heading only');
const ms = await head(M, 'supplier_start'); assert.deepEqual([ms.owner, ms.tabs, ms.copied], [false, {}, null]); assert.equal((await as('authenticated', M, `select sales_wages('2020-01-01') x`))[0].x.split('\n').length, 1);
for (const f of ['supplier_start', 'supplier_invoices', 'supplier_lines']) await assert.rejects(as('anon', '', `select ${f}()`), /permission denied/);
const os = await head(U, 'supplier_start'); assert.equal(os.owner, true); assert.deepEqual(Object.keys(os.tabs).sort(), ['FixedCosts', 'ManualPurchases', 'ProductMerge', 'Sales', 'StaffInvoices', 'SupplierConfig', 'WeeklyCambridge', 'WeeklyGlenorchy']);

/* The two pages. */
const q = v => v === '' || v == null ? '' : '"' + String(v).replace(/"/g, '""') + '"', csv = t => t.map(r => r.map(q).join(',')).join('\n');
// Two-digit-year dates: the old page can't read them and falls back to the scan day; the copy reads them. Fed to the old page as the copy reads them.
let fixedDates = 0; const oldInv = S.Invoices.map(r => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(r[4] || ''); if (!m) return r; fixedDates++; const x = [...r]; x[4] = `20${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; return x; });
const OPS = '1bICxitr-CyU7VF8TLKIZgw7gV2WTKur9AptfmskQNK4', net = [];
const sheet = async u => { net.push(u); const url = new URL(u), p = url.searchParams, id = url.pathname.split('/')[3]; let t;
  if (id === OPS) t = csv(p.get('sheet') === 'Invoices' ? oldInv : S[p.get('sheet')] && !WK[p.get('sheet')] && p.get('sheet') !== 'DeputyShifts' ? S[p.get('sheet')] : oldInv);   // gviz serves the first sheet for a tab that isn't there
  else if (WK[id]) t = csv(S[WK[id][1]]); else t = p.get('sheet') === 'SalesFeed' ? csv([['date', 'venue', 'sales'], ...S.Daily]) : csv(S.DeputyShifts);
  return { ok: true, status: 200, text: async () => t }; };
let uid = U, fail = '', calls = [];
const rpc = async (n, a) => { calls.push(n); if (n === 'log_view') return {}; if (fail === n) return { data: null, error: { message: 'canceling statement due to statement timeout' } };
  try { return { data: (await as('authenticated', uid, n === 'sales_wages' ? 'select sales_wages($1::date) x' : `select ${n}() x`, n === 'sales_wages' ? [a.p_from] : []))[0].x }; } catch (e) { return { data: null, error: e }; } };
let chain = Promise.resolve(); const serial = (...a) => chain = chain.then(() => rpc(...a));
const wait = ms => new Promise(r => setTimeout(r, ms)), form = e => e.w.document.getElementById('signin');
const until = async f => { for (let i = 0; i < 400; i++) { if (f()) return; await wait(25); } throw new Error('timed out waiting'); };
async function open(file, { session = null, store = {} } = {}) {
  let cb; const errs = [];
  const d = new JSDOM(rd(file), { url: 'https://x.test/' + file, runScripts: 'dangerously', pretendToBeVisual: true, beforeParse(w) {
    const R = w.Date, off = new Date(NOW) - Date.now(); w.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } };
    w.fetch = sheet; for (const k in store) w.localStorage.setItem(k, store[k]); w.addEventListener('error', e => errs.push(e.message)); w.setInterval = () => 1; w.scrollTo = () => {};
    w.supabase = { createClient: () => ({ rpc: serial, auth: { onAuthStateChange: f => { cb = f; setTimeout(() => f('INITIAL_SESSION', session && { user: { id: session } }), 0); }, signOut: async () => { cb('SIGNED_OUT', null); },
      signInWithPassword: async c => { if (c.password !== 'ok') return { error: { status: 400 } }; w.localStorage.setItem(KEY, '{}'); cb('SIGNED_IN', { user: { id: uid } }); return {}; } } }) };
    const ap = w.Element.prototype.append; w.Element.prototype.append = function (...n) { for (const x of n) if (x.src && /supabase/.test(x.src)) { assert(x.integrity); setTimeout(() => x.onload(), 0); return; } return ap.apply(this, n); };
  } });
  const w = d.window, app = () => w.document.getElementById('app');
  const ready = async () => { for (let i = 0; i < 600; i++) { await wait(25); const t = app().textContent; if (!/^(Loading data…|Signing in…)$/.test(t.trim())) return; } throw new Error(file + ' never finished loading'); };
  return { w, app, errs, ready, ev: c => w.eval(c) };
}
const old = await open('supplier-explorer.html'); await old.ready(); const n0 = net.length; assert(n0 >= 10);
const neu = await open('suppliers.html', { session: U }); await neu.ready();
assert.equal(net.length, n0, 'the new page fetches no Sheet'); assert.deepEqual([...new Set(calls)].sort(), ['log_view', 'sales_wages', 'supplier_invoices', 'supplier_lines', 'supplier_start']);
assert.deepEqual(old.errs.concat(neu.errs), []); assert(!neu.w.document.body.classList.contains('out'));
const sizes = e => e.ev('JSON.stringify([INV.length, LINES.length, SALES.length, STAFF.length, SHIFTS.length, FIXED.length, Math.round(INV.reduce((a,r)=>a+r.total,0)*100), Math.round(SALES.reduce((a,r)=>a+r.sales+r.wages,0)*100)])');
assert.equal(sizes(neu), sizes(old)); assert(old.ev('INV.length') > 50 && old.ev('STAFF.length') > 1 && old.ev('SHIFTS.length') > 100);

const clean = h => h.replace(/build-\d+|db-\d+/g, 'BUILD');
const view = (e, hash) => { e.w.location.hash = hash; e.ev('route()'); return clean(e.app().innerHTML + '\n###\n' + e.w.document.getElementById('filters').innerHTML); };
const setF = (e, f) => e.ev(`FILTER=${JSON.stringify({ presetKind: '', presetOffset: 0, ...f })}; renderFilters();`);
const last = old.ev('fmtISO(INV.reduce((m,r)=>r.date>m?r.date:m,new Date(0)))'), mon = last.slice(0, 7);
const filters = [null, { venues: [], from: '', to: '' }, { venues: [], from: mon + '-01', to: last }, { venues: [C, L], from: mon + '-01', to: last }, { venues: [G], from: '', to: last }, { venues: [], from: '2026-11-01', to: '2026-11-30' }, { venues: [C], from: '2026-10-05', to: '2026-10-11' }];
const top = JSON.parse(old.ev(`JSON.stringify(Object.entries(INV.reduce((m,r)=>(m[r.supplier]=(m[r.supplier]||0)+1,m),{})).sort((a,b)=>b[1]-a[1]).slice(0,${real ? 8 : 4}).map(x=>x[0]))`));
if (real) top.push('Freshline Tasmania');
let n = 0, deep = new Set();
for (const f of filters) { if (f) { setF(old, f); setF(neu, f); }
  for (const h of ['', 'r', 'oo', 'rec', 'cfg', ...top.map(s => 's::' + encodeURIComponent(s))]) { const a = view(old, h), b = view(neu, h);
    if (a !== b) { let i = 0; while (a[i] === b[i]) i++; assert.fail(`view ${JSON.stringify(f)} #${h} differs at ${i}:\n old ${a.slice(Math.max(0, i - 150), i + 150)}\n new ${b.slice(Math.max(0, i - 150), i + 150)}`); }
    n++; if (f && !f.from && !f.venues.length) for (const m of a.matchAll(/go\(&quot;((?:i|p|o)::[^&]*?)&quot;\)|go\('((?:i|p|o)::[^']*?)'\)|href="#((?:i|p|o)::[^"]*?)"/g)) deep.add(m[1] || m[2] || m[3]); } }
const some = [...deep].filter((_, i, a) => i % Math.max(1, Math.floor(a.length / (real ? 60 : 20))) === 0);
setF(old, filters[1]); setF(neu, filters[1]);
for (const h of some) { assert.equal(view(neu, h), view(old, h), 'view #' + h); n++; }
assert.deepEqual(old.errs.concat(neu.errs), []); assert(old.app().textContent.length > 200);

/* Signing in and out. */
calls = []; const out = await open('suppliers.html'); await until(() => form(out));
assert(out.w.document.body.classList.contains('out')); assert.deepEqual(calls, []);
const sign = async (e, pw) => { const f = e.w.document.getElementById('signin'); f.elements.email.value = 'a@b.c'; f.elements.pw.value = pw; f.dispatchEvent(new e.w.Event('submit', { cancelable: true })); await until(() => form(e) !== f); };
await sign(out, 'no'); assert(/don't match/.test(out.app().textContent)); assert.equal(out.w.document.getElementById('signin').elements.email.value, 'a@b.c');
await sign(out, 'ok'); await out.ready(); assert.equal(sizes(out), sizes(old)); assert(calls.includes('log_view'));
out.ev('signOut()'); await until(() => form(out)); assert.equal(out.ev('INV.length+LINES.length+SALES.length+SHIFTS.length+STAFF.length'), 0); assert.equal(out.w.localStorage.getItem(KEY), null);
uid = M; const man = await open('suppliers.html', { session: M }); await man.ready(); assert(/owner's login only/.test(man.app().textContent)); assert.equal(man.ev('INV.length'), 0); uid = U;
for (const f of ['supplier_start', 'supplier_lines']) { fail = f; const e = await open('suppliers.html', { session: U }); await e.ready(); assert(/Couldn't load the data/.test(e.app().textContent), f); assert(!/NaN|undefined/.test(e.app().textContent)); }
fail = 'sales_wages'; const nw = await open('suppliers.html', { session: U }); await nw.ready(); assert(nw.ev('INV.length') > 50 && nw.ev('SHIFTS_OK') === false, 'wages failing leaves the rest working, as before'); fail = '';
const idle = await open('suppliers.html', { session: U, store: { 'bg-shared': '1', 'bg-seen': String(new Date(NOW) - 16 * 60000), [KEY]: '{}' } }); await until(() => form(idle)); assert.equal(idle.ev('INV.length'), 0, 'a shared device left 16 minutes signs out');
assert.equal(rd('suppliers.html').includes('gviz/tq'), false);
console.log(`suppliers page: ${n} views identical` + (real ? `, on ${S.Invoices.length - 1} real invoices` : '') + `. ${fixedDates} two-digit-year date(s) read by the copy`);
