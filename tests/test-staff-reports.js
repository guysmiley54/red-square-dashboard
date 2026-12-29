/* OLD=<Code.gs before 29 Dec> TABS=<json {tab:[rows, header first]}> node tests/test-staff-reports.js
   The new writer against the old one on real tabs, then cut-off runs, retries and the time limit. */
process.env.TZ = 'Australia/Hobart'; const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync(__dirname + '/../apps-script/sales-feed/Code.gs', 'utf8'), p = n => String(n).padStart(2, '0');
class Sheet { constructor(g) { this.g = g.map(r => r.slice()); this.max = g.length; this.ops = 0; this.die = null; }
  getLastRow() { let n = this.g.length; while (n && this.g[n - 1].every(c => c === '')) n--; return n; } getLastColumn() { return this.g[0].length; } getMaxRows() { return this.max; }
  insertRowsAfter(a, n) { assert.equal(a, this.max); this.max += n; } setFrozenRows() {}
  tick(n) { this.ops++; if (this.die === n) throw new Error('CUT OFF'); }
  deleteRows(a, n) { this.tick('delete'); assert(a >= 2 && a + n - 1 <= this.max); this.g.splice(a - 1, n); this.max -= n; }
  getRange(r, c, h, w) { const t = this; assert(r + h - 1 <= Math.max(t.max, 1), 'outside the sheet'); return { getValues: () => Array.from({ length: h }, (_, i) => (t.g[r - 1 + i] || []).slice(c - 1, c - 1 + w)), setFontWeight() {}, getDisplayValues() { return this.getValues().map(r => r.map(c => c instanceof Date ? p(c.getDate()) + '/' : String(c).replace(/^0(\d:)/, '$1'))); },
    setValues(v) { t.tick('write'); v.forEach((x, i) => { const y = t.g[r - 1 + i] || (t.g[r - 1 + i] = Array(t.g[0].length).fill('')); x.forEach((z, k) => { y[c - 1 + k] = z; }); }); return this; }, clearContent() { t.tick('clear'); for (let i = 0; i < h; i++) t.g[r - 1 + i] = t.g[0].map(() => ''); } }; } }
function ctx(code) { const x = { console, Date, Logger: { log: m => x.L.push(m) }, L: [], P: {}, locked: false, Session: { getScriptTimeZone: () => '' }, Utilities: { formatDate: d => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), parseCsv: t => t.split('\n').map(r => r.split(',')) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => x.P[k] ?? null, setProperty: (k, v) => { x.P[k] = v; } }) }, LockService: { getScriptLock: () => ({ tryLock: () => !x.locked, releaseLock() {} }) }, SpreadsheetApp: { flush() {}, openById: () => x.ss } }; vm.createContext(x); vm.runInContext(code, x); return x; }
const N = ctx(src), norm = g => g.filter(r => r.some(c => c !== '')).map(r => r.map(c => c instanceof Date ? N.Utilities.formatDate(c) : String(c)).join('|'));
const book = sh => ({ getSheetByName: () => sh });

if (process.env.OLD) { const O = ctx(fs.readFileSync(process.env.OLD, 'utf8')), T = JSON.parse(fs.readFileSync(process.env.TABS)); let n = 0;
  for (const t in T) { const g = T[t].map((r, i) => i ? r.map((c, k) => k === 0 ? new Date(c + 'T00:00') : c) : r), days = [...new Set(T[t].slice(1).map(r => r[0]))].sort();
    for (const [a, b] of [[days.length - 7, days.length - 1], [days.length - 14, days.length - 8], [days.length >> 1, (days.length >> 1) + 6]]) { const rows = T[t].slice(1).filter(r => r[0] >= days[a] && r[0] <= days[b]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0);
      const s1 = new Sheet(g), s2 = new Sheet(g), t0 = Date.now(), A = (s1.max += rows.length, O.writeReport_(book(s1), t, g[0], rows)), B = N.writeReport_(book(s2), t, g[0], rows);
      assert.deepEqual({ ...B }, { ...A }); assert.deepEqual(norm(s2.g), norm(s1.g)); assert.equal(s2.max, s2.g.length); console.log(t, days[a], B.written, 'rows, same as the old way,', s2.ops, 'sheet calls'); n++; } } assert(n >= 12); }

const H = ['date', 'v'], day = d => '2026-12-' + p(d), mk = () => new Sheet([H, ...Array.from({ length: 20 }, (_, i) => [day(i + 1), 'old'])]), wk = [6, 7, 7, 8].map(d => [day(d), 'new']);
let s = mk(); s.die = 'delete'; assert.throws(() => N.writeReport_(book(s), 't', H, wk), /CUT OFF/); assert.equal(s.g.filter(r => r[1] === 'old').length, 20, 'nothing lost when cut off');
s.die = null; N.writeReport_(book(s), 't', H, wk); assert.equal(s.g.length, 1 + 17 + 4, 'and the next run puts it right'); const once = norm(s.g); N.writeReport_(book(s), 't', H, wk); assert.deepEqual(norm(s.g), once);
s = new Sheet([H]); N.writeReport_(book(s), 't', H, wk); assert.equal(s.g.length, 5);

// a report's own week, whenever it lands
const sent = d => String(+new Date(d)); for (const [k, d, w] of [['RR008', '2026-12-20T21:00', '2026-12-14'], ['MIR183', '2026-12-20T21:00', '2026-12-14'], ['MIR039', '2026-12-20T21:00', '2026-12-13'], ['MIR040', '2026-12-21T07:00', '2026-12-13'], ['RR008', '2026-12-22T07:00', '2026-12-14']]) assert.equal(N.reportStart_(k, sent(d)), w, k + d);
// lines from older checks never delete the days in between, and never double up
const HT = ['date', 'store', 'check_no', 'time', 'item'], ln = (d, c, t = '09:46', i = 'Tea') => [d, 'L', c, t, i]; s = new Sheet([HT, ...Array.from({ length: 20 }, (_, i) => ln(day(i + 1), 'x' + i))]);
const rep = [ln('2023-07-16', '1'), ln('2023-07-16', '1'), ln(day(13), 'late'), ln(day(13), 'x12'), ln(day(14), 'n'), ln(day(20), 'n')]; let o = N.writeReport_(book(s), 't', HT, rep, day(14));
assert.deepEqual({ ...o }, { written: 2, replaced: 7, older: 3 }); assert.equal(s.g.length, 1 + 13 + 3 + 2); assert(s.g.some(r => r[0] === day(5)) && s.g.some(r => r[0] === day(13) && r[2] === 'x12'));
const same = norm(s.g).sort(); o = N.writeReport_(book(s), 't', HT, rep, day(14)); assert.equal(o.older, 0); assert.deepEqual(norm(s.g).sort(), same);
assert.deepEqual({ ...N.writeReport_(book(s), 't', HT, [ln('2023-07-16', '1')], day(14)) }, { written: 0, replaced: 0, older: 0 }); assert.deepEqual(norm(s.g).sort(), same);

// the job: oldest first, remembers each email, retries what it couldn't read, stops in time
const mail = ids => ({ Users: { Messages: { list: () => ({ messages: ids.map(id => ({ id })) }), get: (_, id) => ({ internalDate: String(+new Date({ a: '2026-12-06T21:00', b: '2026-12-13T21:00', c: '2026-12-20T21:00', d: '2026-12-27T21:00' }[id])), payload: { filename: 'MIR040 ' + id + '.csv', body: { data: 'x' } } }) } } });
const csv = d => 'Store Name,Employee Discount,Discount Station,Trading Date,Check No,Discount Name,Discount Rate/Amount,Discount Amount\nLuma,Pat,1,' + p(d) + '/12/2026,55,Staff,10,2';
const h8 = ['date', 'store', 'employee', 'station', 'check_no', 'discount_name', 'rate', 'amount']; let read = [], fail = null, clock = 0;
N.Gmail = mail(['c', 'b', 'a']); N.ss = book(s = new Sheet([h8])); const real = N.Date; N.readAttachment_ = id => { read.push(id); clock += 90000; if (id === fail) throw new Error('blip'); return csv({ a: 1, b: 8, c: 15, d: 22 }[id]); };
fail = 'b'; N.processStaffReports(); assert.deepEqual(read, ['a', 'b', 'c']); assert.deepEqual(JSON.parse(N.P.staffReportsDone), ['a', 'c']);
read = []; fail = null; N.processStaffReports(); assert.deepEqual(read, ['b']); assert.equal(s.g.length, 4); read = []; N.processStaffReports(); assert.deepEqual(read, []);
N.P = {}; read = []; const base = 1e12; clock = 0; N.Date = class extends real { static now() { return base + clock; } }; N.ss = book(s = new Sheet([h8])); N.processStaffReports(); assert.deepEqual(read, ['a', 'b', 'c']); 
N.P = {}; read = []; clock = 0; N.Gmail = mail(['d', 'c', 'b', 'a']); N.processStaffReports(); assert.deepEqual(read, ['a', 'b', 'c'], 'no new email after the limit'); assert(N.L.some(l => /1 email\(s\) left/.test(l)));
N.locked = true; assert.throws(() => N.processStaffReports(), /not read/);
console.log('staff reports: all checks pass');
