/* PGLITE_FROM=<folder with node_modules>/x.js [REAL=<json>] node tests/test-buying-sql.mjs
   Which invoices and lines each login gets for Buying (supabase/buying.sql), checked against the rule Cambridge Central
   and Glenorchy HQ already apply in the browser: the page's own code is lifted out of order-builder.html and run on the
   same rows. Made-up rows by default. REAL: {invoices:[[sheet_row, venue_id, supplier, invoice_number, category, type,
   total, scanned, invoice_date, subtotal, gst, freight, status, source]], lines:[[sheet_row, invoice_number, supplier,
   venue_id, line_total]], cfg:[[SupplierConfig rows, heading first]]}. */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert';
import { base, files, asker, O, F, K, N } from './test-view-as.mjs';
const { PGlite } = createRequire(process.env.PGLITE_FROM || import.meta.url)('@electric-sql/pglite');
const root = new URL('..', import.meta.url).pathname, rd = f => fs.readFileSync(root + f, 'utf8');
const G = O.slice(0, -1) + 5, L = O.slice(0, -1) + 6, real = process.env.REAL && JSON.parse(fs.readFileSync(process.env.REAL, 'utf8'));
const D = real || (() => {
  const cfg = [['supplier', 'merge_into', 'group', 'active'], ['Old Name', 'New Name', '', ''], ['New Name', '', 'Rent', ''], ['Loop A', 'Loop B', '', ''], ['Loop B', 'Loop A', 'Food', ''], ['Self & Co', 'Self & Co', 'Cleaning', ''],
    ['Veg Co', '', 'Ungrouped', ''], ['Dup', '', 'Rent', ''], ['DUP.', '', 'Food', ''], ['Grouped Food', '', 'Food', 'no'], ['Power Co', '', ' Energy ', ''], ['Chain 1', 'Chain 2', 'Food', ''], ['Chain 2', 'Chain 3', '', ''], ['Chain 3', '', 'Waste Management', '']];
  const sup = ['Old Name', 'New Name', 'Loop A', 'Loop B', 'Self & Co', 'Veg Co', 'Dup', 'Grouped Food', 'Power Co', 'Chain 1', 'Chain 2', 'Nobody Pty', 'old-name', 'VEG CO.'], cat = ['Food', 'Rent', '', 'Other', 'Energy', 'Beverage', 'Packaging', 'Overheads', 'Packaging|Cleaning', ' Rent '];
  const invoices = [], lines = []; let n = 1;
  for (let i = 0; i < 280; i++) { const s = sup[i % sup.length], v = 1 + i % 3, no = 'INV-' + (i % 97); invoices.push([++n, v, s, no, cat[i % cat.length], i % 31 === 7 ? 'superseded' : 'invoice', 10 + i, '2026-12-01 09:00:00', i % 13 ? '2026-12-01' : null, 10 + i, 0, 0, 'OK', 'email']);
    lines.push([n * 10, i % 11 ? no : 'inv ' + (i % 97), i % 7 ? s : s.toUpperCase(), 1 + (i + (i % 5 === 0)) % 3, i + 0.5]); lines.push([n * 10 + 1, 'ORPHAN-' + i, s, v, 1]); }
  return { invoices, lines, cfg };
})();

const db = new PGlite(); await db.exec(base); for (const f of [...files, 'view-as', 'buying', 'buying']) await db.exec(rd(`supabase/${f}.sql`));
await db.exec(`insert into auth.users values ('${O}'),('${F}'),('${K}'),('${N}'),('${G}'),('${L}');
  insert into app_users(user_id, display_name, role) values ('${O}','Own','owner'),('${F}','Fay','foh'),('${K}','Kit','chef'),('${G}','Gus','chef'),('${L}','Lu','chef');
  insert into user_venues values ('${F}',1),('${K}',1),('${K}',2),('${G}',3),('${L}',2);`);
assert.deepEqual((await db.query('select code, books from venues order by id')).rows.map(r => r.books), ['cambridge', 'cambridge', 'glenorchy']);
const q = v => v === '' || v == null ? '' : '"' + String(v).replace(/"/g, '""') + '"';
await db.query(`copy invoices(sheet_row,venue_id,supplier,invoice_number,category,type,total,scanned,invoice_date,subtotal,gst,freight,status,source) from '/dev/blob' with (format csv, force_not_null (supplier, category, invoice_number, source, status))`, [], { blob: new Blob([D.invoices.map(r => r.map((c, i) => i === 8 ? (c || '') : i === 2 || i === 4 || i === 3 || i === 12 || i === 13 ? '"' + String(c ?? '').replace(/"/g, '""') + '"' : q(c)).join(',')).join('\n')]) });
await db.query(`copy invoice_lines(sheet_row,invoice_number,supplier,venue_id,line_total,description,qty) from '/dev/blob' with (format csv, force_not_null (invoice_number, supplier))`, [], { blob: new Blob([D.lines.map(r => [r[0], '"' + String(r[1] ?? '').replace(/"/g, '""') + '"', '"' + String(r[2] ?? '').replace(/"/g, '""') + '"', r[3], r[4], 'x', 1].join(',')).join('\n')]) });
await db.query(`insert into sheet_tabs(name, rows) values ('SupplierConfig', $1::jsonb)`, [JSON.stringify(D.cfg)]);

/* The rule as the page has it, from the page */
const src = rd('order-builder.html'), pick = re => { const m = src.match(re); assert(m, 'the page still has ' + re); return m[0]; };
const page = new Function('cfgRows', `let CFG={}; ${pick(/const norm=s=>[^\n]+/)}\n${pick(/const NON_COGS=new Set\(\[[\s\S]*?\]\);/)}\n${pick(/const supGroup=[^\n]+/)}\n${pick(/const rowGroup=[^\n]+/)}\n${pick(/const isCogs=[^\n]+/)}\n${pick(/CFG=\{\};\n\s*cfgRows\.forEach[\s\S]*?return x;\};/)}\n return { norm, isCogs, applyCfg };`)(
  D.cfg.slice(1).map(r => Object.fromEntries(D.cfg[0].map((h, i) => [h, r[i]]))));
assert.equal(rd('glenorchy-hq.html').match(/const NON_COGS=new Set\(\[[\s\S]*?\]\);/)[0], pick(/const NON_COGS=new Set\(\[[\s\S]*?\]\);/), 'Central and HQ share one overheads list');
const BOOKS = { cambridge: [1, 2], glenorchy: [3] };
const want = books => { const inv = D.invoices.filter(r => books.includes(r[1]) && page.isCogs({ supplier: page.applyCfg(r[2] || ''), category: r[4] || '' }));
  const kept = new Set(inv.map(r => page.norm(page.applyCfg(r[2] || '')) + '|' + page.norm(r[3])));
  return { inv: inv.map(r => r[0]).sort((a, b) => a - b), lines: D.lines.filter(l => books.includes(l[3]) && kept.has(page.norm(page.applyCfg(l[2] || '')) + '|' + page.norm(String(l[1] || '')))).map(l => l[0]).sort((a, b) => a - b) }; };

const as = asker(db);
const rowsFor = async (uid, view) => { await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)`, [uid, JSON.stringify(view ? { 'x-view-as': view } : {})]);
  return (await db.query('select x from private.buying_rows() x order by 1')).rows.map(r => r.x); };
const csv = async (uid, view, fn) => (await as(uid, view, `select ${fn}() t`))[0].t;
const count = t => t.split('\n').length - 1;   // no test value holds a line break
const sig = (t, cols) => t.split('\n').slice(1).sort().join('\n');

// 1. The owner has everything
assert.equal((await rowsFor(O, null)).length, D.invoices.length); assert.equal(count(await csv(O, null, 'buying_invoices')), D.invoices.length); assert.equal(count(await csv(O, null, 'buying_lines')), D.lines.length);

// 2. Staff get exactly what the page's own rule keeps for their books, and nothing else
for (const [who, uid, books] of [['Cambridge FOH', F, 'cambridge'], ['chef at Cambridge and Luma', K, 'cambridge'], ['Luma-only chef', L, 'cambridge'], ['Glenorchy chef', G, 'glenorchy']]) {
  const w = want(BOOKS[books]), got = await rowsFor(uid, null);
  assert.deepEqual(got, w.inv, who + ': invoices'); assert(w.inv.length > 0 && w.inv.length < D.invoices.filter(r => BOOKS[books].includes(r[1])).length, who + ': some of the books are left out');
  const inv = await csv(uid, null, 'buying_invoices'), lin = await csv(uid, null, 'buying_lines'); assert.equal(count(inv), w.inv.length); assert.equal(count(lin), w.lines.length, who + ': lines'); assert(w.lines.length > 0);
  const other = Object.entries({ 1: 'Red Square Cambridge', 2: 'Luma Kitchen', 3: 'Red Square Glenorchy' }).filter(([id]) => !BOOKS[books].includes(+id)).map(x => x[1]);
  for (const name of other) assert(!inv.includes(',' + name + ',') && !lin.includes(',' + name + ','), who + ' never gets ' + name);
  // 3. The owner viewing as that role gets the same, byte for byte
  const view = { [F]: 'foh:1', [K]: 'chef:1,2', [L]: 'chef:2', [G]: 'chef:3' }[uid];
  assert.equal(await csv(O, view, 'buying_invoices'), inv, who + ': view as, invoices'); assert.equal(await csv(O, view, 'buying_lines'), lin, who + ': view as, lines');
}
assert.deepEqual(await rowsFor(F, null), await rowsFor(L, null), 'Cambridge and Luma logins share the Cambridge books');

// 4. Nothing for a login with no venue, for a view that can't be read, or for someone not signed in. The tables stay shut.
for (const [u, v] of [[N, null], [O, 'boss:1'], [O, 'chef:99']]) { assert.equal(count(await csv(u, v, 'buying_invoices')), 0); assert.equal(count(await csv(u, v, 'buying_lines')), 0); }
await assert.rejects(as('', null, 'select buying_invoices()', [], 'anon'), /permission denied/); await assert.rejects(as('', null, 'select buying_lines()', [], 'anon'), /permission denied/);
for (const u of [F, G]) { assert.equal((await as(u, null, 'select count(*)::int n from invoices'))[0].n, 0); assert.equal((await as(u, null, 'select count(*)::int n from invoice_lines'))[0].n, 0); await assert.rejects(as(u, null, 'select private.buying_rows()'), /permission denied/); }

// 5. On real data, say what was left out so it can be eyeballed
const cats = ids => { const m = {}; for (const r of D.invoices) if (ids.has(r[0])) m[r[4] || '(none)'] = (m[r[4] || '(none)'] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]).map(x => x.join(' ')).join(', '); };
for (const books of ['cambridge', 'glenorchy']) { const all = D.invoices.filter(r => BOOKS[books].includes(r[1])), kept = new Set(want(BOOKS[books]).inv);
  console.log(`${books}: ${kept.size} of ${all.length} invoices go to staff. Kept by category: ${cats(kept)}. Left out: ${cats(new Set(all.map(r => r[0]).filter(x => !kept.has(x))))}`); }
console.log('buying SQL: all checks pass' + (real ? ` on ${D.invoices.length} real invoices and ${D.lines.length} real lines` : ''));
