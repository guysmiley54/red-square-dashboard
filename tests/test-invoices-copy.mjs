/* PGLITE_FROM=<folder with node_modules>/x.js [REAL=<json file of real tabs>] node tests/test-invoices-copy.mjs
   The whole chain: Sheet -> invoices-copy.gs -> sync functions -> tables, and who can read them.
   Made-up rows by default. REAL runs the same checks on real tabs: {Invoices,InvoiceLines,Overrides,ItemMap,...: [[text]]}. */
import { createRequire } from 'module'; import fs from 'fs'; import vm from 'vm'; import assert from 'assert'; import crypto from 'crypto';
const { PGlite } = createRequire(process.env.PGLITE_FROM || import.meta.url)('@electric-sql/pglite');
const at = p => new URL('../' + p, import.meta.url), read = p => fs.readFileSync(at(p), 'utf8');
const O = '00000000-0000-0000-0000-000000000001', M = O.slice(0, -1) + 2;
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create schema private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public, private to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated;
create table venues(id smallint primary key, name text unique); insert into venues values (1,'Red Square Cambridge'),(2,'Luma Kitchen'),(3,'Red Square Glenorchy');
create table app_users(user_id uuid primary key, role text); insert into app_users values ('${O}','owner'),('${M}','manager');
create table sales_overrides(id bigint generated always as identity primary key, kind text check (kind in ('department','item')), from_name text not null, grp text, type text, service text, confidence text);
create table item_map(item_from text primary key, maps_to text not null);
create function private.is_owner() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.app_users where user_id=(select auth.uid()) and role='owner') $$;
revoke all on function private.is_owner() from public; grant execute on function private.is_owner() to authenticated;
grant all on venues, sales_overrides, item_map to service_role;`);
const sql = read('supabase/invoices.sql'); await db.exec(sql); await db.exec(sql);
const as = async (role, uid, q, p) => { await db.exec(`set test.uid='${uid}'; set role ${role}`); try { return (await db.query(q, p)).rows; } finally { await db.exec('reset role'); } };

const IH = ['scanned', 'venue', 'supplier', 'invoice_number', 'invoice_date', 'subtotal', 'gst', 'freight', 'total', 'category', 'type', 'status', 'source', 'pdf_url', 'cdl', 'order_ref'];
const LH = ['invoice_number', 'supplier', 'venue', 'item_code', 'description', 'qty', 'unit', 'unit_price', 'line_total'];
const C = 'Red Square Cambridge', G = 'Red Square Glenorchy';
const real = process.env.REAL && JSON.parse(fs.readFileSync(process.env.REAL, 'utf8'));
const S = real || {
  Invoices: [IH, ['02/01/2027 12:52:34', G, 'Cripps', '00417', '2027-01-02', '10', '1', '0', '11', 'Food', 'invoice', 'OK', 'email: "x" <a@b.c>', '', '0', ''],
    ['2026-12-06 12:25:00', C, 'PFD', 'LU1', '17/6/26', '1,234.50', '0', '0', '1234.50', 'Food', 'superseded', 'OK', 'e', 'https://d/1', '', '6WCGX5'],
    ['03/11/2026 9:05:00', C, '', '', '', '0', '0', '0', '0', 'Other', 'invoice', 'CHECK', 'e', '', '0', ''],
    ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['03/12/2026 09:05:00', 'Luma Kitchen', 'PFD', 'CR1', '2026-12-03', '-33', '0', '0', '-33', 'Food', 'credit_note', 'OK', 'e', '', '0', '']],
  InvoiceLines: [LH, ['00417', 'Cripps', G, '2437', 'Rolls, "plain"', '12', 'ea', '0', '0'], ['LU1', 'PFD', C, '82.5', 'BURGER', '30', '1', 'ea', '2.75'],
    ['CR1', 'PFD', 'Luma Kitchen', '', 'Basil', '-1', 'kg', '33.123456', '-33']],
  Overrides: [['kind', 'from', 'group', 'type', 'service', 'confidence'], ['item', 'Chips', 'Snacks', 'Food', 'Dine in', 'high'], ['Department', 'Tea', 'Coffee & Tea', '', '', ''], ['item', 'Chips', 'Modifiers', '', '', '']],
  ItemMap: [['item_from', 'maps_to'], ['a', 'B'], ['', ''], ['a', 'C']],
  SupplierConfig: [['supplier', 'merge_into', 'group', 'active'], ['X', '', '', 'no']], ProductMerge: [['supplier', 'match', 'into'], ['a', 'b', 'c']],
  ManualPurchases: [['date', 'shop', 'venue', 'amount'], ['31/07/2026', 'W', G, '110']], Sales: [['Date', 'Venue', 'Sales', 'Wages'], ['02/04/2023', C, '45,705.08', '1']],
  StaffInvoices: [['date', 'venue', 'supplier', 'amount'], ['08/03/2023', G, 'S', '258.5']], FixedCosts: [['name', 'group', 'venue', 'basis', 'amount'], ['Super', 'Wages', '', 'pct_wages', '11']] };
const num = s => Number(String(s).replace(/[$,]/g, '')), pad = (r, n) => Array.from({ length: n }, (_, i) => r[i] ?? '');
const tab = name => S[name] && ({ getDataRange: () => { const n = Math.max(...S[name].map(r => r.length)), t = S[name].map(r => pad(r, n));
  return { getDisplayValues: () => t, getValues: () => t.map(r => r.map(c => /^-?[\d,]*\.?\d+$/.test(c) ? num(c) : c)) }; } });
const WK = [['10e898xL_QX9THVnxE3UJPdIe5uY7qBvC6PJfdn4k6qQ', 345653728, 'WeeklyCambridge'], ['1WQF6KzCH8JqV3q2ssr0RE8Qsn1fwF6lI6g0NAoMLWUo', 369747867, 'WeeklyGlenorchy']];
S.WeeklyCambridge ||= [['Timestamp', 'Week Ending', 'Total Gross Sales - Cafe', 'Wage cost Cafe', 'Total Gross Sales - Luma', 'Wage cost Luma', 'Email'], ['04/01/2027 9:00:00', '03/01/2027', '$50,000.00', '15000', '9000', '3000', 'a@b.c'], [], ['x', 'not a date', '1', '1', '1', '1']];
S.WeeklyGlenorchy ||= [['Timestamp', 'Week Ending', 'Total Gross Sales', 'Wage cost'], [], ['04/01/2027 9:00:00', '03/01/2027', '40000', '12000']];
let sent = [], trig = ['pushSheets', 'pushShifts'].map(f => ({ getHandlerFunction: () => f })), queue = Promise.resolve(), logs = []; const props = {}, made = [];
const x = { Logger: { log: t => logs.push(t) }, SF: { SPREADSHEET_ID: 'sales' }, SpreadsheetApp: { openById: id => ({ getSheetByName: tab, getSheets: () => WK.filter(w => w[0] === id).map(w => ({ getSheetId: () => w[1], ...tab(w[2]) })) }) },
  Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: (a, t) => crypto.createHash('md5').update(t).digest(), base64Encode: b => b.toString('base64') },
  ScriptApp: { getProjectTriggers: () => trig, deleteTrigger: t => { trig = trig.filter(y => y !== t); }, newTrigger: f => ({ timeBased: () => ({ everyHours: h => ({ create: () => made.push([f, h]) }) }) }) } };
vm.createContext(x); vm.runInContext(read('apps-script/sales-feed/invoices-copy.gs'), x);
x.sbProps_ = () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }); x.sbFetch_ = (m, p, b) => { sent.push([p, JSON.parse(JSON.stringify(b))]); return null; };
// The script is synchronous and the database isn't, so what it sends is collected, then played in.
const play = async () => { const out = []; for (const [p, b] of sent.splice(0)) { const k = Object.keys(b); out.push((await as('service_role', '', `select public.${p.slice(4)}(${k.map((n, i) => `${n} => $${i + 1}${n === 'p_name' ? '' : '::jsonb'}`)}) r`, k.map(n => n === 'p_name' ? b[n] : JSON.stringify(b[n]))))[0].r); } return out; };
const one = async q => (await db.query(q)).rows[0];

const names = s => [...s.matchAll(/^(?:function|var) (\w+)/gm)].map(m => m[1]), dir = at('apps-script/sales-feed/');
const others = fs.readdirSync(dir).filter(f => f !== 'invoices-copy.gs').flatMap(f => names(fs.readFileSync(new URL(f, dir), 'utf8')));
assert.deepEqual(names(read('apps-script/sales-feed/invoices-copy.gs')).filter(n => others.includes(n)), [], 'name clash');

x.inspectInvoices(); assert.equal(sent.length, 0, 'inspect writes nothing'); console.log(logs[0]);
const t0 = Date.now(); let err = ''; try { x.pushSheets(); } catch (e) { err = e.message; } const bytes = JSON.stringify(sent[0][1]).length;
console.log('sent', sent.map(s => s[0] + (s[1].p_name ? ' ' + s[1].p_name : '')).join(', '), err ? '\nerror: ' + err : '');
const first = await play(); console.log('first copy', JSON.stringify(first[0]), (bytes / 1e6).toFixed(1) + ' MB', Date.now() - t0 + ' ms');

// Every row, field by field, against the Sheet.
const iso = s => { const m = /^(\d+)\/(\d+)\/(\d+)/.exec(s), p = n => String(n).padStart(2, '0'); return !s ? null : m ? `${m[3].length < 4 ? 20 + m[3] : m[3]}-${p(m[2])}-${p(m[1])}` : s.slice(0, 10); };
const V = Object.fromEntries((await db.query('select * from venues')).rows.map(v => [v.id, v.name]));
const I = (await db.query(`select *, invoice_date::text d, scanned::text s, spend_date::text sd from invoices order by sheet_row`)).rows, L = (await db.query('select * from invoice_lines order by sheet_row')).rows;
const full = t => S[t].map((r, i) => [i + 1, pad(r, 16)]).slice(1).filter(([, r]) => r.some(c => c.trim()));
const si = full('Invoices'), sl = full('InvoiceLines'); assert.equal(I.length, si.length); assert.equal(L.length, sl.length);
const nn = v => v === null ? null : Number(v);
si.forEach(([n, r], i) => { const d = I[i]; assert.deepEqual([d.sheet_row, V[d.venue_id], d.supplier, d.invoice_number, d.d, nn(d.subtotal), nn(d.gst), nn(d.freight), nn(d.total), d.category, d.type, d.status, d.source, d.pdf_url ?? '', nn(d.cdl), d.order_ref ?? ''],
  [n, r[1], r[2], r[3], iso(r[4]), num(r[5]), num(r[6]), num(r[7]), num(r[8]), r[9], r[10], r[11], r[12], r[13], r[14] === '' ? null : num(r[14]), r[15]]);
  assert.equal(d.s.slice(0, 10), iso(r[0])); assert.equal(d.s.slice(11), r[0].split(' ')[1].padStart(8, '0')); assert.equal(d.sd, iso(r[4]) || iso(r[0])); });
sl.forEach(([n, r], i) => { const d = L[i]; assert.deepEqual([d.sheet_row, d.invoice_number, d.supplier, V[d.venue_id], d.item_code ?? '', d.description, nn(d.qty), d.unit ?? '', nn(d.unit_price), nn(d.line_total)],
  [n, r[0], r[1], r[2], r[3], r[4], num(r[5]), r[6], /\d/.test(r[7]) ? num(r[7]) : null, num(r[8])]); });
const eff = rows => JSON.stringify(Object.entries(Object.fromEntries(rows.filter(r => r[1].trim()).map(r => [r[0].toLowerCase() + '|' + r[1].trim(), pad(r, 5).slice(2).map(c => c.trim())]))).sort());
assert.equal(eff((await db.query('select kind,from_name,grp,type,service from sales_overrides order by id')).rows.map(r => Object.values(r).map(c => c ?? ''))), eff(S.Overrides.slice(1)), 'overrides: last one wins');
assert.equal((await one('select count(*)::int n from item_map')).n, new Set(S.ItemMap.slice(1).map(r => r[0]).filter(Boolean)).size);

// Nothing changed: nothing sent, and a repeat changes no rows.
try { x.pushSheets(); } catch {} assert.equal(sent.length, 0);
const body = () => { delete props.SB_COPY_Invoices; x.pushInvoices(); };
body(); assert.deepEqual((({ changed, removed }) => [changed, removed])((await play())[0]), [0, 0]);
// One cell edited changes one row. A row deleted mid-sheet ends up right.
const keep = S.Invoices; S.Invoices = keep.map(r => [...r]); S.Invoices[2][10] = 'superseded'; S.Invoices[1][8] = '99.99'; x.pushInvoices(); let r = (await play())[0]; assert(r.changed >= 1 && r.changed <= 2 && r.removed === 0);
if (real) { S.Invoices = keep.filter((_, i) => i !== 5); x.pushInvoices(); r = (await play())[0]; assert.equal(r.invoices, si.length - 1); assert.equal(r.removed, 1);
  assert.equal(Number(r.total).toFixed(2), S.Invoices.slice(1).reduce((a, q) => a + num(q[8]), 0).toFixed(2)); }
// Bad data is refused whole.
const before = await one('select count(*)::int n, sum(total) t from invoices');
const refuse = async (inv, re) => { S.Invoices = inv; delete props.SB_COPY_Invoices; x.pushInvoices(); await assert.rejects(play(), re); assert.deepEqual(await one('select count(*)::int n, sum(total) t from invoices'), before); };
await refuse(keep.map((q, i) => i === 2 ? q.map((c, k) => k === 1 ? 'Somewhere' : c) : q), /Unknown venue: Invoices row 3/);
await refuse(keep.slice(0, 2), /Only 1 invoices sent/);
S.Invoices = keep.map((q, i) => i === 1 ? q.map((c, k) => k === 8 ? 'abc' : c) : q); assert.throws(() => x.pushInvoices(), /Invoices row 2: number not understood/);
S.Invoices = [keep[0].map(c => c === 'total' ? '2' : c), ...keep.slice(1)]; assert.throws(() => x.pushInvoices(), /no total column/); S.Invoices = keep;
// A broken list is reported, and the others still go.
const cfg = S.ProductMerge; S.ProductMerge = [['2', 'match', 'into'], ...cfg.slice(1)]; for (const k in props) delete props[k];
assert.throws(() => x.pushSheets(), /ProductMerge has no supplier column/); assert(sent.some(s => s[1].p_name === 'FixedCosts') && sent.some(s => s[0].includes('sync_invoices'))); sent = []; S.ProductMerge = cfg;
await assert.rejects(as('service_role', '', `select sync_sales_lists('[]','[["a","b"]]')`), /Kept what was there/); assert((await one('select count(*)::int n from sales_overrides')).n > 0);

// Weekly forms: the first columns only, dated weeks only. A sheet that isn't the form is refused.
const wk = Object.fromEntries((await db.query(`select name, rows from sheet_tabs where name like 'Weekly%'`)).rows.map(r => [r.name, r.rows]));
for (const [, , n] of WK) { const want = S[n].filter((r, i) => i === 0 || /^\d+\/\d+\/\d+|^\d{4}-/.test(r[1] || '')).map(r => pad(r, n === 'WeeklyCambridge' ? 6 : 4)); assert.deepEqual(wk[n], want, n); assert(want.length > 1); }
const wc = S.WeeklyCambridge; S.WeeklyCambridge = [['Timestamp', 'Something else', 'a', 'b', 'c', 'd'], ...wc.slice(1)]; for (const k in props) delete props[k];
assert.throws(() => x.pushWeeklyTabs(), /WeeklyCambridge doesn't look like the weekly form/); assert(sent.some(s => s[1].p_name === 'WeeklyGlenorchy'), 'the other form still goes'); sent = []; S.WeeklyCambridge = wc;
WK[1][1] = 1; assert.throws(() => x.pushWeeklyTabs(), /WeeklyGlenorchy: form sheet not found/); WK[1][1] = 369747867; sent = [];

// Who can read.
for (const t of ['invoices', 'invoice_lines', 'sheet_tabs']) {
  assert((await as('authenticated', O, `select * from ${t} limit 1`)).length === 1, 'owner reads ' + t); assert.equal((await as('authenticated', M, `select * from ${t}`)).length, 0, 'a manager gets none');
  await assert.rejects(as('anon', '', `select * from ${t}`), /permission denied/); await assert.rejects(as('authenticated', O, `delete from ${t} where true`), /permission denied/); }
for (const f of [`sync_invoices('[]','[]')`, `sync_sales_lists('[]','[]')`, `sync_tab('a','[]')`]) for (const w of ['anon', 'authenticated']) await assert.rejects(as(w, O, 'select ' + f), /permission denied/);
x.installSheetsTrigger(); assert.deepEqual(made, [['pushSheets', 1]]); assert.deepEqual(trig.map(t => t.getHandlerFunction()), ['pushShifts']);
console.log('invoices copy: all checks pass' + (real ? ` on ${si.length} real invoices and ${sl.length} real lines` : ''));
