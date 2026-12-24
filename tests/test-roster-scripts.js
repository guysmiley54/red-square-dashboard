/* node tests/test-roster-scripts.js   Runs the roster pull and refresh button against made-up Deputy data. */
process.env.TZ = 'Australia/Hobart';
const fs = require('fs'), vm = require('vm'), assert = require('assert'), dir = __dirname + '/../apps-script/sales-feed/';
const [code, ro, rr] = ['Code.gs', 'deputy-rosters.gs', 'roster-refresh.gs'].map(f => fs.readFileSync(dir + f, 'utf8'));
const names = s => [...s.matchAll(/^(?:function|var) (\w+)/gm)].map(m => m[1]);
const others = fs.readdirSync(dir).filter(f => !/^(deputy-rosters|roster-refresh)/.test(f)).flatMap(f => names(fs.readFileSync(dir + f, 'utf8')));
assert.deepEqual([...names(ro), ...names(rr)].filter(n => others.includes(n)), [], 'name clash');
const p = n => String(n).padStart(2, '0');
const fmt = (d, tz, f) => f.replace('yyyy', d.getFullYear()).replace('MM', p(d.getMonth() + 1)).replace('dd', p(d.getDate())).replace('HH', p(d.getHours())).replace('mm', p(d.getMinutes())).replace('ss', p(d.getSeconds()));
const calls = [], logs = [], props = {}, cache = {}; let held = 0, busy = false, status = 200, user = { id: 'a'.repeat(8) + '-aaaa-aaaa-aaaa-' + 'a'.repeat(12) }, role = [], team = [];
const store = { getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } };
const ctx = { console, Utilities: { formatDate: fmt }, Session: { getScriptTimeZone: () => 'Australia/Hobart' }, Logger: { log: x => logs.push(x) },
  PropertiesService: { getScriptProperties: () => store }, LockService: { getScriptLock: () => ({ tryLock: () => !busy && ++held, releaseLock: () => --held }) },
  CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
  ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }) },
  UrlFetchApp: { fetch: () => ({ getResponseCode: () => status, getContentText: () => JSON.stringify(user) }) } };
vm.createContext(ctx); [code, ro, rr].forEach(s => vm.runInContext(s, ctx));
const mon = ctx.dpWeekStart_(fmt(new Date(), '', 'yyyy-MM-dd'));
const at = (d, h) => { const [a, b, c] = ctx.dpAddDays_(mon, d).split('-'); return new Date(+a, b - 1, +c, h).getTime() / 1000; };
const E = { 7: 'Hourly', 8: 'Salaried' }; let id = 1;
const sh = (d, emp, co, o = {}) => ({ Id: id++, StartTime: at(d, 7), EndTime: at(d, 15), TotalTime: 7.5, Cost: emp == 8 ? 0 : 240, Employee: emp, EmployeeObject: { DisplayName: E[emp] }, OperationalUnitObject: { OperationalUnitName: 'FOH', Company: co }, Published: true, ...o });
let R = [];
for (let d = 0; d < 5; d++) R.push(sh(d, 8, 1));
for (let d = 0; d < 4; d++) R.push(sh(d + 7, 8, 2));
R.push(sh(8, 7, 1, { Published: false }), sh(1, 0, 3, { Open: true, Cost: 0 }), sh(2, 7, 4), sh(2, 7, 99), sh(2, 7, 1, { EndTime: 0 }), sh(33, 7, 1));
for (let i = 0; i < 600; i++) R.push(sh(i % 21, 7, 2));
ctx.dpPost_ = (path, b) => {
  if (/Company/.test(path)) return [{ Id: 1, CompanyName: 'Red Square Cambridge (x)' }, { Id: 2, CompanyName: 'Luma Kitchen' }, { Id: 3, CompanyName: 'Red Square Glenorchy (y)' }, { Id: 4, CompanyName: 'TasTAFE' }, { Id: 99, CompanyName: 'Elsewhere' }];
  if (/Roster/.test(path)) return R.slice(b.start, b.start + b.max);
  if (/Timesheet/.test(path)) return [{ Id: 1, Employee: 8, EmployeeAgreement: 80, Date: '2026-12-01' }, { Id: 2, Employee: 7, EmployeeAgreement: 70, Date: '2026-12-01', Cost: 200 }];
  if (/EmployeeAgreement/.test(path)) return [{ Id: 80, SalaryPayRule: 5 }, { Id: 70 }];
  if (/PayRules/.test(path)) return [{ Id: 5, RemunerationType: 2, AnnualSalary: 52000 }];
  throw path;
};
ctx.dpSalaryOverrides_ = () => []; ctx.sbProps_ = () => store;
ctx.sbFetch_ = (m, u, b) => { calls.push([m, u, b]); if (m !== 'get') return null;
  if (/^app_users/.test(u)) return role; if (/^team_access/.test(u)) return team;
  return [['Red Square Cambridge', 1], ['Luma Kitchen', 2], ['Red Square Glenorchy', 3]].map(([alias, venue_id]) => ({ alias, venue_id })); };

ctx.inspectRosters(); assert(!calls.some(c => c[0] !== 'get'), 'the inspect run must write nothing');
assert(logs.some(l => /"draft":1,"draftCosted":1/.test(l)), 'reports whether drafts carry a cost');
assert(!logs.some(l => /Hourly|Salaried/.test(l)), 'no names in the log');
ctx.pushRosters();
const rows = calls.filter(c => c[0] === 'post').flatMap(c => c[2]);
assert.equal(rows.length, R.length - 2); assert.equal(new Set(rows.map(r => r.deputy_id)).size, rows.length);
const wk = (a, b) => rows.filter(r => r.cost_source === 'salary' && r.shift_date >= ctx.dpAddDays_(mon, a) && r.shift_date <= ctx.dpAddDays_(mon, b)).reduce((s, r) => s + r.cost, 0);
assert.equal(wk(0, 6).toFixed(2), '1000.00'); assert.equal(wk(7, 13).toFixed(2), '1000.00');
const taf = rows.filter(r => r.kind === 'training'); assert(taf.length === 1 && taf[0].venue_id === 1);
assert.equal(rows.filter(r => r.is_open).length, 1); assert.equal(calls.at(-1)[0], 'delete'); assert.equal(held, 0);

// Refresh button
const JWT = 'aa.bb.cc', post = t => ctx.doPost({ postData: { contents: JSON.stringify({ token: t }) } });
const wrote = () => calls.filter(c => c[0] === 'post').length; let n = wrote();
assert.equal(post('junk').ok, false); status = 401; assert.equal(post(JWT).ok, false); status = 200;
assert.equal(post(JWT).ok, false, 'signed in but not a user'); role = [{ role: 'manager' }];
assert.equal(post(JWT).ok, false, 'a manager with no team'); assert.equal(wrote(), n, 'refused people never trigger a pull');
team = [{ area: 'FOH' }]; busy = true; assert.equal(post(JWT).error, 'busy'); busy = false;
setTimeout(() => {
  assert.equal(post(JWT).ok, true); assert(wrote() > n); n = wrote(); assert.equal(post(JWT).recent, true); assert.equal(wrote(), n);
  const k = calls.length; R = []; assert.throws(() => ctx.pushRosters(), /Kept what was there/); assert(!calls.slice(k).some(c => c[0] !== 'get')); assert.equal(held, 0);
  console.log('ALL PASS, roster scripts');
}, 5);
