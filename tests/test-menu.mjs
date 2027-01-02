/* NODE_FROM=<folder with node_modules>/x.js PGLITE_FROM=<same> [ROWS=<json array of sales rows> NOW=<iso time>] node tests/test-menu.mjs
   The home page, the shared menu and "view as", on every page, through the real SQL.
   The point of it: what the owner sees when viewing as a role is what a real login set up that way sees, page for page.
   Made-up rows by default. ROWS: real sales lines [timestamp, date, venue, category, department, item, qty, sales]. */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert';
import { base, files, O, F, K, N } from './test-view-as.mjs';
const need = createRequire(process.env.NODE_FROM), { JSDOM, VirtualConsole } = need('jsdom'), { PGlite } = need('@electric-sql/pglite');
const root = new URL('..', import.meta.url).pathname, rd = f => fs.readFileSync(root + f, 'utf8');
const G = O.slice(0, -1) + 5, KEY = 'sb-avnxhtuopruolpwzmgdl-auth-token', MENU = rd('menu.js');
const real = process.env.ROWS && JSON.parse(fs.readFileSync(process.env.ROWS, 'utf8')), NOW = process.env.NOW || null;
const V = { 'Red Square Cambridge': 1, 'Luma Kitchen': 2, 'Red Square Glenorchy': 3 };

const db = new PGlite(); await db.exec(base); for (const f of [...files, 'view-as']) await db.exec(rd(`supabase/${f}.sql`));
const today = NOW ? NOW.slice(0, 10) : new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Hobart' }).format(new Date());
await db.exec(`insert into auth.users values ('${O}'),('${F}'),('${K}'),('${N}'),('${G}');
  insert into app_users(user_id, display_name, role) values ('${O}','Adrian','owner'),('${F}','Fay','foh'),('${K}','Kit','chef'),('${G}','Gus','foh');
  insert into user_venues values ('${F}',1),('${K}',1),('${K}',2),('${G}',3);
  insert into team_access values ('${F}',1,'FOH'),('${K}',1,'Kitchen'),('${K}',2,'BOH'),('${G}',3,'FOH');
  insert into venue_targets values (1,30,1);
  insert into roster_teams(venue_id,area,label,lead,email,sort_order,sales_basis,budget_pct,thin_above,heavy_below) values
    (1,'FOH','Front of house','Tee','t@x.au',1,'all',16,200,80),(1,'Kitchen','Kitchen','Kay',null,2,'food',13,200,80);
  delete from special_days;
  insert into roster_shifts(deputy_id,shift_date,venue_id,area,employee,starts,ends,hours,cost)
    select row_number() over (), d::date, v, a, 'P'||k, d+time '08:00', d+time '16:00', 7.5, 200+k
    from generate_series('${today}'::date, '${today}'::date+20, interval '1 day') d, generate_series(1,2) k, (values (1,'FOH'),(1,'Kitchen'),(3,'FOH')) t(v,a);
  insert into shifts(shift_date,venue_id,kind,area,employee,starts,ends,hours,cost,cost_basis) select d::date, v, 'shift', 'FOH', 'Paid '||v, '08:00','16:00',7.5,250,'final'
    from generate_series('${today}'::date-40, '${today}'::date, interval '1 day') d, generate_series(1,3) v;
  insert into item_map values ('a','A'); insert into sales_overrides values (1,'item','Chips','Kitchen requests',null,null);`);
if (real) {
  const q = v => v === '' || v == null ? '' : '"' + String(v).replace(/"/g, '""') + '"';
  await db.query(`copy sales_lines(ts,trade_date,venue_id,category,department,item,qty,sales) from '/dev/blob' with (format csv)`, [], { blob: new Blob([real.filter(r => (r[5] || '').trim() && r[1] <= today).map(r => [r[0], r[1], V[r[2]], q(r[3]), q(r[4]), q(r[5]), r[6] || 0, r[7] || 0].join(',')).join('\n')]) });
} else await db.exec(`insert into sales_lines(ts,trade_date,venue_id,category,department,item,qty,sales)
  select d+b*interval '30 min'+interval '7 min', d::date, v, case when b%2=0 then 'Beverage' else 'Food' end, case when b%2=0 then 'Coffee / Tea' else 'Kitchen' end, (case when b%2=0 then 'Flat White ' else 'Toastie ' end)||v, 1+b%3, (10+b)*v
  from generate_series('${today}'::date-70, '${today}'::date, interval '1 day') d, generate_series(16,29) b, generate_series(1,3) v;`);
await db.exec('insert into daily_venue_sales select trade_date, venue_id, sum(sales) from sales_lines group by 1,2');

/* The database as the API presents it: one question at a time, as the login, with the view-as line if the page sent one. */
const SQL = { me: ['me()'], sales_start: ['sales_start()'], sales_days: ['sales_days($1::date[])', a => ['{' + a.p_days.join(',') + '}']], sales_wages: ['sales_wages($1::date)', a => [a.p_from]],
  log_view: ['log_view($1)', a => [a.p_page]], roster_teams_mine: ['roster_teams_mine()'], roster_check: ['roster_check($1::date,$2::smallint,$3)', a => [a.p_monday, a.p_venue, a.p_area]],
  roster_combined: ['roster_combined($1::date,$2::smallint)', a => [a.p_monday, a.p_venue]], supplier_start: ['supplier_start()'], supplier_invoices: ['supplier_invoices()'], supplier_lines: ['supplier_lines()'] };
let chain = Promise.resolve(), calls = [], failMe = false, dropView = false;
const ask = (uid, view, name, args) => chain = chain.then(async () => {
  calls.push([name, view || '', uid.slice(-1)]);
  if (name === 'me' && failMe) return { data: null, error: { message: 'offline' } };
  const [fn, arg] = SQL[name] || []; if (!fn) return { data: null, error: { message: 'no such function ' + name } };
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)`, [uid, JSON.stringify(view && !dropView ? { 'x-view-as': view } : {})]);
  await db.exec('set role authenticated');
  try { return { data: (await db.query(`select ${fn} x`, arg ? arg(args) : [])).rows[0].x, error: null }; } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; } finally { await db.exec('reset role'); } });

const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, what, ms = 60000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('never happened: ' + what); await wait(15); } await wait(40); };
/* Open a page. uid: who the browser is signed in as. view: what the tab holds in "rs-view-as". menu: when menu.js arrives. */
async function open(file, { uid = null, view = '', store = {}, menu = 'early' } = {}) {
  const errs = [], sent = { rest: undefined, auth: undefined }; let cb, who = uid;
  const vc = new VirtualConsole(); vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const d = new JSDOM(rd(file), { url: 'https://x.test/' + file, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) {
    if (NOW) { const R = w.Date, off = new Date(NOW) - Date.now(); w.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + off); } static now() { return R.now() + off; } }; }
    w.Headers = Headers; w.TextEncoder = TextEncoder; w.fetch = async u => { errs.push('the page went to the network: ' + u); throw new Error('no network'); };
    for (const k in store) w.localStorage.setItem(k, store[k]); if (view) w.sessionStorage.setItem('rs-view-as', view);
    if (uid && !store[KEY]) w.localStorage.setItem(KEY, JSON.stringify({ user: { id: uid }, refresh_token: 'r' }));
    w.addEventListener('error', e => errs.push(e.message)); w.setInterval = () => 1;
    for (const n of ['wage', 'other', 'email', 'pw']) Object.defineProperty(w.HTMLFormElement.prototype, n, { get() { return this.elements[n]; }, configurable: true });   // browsers give a form's fields by name; the stand-in browser doesn't
    w.supabase = { createClient(url, key, opts) {
      /* What the page's own code would put on a question to the database, and on a sign-in call */
      let line = null;
      if (opts && opts.global && opts.global.fetch) { const keep = w.fetch, seen = {}; w.fetch = async (u, o) => { seen[u.includes('/rest/v1/') ? 'rest' : 'auth'] = new Headers(o.headers).get('x-view-as'); return {}; };
        opts.global.fetch(url + '/rest/v1/rpc/me', { headers: { apikey: key } }); opts.global.fetch(url + '/auth/v1/token', { headers: { apikey: key } }); w.fetch = keep; Object.assign(sent, seen); line = seen.rest; }
      return { rpc: (n, a) => ask(who, line, n, a), auth: {
        onAuthStateChange: f => { cb = f; setTimeout(() => f('INITIAL_SESSION', who && { user: { id: who } }), 0); },
        signOut: async () => { who = null; cb('SIGNED_OUT', null); return {}; },
        signInWithPassword: async c => { if (c.password !== 'ok') return { error: { status: 400 } }; who = c.email; w.localStorage.setItem(KEY, JSON.stringify({ user: { id: who }, refresh_token: 'r' })); cb('SIGNED_IN', { user: { id: who } }); return {}; } } }; } };
    const ap = w.Element.prototype.append; w.Element.prototype.append = function (...n) { for (const x of n) if (x.src && /supabase/.test(x.src)) { assert(x.integrity); setTimeout(() => x.onload(), 0); return; } return ap.apply(this, n); };
    if (menu === 'early') w.eval(MENU);
  } });
  const w = d.window, $ = id => w.document.getElementById(id), txt = el => el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  return { w, errs, sent, $, file, app: () => $('app'), text: () => txt($('app')),
    links: () => [...w.document.querySelectorAll('#rs-menu a:not(.rsm-brand)')].map(a => a.textContent + (a.className === 'on' ? '*' : '')),
    banner: () => txt($('rs-view')), pill: () => { const b = $('rsm-pill'); return b ? (b.className === 'on' ? 'on: ' : 'off: ') + txt(b) : ''; }, held: () => w.sessionStorage.getItem('rs-view-as') || '',
    lateMenu: () => w.eval(MENU), stores: () => ({ ...w.localStorage }) };
}
const clean = h => h.replace(/ data-[a-z]+="\d{13}"/g, '');
const idle = p => until(() => true, 'x');

// 1. The front door opens the login's first section. Nothing else is on it.
const door = async (o, what) => { const q = await open('index.html', o); await until(what(q), 'front door ' + JSON.stringify(o).slice(0, 60)); assert.deepEqual(q.errs, []); return q; };
let p = await door({ uid: O }, q => () => /Opening Sales/.test(q.text())); assert.equal(p.$('rs-menu'), null); assert.equal(p.sent.rest, undefined, 'no view-as line unless one is chosen');
// staff land on their buying page, every time; so does the owner when viewing as them
p = await door({ uid: G }, q => () => /Opening Glenorchy HQ/.test(q.text())); p = await door({ uid: F }, q => () => /Opening Cambridge Central/.test(q.text())); p = await door({ uid: K }, q => () => /Opening Cambridge Central/.test(q.text()));
p = await door({ uid: G, store: { ['rs-me:' + G + ':']: JSON.stringify({ at: Date.now(), owner: false, sections: ['sales', 'hq'] }) } }, q => () => /Opening Glenorchy HQ/.test(q.text()));
p = await door({ uid: O, store: { ['rs-me:' + O + ':']: JSON.stringify({ at: Date.now(), owner: true, sections: ['sales', 'roster', 'central', 'hq', 'money'] }) } }, q => () => /Opening Sales/.test(q.text()));
p = await door({ uid: O, view: 'foh:3' }, q => () => /Opening Glenorchy HQ/.test(q.text())); assert.deepEqual([p.sent.rest, p.sent.auth], ['foh:3', null], 'the line goes to the database and not to the sign-in service');
// already signed in and the landing place is known: no question asked, no sign-in code waited for
calls = []; p = await door({ uid: O, store: { ['rs-me:' + O + ':']: JSON.stringify({ at: Date.now(), sections: ['roster', 'money'] }) } }, q => () => /Opening Roster/.test(q.text())); assert.equal(calls.length, 0);
// but a kept answer that is old, or has no date, is asked for again first
for (const at of [undefined, Date.now() - 13 * 3600 * 1000 - (NOW ? Date.now() - new Date(NOW) : 0)]) { calls = []; p = await door({ uid: O, store: { ['rs-me:' + O + ':']: JSON.stringify({ at, sections: ['roster', 'money'] }) } }, q => () => /Opening Sales/.test(q.text())); assert.deepEqual(calls.map(c => c[0]), ['me']); }
// a shared device left idle goes back to the sign-in instead
p = await door({ uid: O, store: { ['rs-me:' + O + ':']: JSON.stringify({ at: Date.now(), sections: ['sales'] }), 'bg-shared': '1', 'bg-seen': String(Date.now() - 16 * 60000 - (NOW ? 0 : 0)) } }, q => () => q.$('signin') || /Opening/.test(q.text()));
if (!NOW) assert(p.$('signin'), 'idle shared device signs out');
// signed in but never set up, and a view that opens nothing
p = await door({ uid: N }, q => () => /isn't set up/.test(q.text())); assert.deepEqual(p.links(), []); assert(/Sign out/.test(p.text()));
p = await door({ uid: O, view: 'boss:1' }, q => () => /opens nothing/.test(q.text()) && q.banner()); assert.match(p.banner(), /couldn't be read/); assert.equal(p.$('rs-view').className, 'bad');
// signing in
p = await open('index.html'); await until(() => p.$('signin'), 'sign-in form'); assert.equal(p.$('rs-menu'), null);
const form = async (q, email, pw) => { await until(() => q.$('signin') && !q.w.document.querySelector('#signin button').disabled, 'form'); const f = q.$('signin'); f.elements.email.value = email; f.elements.pw.value = pw; f.dispatchEvent(new q.w.Event('submit', { cancelable: true })); };
await form(p, O, 'no'); await until(() => /don't match/.test(p.text()), 'wrong password'); await form(p, O, 'ok'); await until(() => /Opening Sales/.test(p.text()), 'signed in');
p = await open('index.html'); await form(p, G, 'ok'); await until(() => /Opening Glenorchy HQ/.test(p.text()), 'staff signed in');
for (const k of ['sales.html', 'roster-check.html', 'order-builder.html', 'glenorchy-hq.html', 'suppliers.html', 'staff-explorer.html', 'payables.html', 'kpi.html']) assert(fs.existsSync(root + k), k + ' exists');
for (const m of [...MENU.matchAll(/"([a-z-]+\.html)"/g), ...rd('index.html').matchAll(/"([a-z-]+\.html)"/g)]) assert(fs.existsSync(root + m[1]), m[1] + ' exists');

// 2. One bar on every page: the menu, and behind the name one panel with view as, the old pages and sign out
const drawn = q => () => /Products \(/.test(q.text()) && q.app().style.opacity !== '0.45' && !q.w.eval('UPDATING');
const sales = async (uid, view, store, more) => { const q = await open('sales.html', { uid, view, store, ...more }); await until(drawn(q), 'sales ' + uid.slice(-1) + view); q.w.eval("setPeriod('week')"); await until(drawn(q), 'week'); return q; };
const panel = q => { if (!q.$('rs-panel')) q.$('rsm-me').click(); const r = { view: !!q.$('rsm-go'), more: [...q.w.document.querySelectorAll('#rs-panel .rsm-more a')].map(a => a.textContent), out: !!q.$('rsm-out') }; q.$('rsm-no').click(); assert.equal(q.$('rs-panel'), null); return r; };
const tick = (q, sel) => { const el = q.w.document.querySelector(sel); el.checked = true; el.dispatchEvent(new q.w.Event('change', { bubbles: true })); };
const own = await sales(O, ''); await until(() => own.links().length > 1, 'menu');
assert.deepEqual(own.links(), ['Sales*', 'Roster', 'Central', 'HQ', 'Money']); assert.equal(own.$('rsm-me').textContent.trim(), 'Adrian ▾'); assert.equal(own.banner(), ''); assert.equal(own.pill(), 'off: View as');
assert.deepEqual(panel(own), { view: true, more: ['Staff & Wastage Explorer', 'Invoices to pay', 'KPI dashboard'], out: true });
assert.deepEqual([...own.w.document.body.classList].sort(), ['rs-on', 'rs-sales']); assert.match(own.$('rsm-css').textContent, /body\.rs-on>header h1[^{]*\{display:none!important\}/);
assert.equal(own.w.eval('VENUES.length'), 3); assert(own.w.eval('SHIFTS.length') > 0, 'the owner gets wages');
const snap = own.stores()['se-snap-v1-db']; assert(snap, 'the owner keeps a copy for an instant open');
// the pill, first time: nobody remembered, so it opens the chooser
own.$('rsm-pill').click(); assert.equal(own.held(), ''); assert(own.$('rsm-go').disabled); tick(own, 'input[name="rsm-role"][value="foh"]'); assert(own.$('rsm-go').disabled, 'a role alone is not enough');
tick(own, 'input[name="rsm-venue"][value="1"]'); tick(own, 'input[name="rsm-venue"][value="2"]'); assert(!own.$('rsm-go').disabled); own.$('rsm-go').click(); assert.equal(own.held(), 'foh:1,2'); assert.equal(own.stores()['rs-view-last'], 'foh:1,2'); own.w.sessionStorage.removeItem('rs-view-as');
// after that the pill is a plain on and off
own.$('rsm-pill').click(); assert.equal(own.held(), 'foh:1,2', 'one click turns the last person back on'); own.w.sessionStorage.removeItem('rs-view-as'); own.w.localStorage.removeItem('rs-view-last');
// viewing: the banner is what the database said, with the way back
p = await sales(O, 'chef:2', own.stores()); await until(() => p.pill(), 'pill'); assert.equal(p.pill(), 'on: As Head chef · Luma ✕'); assert.equal(p.banner(), '', 'no bar, only the pill'); assert.deepEqual(p.links(), ['Central', 'Sales*']);
assert.deepEqual(panel(p), { view: true, more: [], out: true }, 'no old pages while viewing as staff');
p.$('rsm-me').click(); assert(p.w.document.querySelector('input[name="rsm-role"][value="chef"]').checked && p.w.document.querySelector('input[name="rsm-venue"][value="2"]').checked, 'the chooser shows who is on'); p.$('rsm-no').click();
p.$('rsm-pill').click(); assert.equal(p.held(), '', 'the pill turns it off');
p = await sales(O, 'foh:1,2', own.stores()); await until(() => p.pill(), 'pill'); assert.equal(p.pill(), 'on: As FOH manager · Cambridge + Luma ✕');
// a real staff login: no view as, no old pages, and a stray choice is ignored by the database and dropped by the menu
p = await sales(F, 'chef:1,2,3'); await until(() => p.links().length > 1 && !p.held(), 'stale choice dropped'); assert.deepEqual(p.links(), ['Central', 'Sales*', 'Roster']); assert.equal(p.banner(), ''); assert.equal(p.pill(), '', 'staff have no pill'); assert.equal(p.$('rsm-me').textContent.trim(), 'Fay ▾');
assert.deepEqual(panel(p), { view: false, more: [], out: true }); assert.equal(p.w.eval('VENUES.join()'), 'Red Square Cambridge');

// 3. Things going wrong are said out loud, never shown as a normal view
dropView = true; p = await sales(O, 'chef:2'); await until(() => p.banner(), 'line lost'); assert.match(p.banner(), /didn't reach the database\. This is your own view/); assert.equal(p.$('rs-view').className, 'bad'); assert.equal(p.pill(), ''); dropView = false;
p.$('rsm-back').click(); assert.equal(p.held(), '');

// 4. Signing out from the menu uses the page's own sign-out: screen cleared, nothing kept, bar gone, page back to how it was
p = await sales(O, ''); await until(() => p.$('rsm-me'), 'menu'); p.w.sessionStorage.setItem('rs-view-as', 'chef:1'); p.$('rsm-me').click(); p.$('rsm-out').click(); await until(() => p.$('signin'), 'signed out');
assert.equal(p.$('rs-menu'), null); assert.equal(p.$('rs-view'), null); assert.equal(p.$('rs-panel'), null); assert.equal(p.w.document.body.className.trim(), ''); assert.equal(p.held(), '', 'signing out drops the choice');
assert(!Object.keys(p.stores()).some(k => k.startsWith('rs-me:') || k === KEY || k.startsWith('se-snap') || k === 'rs-view-last'), 'nothing kept'); assert.equal(p.w.eval('ROWS.length'), 0);
await form(p, F, 'ok'); await until(drawn(p), 'the next person'); await until(() => p.links().length > 1, 'their menu'); assert.equal(p.$('rsm-me').textContent.trim(), 'Fay ▾'); assert.equal(p.w.eval('VENUES.join()'), 'Red Square Cambridge');
const rout = await open('roster-check.html', { uid: F }); await until(() => rout.$('rsm-me'), 'roster menu'); rout.$('rsm-me').click(); rout.$('rsm-out').click(); await until(() => rout.$('f'), 'roster signed out'); assert.equal(rout.$('rs-menu'), null);

// 5. The menu arriving after the page, and the page without the menu at all
p = await sales(O, '', {}, { menu: 'never' }); assert.equal(p.$('rs-menu'), null); assert.equal(p.w.document.body.className.trim(), '', 'without the menu the page keeps its own title and sign-out');
p.lateMenu(); await until(() => p.links().length > 1, 'late menu'); assert.deepEqual(p.links(), ['Sales*', 'Roster', 'Central', 'HQ', 'Money']);
const kept = p.stores();
// no answer from the database: the menu it drew last time still shows
failMe = true; p = await open('roster-check.html', { uid: O, store: kept }); await until(() => p.links().length > 1, 'menu from the kept answer'); assert.deepEqual(p.links(), ['Sales', 'Roster*', 'Central', 'HQ', 'Money']);
const cold = await open('sales.html', { uid: O }); await until(() => cold.$('rs-menu'), 'bare menu'); assert.deepEqual(cold.links(), ['Sales*']); assert.deepEqual(panel(cold), { view: false, more: [], out: true }); failMe = false;

// 7. Sales, viewing as, against the real login
for (const [who, view, venues] of [[G, 'foh:3', 'Red Square Glenorchy'], [K, 'chef:1,2', 'Red Square Cambridge,Luma Kitchen'], [F, 'foh:1', 'Red Square Cambridge']]) {
  calls = []; const his = await sales(O, view, own.stores()), mine = await sales(who, '');
  assert.equal(clean(his.app().innerHTML), clean(mine.app().innerHTML), 'sales for ' + view); assert.equal(his.$('filters').innerHTML, mine.$('filters').innerHTML);
  assert.equal(his.w.eval('VENUES.join()'), venues); assert.equal(his.w.eval('SHIFTS.length'), 0, 'no wages'); assert(his.w.eval('ROWS.length>0&&ROWS.every(r=>VENUES.indexOf(r.venue)>=0)'));
  assert(!his.w.eval('OWNER')); assert.match(his.pill(), /^on: As /); assert.equal(his.banner(), ''); assert.deepEqual(his.links(), mine.links()); assert.deepEqual(his.links(), view === 'foh:3' ? ['HQ', 'Sales*'] : ['Central', 'Sales*', 'Roster']);
  assert(calls.filter(c => c[2] === '1').every(c => c[1] === view), 'every question carried the line'); assert(!calls.some(c => c[0] === 'sales_wages'), 'wages are not even asked for');
  assert.equal(his.stores()['se-snap-v1-db'], snap, 'the owner\'s kept copy is neither used nor replaced');
  // the venue's week on their screen is the same figure the owner sees for that venue
  const byDay = (q, ven) => q.w.eval(`(function(){ const m={}; ROWS.filter(r=>VENUES.indexOf(r.venue)>=0&&(${JSON.stringify(ven)}.indexOf(r.venue)>=0)).forEach(r=>{ m[r.day]=(m[r.day]||0)+r.sales; }); return JSON.stringify(Object.keys(m).sort().map(k=>[k,m[k].toFixed(2)])); })()`);
  assert(JSON.parse(byDay(his, venues.split(','))).length >= 7); assert.equal(byDay(his, venues.split(',')), byDay(own, venues.split(',')), 'day by day, their figures are the owner\'s figures for ' + venues);
  assert.deepEqual([...his.errs, ...mine.errs], []); }
assert.deepEqual(own.errs, []);

// 8. Roster
const roster = async (uid, view) => { const q = await open('roster-check.html', { uid, view }); await until(() => !/Loading/.test(q.text()) && q.text().length > 20, 'roster ' + uid.slice(-1) + view); await idle(); assert.deepEqual(q.errs, []); return q; };
const ro = await roster(O, ''); assert.deepEqual(ro.links(), ['Sales', 'Roster*', 'Central', 'HQ', 'Money']); assert.match(ro.text(), /Kay/); assert.match(ro.text(), /Tee/);
for (const [who, view, yes, no] of [[K, 'chef:1,2', /Cambridge kitchen/i, /front of house/i], [F, 'foh:1', /front of house/i, /Cambridge kitchen/i]]) {
  const his = await roster(O, view), mine = await roster(who, ''); assert.equal(his.app().innerHTML, mine.app().innerHTML, 'roster for ' + view); assert.match(his.text(), yes); assert(!no.test(his.text()), 'not the other team'); assert.match(his.pill(), /^on: As /); assert.deepEqual(his.links(), ['Central', 'Sales', 'Roster*']); }
const rg = await roster(O, 'foh:3'), rg2 = await roster(G, ''); assert.match(rg.text(), /isn't set up with a team/); assert.equal(rg.app().innerHTML, rg2.app().innerHTML);

// 9. Money: the owner's login only, and that includes the owner viewing as someone
const money = async (uid, view) => { const q = await open('suppliers.html', { uid, view }); await until(() => /owner's login only/.test(q.text()), 'money ' + uid.slice(-1) + view); return q; };
const mo = await money(O, 'foh:1'), mo2 = await money(F, ''); assert.equal(mo.app().innerHTML, mo2.app().innerHTML); assert.deepEqual(mo.links(), ['Central', 'Sales', 'Roster']); assert.equal(mo.pill(), 'on: As FOH manager · Cambridge ✕'); assert(!/\$\d/.test(mo.text()));
const mown = await open('suppliers.html', { uid: O }); await until(() => mown.links().length > 1, 'money menu'); assert.deepEqual(mown.links(), ['Sales', 'Roster', 'Central', 'HQ', 'Money*']);

// 10. Cambridge Central and Glenorchy HQ: old pages with no sign-in, wearing the same bar from the answer kept on the device
const old = async (file, { uid = null, view = '', store = {} } = {}) => { const html = rd(file).replace(/<script>[\s\S]*?<\/script>/g, ''); assert(/<script async src="menu\.js" data-page="(hq|central)"><\/script>/.test(html), file + ' loads the menu');
  const d = new JSDOM(html, { url: 'https://x.test/' + file, runScripts: 'outside-only', virtualConsole: new VirtualConsole(), beforeParse(w) { for (const k in store) w.localStorage.setItem(k, store[k]); if (uid) w.localStorage.setItem(KEY, JSON.stringify({ user: { id: uid }, refresh_token: 'r' })); if (view) w.sessionStorage.setItem('rs-view-as', view); } });
  const w = d.window, $ = id => w.document.getElementById(id); await wait(30); w.eval(MENU); await wait(30);
  return { w, $, links: () => [...w.document.querySelectorAll('#rs-menu a:not(.rsm-brand)')].map(a => a.textContent + (a.className === 'on' ? '*' : '')), banner: () => $('rs-view') ? $('rs-view').textContent.replace(/\s+/g, ' ').trim() : '', pill: () => { const b = $('rsm-pill'); return b ? (b.className === 'on' ? 'on: ' : 'off: ') + b.textContent.replace(/\s+/g, ' ').trim() : ''; }, held: () => w.sessionStorage.getItem('rs-view-as') || '', stores: () => ({ ...w.localStorage }) }; };
const meO = JSON.stringify((await ask(O, null, 'me')).data), meG = JSON.stringify((await ask(O, 'foh:3', 'me')).data);
for (const [file, page, mark] of [['glenorchy-hq.html', 'hq', 'HQ*'], ['order-builder.html', 'central', 'Central*']]) {
  let q = await old(file); assert.equal(q.$('rs-menu'), null, 'nobody signed in on this device: the page is as it always was'); assert.equal(q.w.document.body.className.trim(), '');
  q = await old(file, { uid: O, store: { ['rs-me:' + O + ':']: meO } }); assert.deepEqual(q.links(), ['Sales', 'Roster', 'Central', 'HQ', 'Money'].map(x => x + '*' === mark ? mark : x)); assert.deepEqual([...q.w.document.body.classList].sort(), ['rs-' + page, 'rs-on']);
  const css = q.$('rsm-css').textContent; for (const sel of [`body.rs-${page}>header a.hbtn[onclick="go('sales')"]`, `body.rs-${page}>header a.hbtn[onclick="go('order')"]`, `body.rs-${page}>header .brand::before`]) assert(css.includes(sel), sel);
  for (const sel of [`body.rs-${page}>header a.hbtn[onclick="go('sales')"]`, `body.rs-${page}>header a.hbtn[onclick="go('order')"]`, 'body.rs-on>header h1', `body.rs-${page}>header .brand`]) assert.equal(q.w.document.querySelectorAll(sel).length, 1, sel + ' matches the page as it is');
  q.$('rsm-me').click(); assert.equal(q.$('rsm-go'), null, 'no view as from a page the database does not guard'); assert.equal(q.w.document.querySelectorAll('#rs-panel .rsm-more a').length, 3);
  q.$('rsm-out').click(); assert.equal(q.$('rs-menu'), null); assert(!Object.keys(q.stores()).some(k => k === KEY || k.startsWith('rs-me:')), 'signed out of the device');
  q = await old(file, { uid: O, store: { ['rs-me:' + O + ':']: meO, 'bg-shared': '1', 'bg-seen': String(Date.now() - 16 * 60000) } }); assert.equal(q.$('rs-menu'), null, 'a shared device left idle shows no bar');
}
let hq = await old('glenorchy-hq.html', { uid: O, view: 'foh:3', store: { ['rs-me:' + O + ':foh:3']: meG } }); assert.deepEqual(hq.links(), ['HQ*', 'Sales']); assert.equal(hq.pill(), 'on: As FOH manager · Glenorchy ✕'); assert.match(hq.$('rsm-pill').title, /isn't behind the sign-in yet/); assert.equal(hq.banner(), '');
hq.$('rsm-pill').click(); assert.equal(hq.held(), '');
// a choice held in the tab with no kept answer for it: the pill still shows, so it can be turned off
hq = await old('glenorchy-hq.html', { uid: O, view: 'chef:3' }); assert.equal(hq.pill(), 'on: As Head chef ✕'); hq.$('rsm-pill').click(); assert.equal(hq.held(), '');

// 11. A staff member signing in at the front door lands on their buying page with the whole menu, though that page can't ask the database
p = await open('index.html'); await form(p, G, 'ok'); await until(() => /Opening Glenorchy HQ/.test(p.text()), 'staff lands'); const gKept = p.stores(); assert(gKept['rs-me:' + G + ':'], 'the front door keeps the answer for the menu');
hq = await old('glenorchy-hq.html', { store: gKept }); assert.deepEqual(hq.links(), ['HQ*', 'Sales']); assert.equal(hq.$('rsm-me').textContent.trim(), 'Gus ▾'); assert.equal(hq.pill(), '');
p = await open('index.html'); await form(p, F, 'ok'); await until(() => /Opening Cambridge Central/.test(p.text()), 'staff lands'); hq = await old('order-builder.html', { store: p.stores() }); assert.deepEqual(hq.links(), ['Central*', 'Sales', 'Roster']);

console.log('menu and view as: all checks pass' + (real ? ' on ' + real.length + ' real sales lines' : '')); process.exit(0);
