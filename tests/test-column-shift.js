/* node tests/test-column-shift.js [all-lines.json]
   column-shift.gs with Apps Script stubbed. The five Freshline invoices as the model returned them,
   against what their PDFs print. Pass a JSON file of every InvoiceLines row ([[text]], heading first)
   to also check that nothing else in the sheet would be touched. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const F = 'Freshline Tasmania', C = 'Red Square Cambridge';
// History: sound rows only count. The shifted row and the numeric-unit row must not teach a code.
const rows = [['invoice_number', 'supplier', 'venue', 'item_code', 'description', 'qty', 'unit', 'unit_price', 'line_total'],
  ['S360269', F, C, 'BB150', 'BEEF BURGER 150G', 60, 'EA', 2.75, 165], ['S361082', F, C, 'PMIN', 'PORK MINCE', 3.02, 'KG', 12.95, 39.11],
  ['S361082', F, C, 'CARTONMIXED', 'Carton', 2, 'EA', 0, 0], ['S361082', F, C, 'CARTONWHOLE', 'Carton', 0, 'EA', 0, 0],
  ['S392100', F, C, 'CTDR', 'CHICKEN TENDERLOIN - KG', 6.03, 'KG', 14.95, 90.15], ['S360269', F, C, 'FRTHES', 'FREIGHT TAS FRESHLINE HOBART EASTERN SHORE', 3, 'EA', 3.75, 11.25],
  ['S361830', F, C, '82.5', 'BEEF BURGER 150G', 30, '1', 'ea', 2.75], ['S383842', F, C, 'WRONG', 'PORK MINCE', 4.01, '3.32', 12.95, 51.93],
  ['X', 'Someone Else', C, 'ZZ', 'BEEF BURGER 150G', 1, 'EA', 1, 1]];
const ctx = { SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => ({ getDataRange: () => ({ getValues: () => rows }) }) }) } };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/invoice-processor/column-shift.gs', 'utf8'), ctx);
const run = (items, supplier = F) => { const j = { supplier, items: JSON.parse(JSON.stringify(items)) }, notes = []; ctx.normalizeShiftedLines_(j, notes); return { j, notes, items: j.items.map(i => Array.isArray(i) ? i.slice(0, 6) : i) }; };

// As returned by the model (rebuilt from the sheet rows it wrote) -> as printed on the PDF.
const cases = { S361830: [[['BEEF BURGER 150G', 30, 1, 'ea', 2.75, 82.5, 0], ['PORK BELLY SKIN ON BONELESS - KG', 13.82, 'kg', 19.9, 275.02, 'PBELOUT', 0]],
                          [['BEEF BURGER 150G', 30, 'ea', 2.75, 82.5, 'BB150'], ['PORK BELLY SKIN ON BONELESS - KG', 13.82, 'kg', 19.9, 275.02, 'PBELOUT']]],
  S365977: [[['BEEF BURGER 150G', 30, 1, 'EA', 2.75, 82.5], ['Carton', 1, 1, 'EA', 0, null], ['Carton', 0, 1, 'EA', 0, ''], ['PORK MINCE', 3, 1, 'KG', 12.95, 38.85]],
            [['BEEF BURGER 150G', 30, 'EA', 2.75, 82.5, 'BB150'], ['Carton', 1, 'EA', 0, 0, ''], ['Carton', 0, 'EA', 0, 0, ''], ['PORK MINCE', 3, 'KG', 12.95, 38.85, 'PMIN']]],
  S370725: [[['BEEF BURGER 150G', 40, 1, 'EA', 2.75, 110], ['Carton', 1, 1, 'EA', 0], ['Carton', 0, 1, 'EA', 0]],
            [['BEEF BURGER 150G', 40, 'EA', 2.75, 110, 'BB150'], ['Carton', 1, 'EA', 0, 0, ''], ['Carton', 0, 'EA', 0, 0, '']]],
  S375877: [[['BEEF BURGER 150G', 50, 1, 'ea', 2.75, 137.5], ['Carton', 1, 1, 'ea', 0, ''], ['Carton', 0, 1, 'ea', 0, '']],
            [['BEEF BURGER 150G', 50, 'ea', 2.75, 137.5, 'BB150'], ['Carton', 1, 'ea', 0, 0, ''], ['Carton', 0, 'ea', 0, 0, '']]],
  S407382: [[['BEEF BURGER 150G', 70, 1, 'ea', 2.75, 192.5], ['CHICKEN TENDERLOIN - KG', 5.02, 1, 'kg', 14.95, 75.05], ['Carton', 1, 1, 'ea', 0, ''], ['Carton', 0, 1, 'ea', 0, ''], ['FREIGHT TAS FRESHLINE HOBART EASTERN SHORE', 1, 1, 'ea', 3.75, 3.75]],
            [['BEEF BURGER 150G', 70, 'ea', 2.75, 192.5, 'BB150'], ['CHICKEN TENDERLOIN - KG', 5.02, 'kg', 14.95, 75.05, 'CTDR'], ['Carton', 1, 'ea', 0, 0, ''], ['Carton', 0, 'ea', 0, 0, ''], ['FREIGHT TAS FRESHLINE HOBART EASTERN SHORE', 1, 'ea', 3.75, 3.75, 'FRTHES']]] };
let fixed = 0, total = 0;
for (const [n, [got, want]] of Object.entries(cases)) { const r = run(got); assert.deepEqual(r.items, want, n); assert(!r.j.force_check, n); fixed += +r.notes[0].split(' ')[0]; r.items.forEach(i => { total += i[4]; }); }
assert.equal(fixed, 16); assert.equal(total.toFixed(2), (722.65 + 275.02).toFixed(2));
assert.equal(run(cases.S361830[0]).j.items[0][6], 0, 'the deposit slot is left alone');

// Left exactly as read: normal lines, ALM's printed columns, a blank price, a numeric unit with a real price, text numbers.
const same = [['BEEF BURGER 150G', 60, 'EA', 2.75, 165, 'BB150', 0], ['COYOTE TEQUILA 700ML', '.1', 'case', 537.24, 49.26, '586666', 0, 12], ['LPG Bulk LT', 428.3, 'LT', null, 0, ''],
  ['PORK MINCE', 4.01, '3.32', 12.95, 51.93, 'PMIN'], ['Milk', '2', 'ea', '3.50', '7.00', '018050'], ['Rolls', 12, 'ea', 0, 0, 2437], ['Thing', 1, 1, 12.5, 12.5, '']];
const s = run(same); assert.deepEqual(s.j.items, same); assert.deepEqual(s.notes, []); assert(!s.j.force_check);
// Named fields work the same way.
const o = run([{ description: 'PORK MINCE', qty: 3, unit: 1, unit_price: 'KG', line_total: 12.95, item_code: 38.85 }]).j.items[0];
assert.deepEqual([o.unit, o.unit_price, o.line_total, o.item_code], ['KG', 12.95, 38.85, 'PMIN']);
// Shifted but the sums don't close, or no total to check against: left as read, invoice marked CHECK.
for (const bad of [['BEEF BURGER 150G', 30, 1, 'ea', 2.75, 99], ['BEEF BURGER 150G', 30, 1, 'ea', 2.75, ''], ['BEEF BURGER 150G', 30, 1, 'ea', 2.75, 'BB150'], ['X', 'lots', 1, 'ea', 2, 2]]) {
  const r = run([bad]); assert.deepEqual(r.j.items, [bad]); assert.equal(r.j.force_check, true); assert(/could not be settled/.test(r.notes[0])); }
// A code is only restored for the same supplier, and never from an unsound row.
assert.equal(run([['BEEF BURGER 150G', 30, 1, 'ea', 2.75, 82.5]], 'Another Butcher').items[0][5], '');
assert.equal(run([['pork  mince', 3, 1, 'KG', 12.95, 38.85]]).items[0][5], 'PMIN');
ctx.normalizeShiftedLines_(null, []); ctx.normalizeShiftedLines_({ items: [] }, []); ctx.normalizeShiftedLines_({ items: [null, ['a']] }, []);
// The processor's own files must not already use these names.
const dir = __dirname + '/../apps-script/invoice-processor/', names = t => [...t.matchAll(/^(?:function|var) (\w+)/gm)].map(m => m[1]);
const others = fs.readdirSync(dir).filter(f => /\.gs$/.test(f) && f !== 'column-shift.gs').flatMap(f => names(fs.readFileSync(dir + f, 'utf8')));
assert.deepEqual(names(fs.readFileSync(dir + 'column-shift.gs', 'utf8')).filter(n => others.includes(n)), [], 'name clash');
assert(/normalizeShiftedLines_\(result, notes\);\n(.*\n)?\s*if \(typeof normalizeAlm_/.test(fs.readFileSync(dir + 'Code.gs', 'utf8')), 'runs before the ALM check');

if (process.argv[2]) {   // every real line, fed back through as the model would have sent it
  const all = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).slice(1), num = v => /^-?\d*\.?\d+$/.test(v) ? Number(v) : v, hit = [];
  all.forEach((r, i) => { const li = [r[4], num(r[5]), num(r[6] || ''), num(r[7] || ''), num(r[8] || ''), num(r[3] || '')], was = JSON.stringify(li), j = { supplier: r[1], items: [li] };
    ctx.normalizeShiftedLines_(j, []); if (JSON.stringify(li) !== was || j.force_check) hit.push(i + 2); });
  console.log('real lines checked:', all.length, 'touched rows:', hit.join(' '));
}
console.log('column shift: all checks pass');
