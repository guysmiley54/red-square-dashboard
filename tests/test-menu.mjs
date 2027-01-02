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
    banner: () => txt($('rs-view')), hasSwitch: () => !!$('rsm-as'), held: () => w.sessionStorage.getItem('rs-view-as') || '',
    lateMenu: () => w.eval(MENU), stores: () => ({ ...w.localStorage }) };
}
const clean = h => h.replace(/ data-[a-z]+="\d{13}"/g, '');
const idle = p => until(() => true, 'x');

// 1. Home, as the owner
let p = await open('index.html', { uid: O }); await until(() => /Hi Adrian/.test(p.text()), 'owner home');
const tiles = q => [...q.w.document.querySelectorAll('a.tile b')].map(b => b.textContent);
assert.deepEqual(tiles(p), ['Sales', 'Roster', 'Cambridge Central', 'Glenorchy HQ', 'Money']); assert.deepEqual(p.links(), ['Home*', 'Sales', 'Roster', 'Central', 'HQ', 'Money']); assert(p.hasSwitch()); assert.equal(p.banner(), '');
assert.equal(p.w.document.querySelectorAll('table.as button').length, 6); assert.equal(p.w.document.querySelectorAll('ul.old a').length, 3); assert.equal(p.sent.rest, undefined, 'no view-as line unless one is chosen');
for (const a of p.w.document.querySelectorAll('ul.old a, a.tile')) assert(fs.existsSync(root + a.getAttribute('href')), a.getAttribute('href') + ' exists');
const ownerHome = p.app().innerHTML;
// the home page's own buttons
[...p.w.document.querySelectorAll('table.as tr')].find(r => /Luma/.test(r.textContent)).querySelector('button').click(); assert.equal(p.held(), 'chef:2');
// the menu's panel, for someone across two venues
p = await open('index.html', { uid: O }); await until(() => p.hasSwitch(), 'switch'); p.$('rsm-as').click(); assert(p.$('rs-panel')); assert(p.$('rsm-go').disabled);
const tick = (q, sel) => { const el = q.w.document.querySelector(sel); el.checked = true; el.dispatchEvent(new q.w.Event('change', { bubbles: true })); };
tick(p, 'input[name="rsm-role"][value="foh"]'); assert(p.$('rsm-go').disabled, 'a role alone is not enough'); tick(p, 'input[name="rsm-venue"][value="1"]'); tick(p, 'input[name="rsm-venue"][value="2"]'); assert(!p.$('rsm-go').disabled);
p.$('rsm-go').click(); assert.equal(p.held(), 'foh:1,2'); p.$('rsm-no');

// 2. Home, viewing as: what the database says, and the way back
p = await open('index.html', { uid: O, view: 'chef:2' }); await until(() => p.banner(), 'banner');
assert.match(p.banner(), /^Viewing as Head chef at Luma Kitchen\./); assert.deepEqual(tiles(p), ['Sales', 'Cambridge Central']); assert.deepEqual(p.links(), ['Home*', 'Sales', 'Central']); assert(!p.hasSwitch());
assert.equal(p.w.document.querySelectorAll('table.as button, ul.old a').length, 0); assert.deepEqual([p.sent.rest, p.sent.auth], ['chef:2', null], 'the line goes to the database and not to the sign-in service');
p.$('rsm-change').click(); assert(p.w.document.querySelector('input[name="rsm-role"][value="chef"]').checked && p.w.document.querySelector('input[name="rsm-venue"][value="2"]').checked);
p.$('rsm-back').click(); assert.equal(p.held(), '', 'Back to me clears it');
p = await open('index.html', { uid: O, view: 'foh:1,2' }); await until(() => p.banner(), 'banner'); assert.match(p.banner(), /FOH manager at Red Square Cambridge and Luma Kitchen/); assert.deepEqual(tiles(p), ['Sales', 'Roster', 'Cambridge Central']);

// 3. The same page for a real login set up that way. Only the name differs.
const homeAs = async (uid, view) => { const q = await open('index.html', { uid, view }); await until(() => /Sign out/.test(q.text()), 'home ' + uid.slice(-1) + view); assert.deepEqual(q.errs, []); return q; };
for (const [who, view, name] of [[F, 'foh:1', 'Fay'], [K, 'chef:1,2', 'Kit'], [G, 'foh:3', 'Gus']]) {
  const mine = await homeAs(who, ''), his = await homeAs(O, view);
  assert.equal(mine.app().innerHTML.replace('Hi ' + name, 'Hi X'), his.app().innerHTML.replace('Hi Adrian', 'Hi X'), 'home for ' + view);
  assert.deepEqual(mine.links(), his.links()); assert(!mine.hasSwitch()); assert.equal(mine.banner(), ''); assert.equal(mine.sent.rest, undefined); }
// a staff login that somehow holds a view-as choice: the database ignores it, and the menu drops it
p = await open('index.html', { uid: F, view: 'chef:1,2,3' }); await until(() => /Hi Fay/.test(p.text()), 'F'); await until(() => !p.held(), 'stale choice dropped');
assert.deepEqual(tiles(p), ['Sales', 'Roster', 'Cambridge Central']); assert.equal(p.banner(), ''); assert(!p.hasSwitch());
// signed in but never set up
p = await open('index.html', { uid: N }); await until(() => /isn't set up/.test(p.text()), 'N'); assert.deepEqual(p.links(), ['Home*']); assert(!p.hasSwitch());

// 4. Things going wrong are said out loud, never shown as a normal view
p = await open('index.html', { uid: O, view: 'boss:1' }); await until(() => p.banner(), 'unreadable'); assert.match(p.banner(), /couldn't be read/); assert.equal(p.$('rs-view').className, 'bad'); assert.deepEqual(tiles(p), []); assert.match(p.text(), /opens nothing/);
dropView = true; p = await open('index.html', { uid: O, view: 'chef:2' }); await until(() => p.banner(), 'line lost'); assert.match(p.banner(), /didn't reach the database\. This is your own view/); assert.equal(p.$('rs-view').className, 'bad'); dropView = false;
p.$('rsm-back').click(); assert.equal(p.held(), '');

// 5. Signing in and out
p = await open('index.html'); await until(() => p.$('signin'), 'sign-in form'); assert.equal(p.$('rs-menu'), null); assert.equal(calls.filter(c => c[2] === undefined).length, 0);
const form = async (q, email, pw) => { await until(() => q.$('signin') && !q.w.document.querySelector('#signin button').disabled, 'form'); const f = q.$('signin'); f.elements.email.value = email; f.elements.pw.value = pw; f.dispatchEvent(new q.w.Event('submit', { cancelable: true })); };
await form(p, O, 'no'); await until(() => /don't match/.test(p.text()), 'wrong password'); assert.equal(p.$('rs-menu'), null);
await form(p, O, 'ok'); await until(() => /Hi Adrian/.test(p.text()) && p.hasSwitch(), 'signed in'); assert(Object.keys(p.stores()).some(k => k.startsWith('rs-me:')));
p.w.sessionStorage.setItem('rs-view-as', 'chef:1'); p.w.eval('signOut()'); await until(() => p.$('signin'), 'signed out');
assert.equal(p.$('rs-menu'), null); assert.equal(p.$('rs-view'), null); assert.equal(p.held(), '', 'signing out drops the choice'); assert(!Object.keys(p.stores()).some(k => k.startsWith('rs-me:') || k === KEY), 'nothing kept');
await form(p, F, 'ok'); await until(() => /Hi Fay/.test(p.text()), 'the next person'); assert.deepEqual(tiles(p), ['Sales', 'Roster', 'Cambridge Central']); assert(!p.hasSwitch()); assert(!/Adrian/.test(p.w.document.body.textContent.split('The front door')[0]));

// 6. The menu arriving after the page, and the page without the menu at all
p = await open('index.html', { uid: O, menu: 'never' }); await until(() => /Hi Adrian/.test(p.text()), 'no menu'); assert.equal(p.$('rs-menu'), null); assert.equal(p.app().innerHTML, ownerHome.replace(/ · menu-\d+/, ''));
p.lateMenu(); await until(() => p.hasSwitch(), 'late menu'); assert.deepEqual(p.links(), ['Home*', 'Sales', 'Roster', 'Central', 'HQ', 'Money']);
const kept = p.stores();
// no answer from the database: the menu it drew last time still shows
failMe = true; p = await open('sales.html', { uid: O, store: kept }); await until(() => p.links().length > 1, 'menu from the kept answer'); assert.deepEqual(p.links(), ['Home', 'Sales*', 'Roster', 'Central', 'HQ', 'Money']);
const cold = await open('sales.html', { uid: O }); await until(() => cold.$('rs-menu'), 'bare menu'); assert.deepEqual(cold.links(), ['Home', 'Sales*']); failMe = false;

// 7. Sales. The owner's own page, then viewing as, against the real login
const drawn = q => () => /Products \(/.test(q.text()) && q.app().style.opacity !== '0.45' && !q.w.eval('UPDATING');
const sales = async (uid, view, store) => { const q = await open('sales.html', { uid, view, store }); await until(drawn(q), 'sales ' + uid.slice(-1) + view); q.w.eval("setPeriod('week')"); await until(drawn(q), 'week'); return q; };
const own = await sales(O, ''); assert.deepEqual(own.links(), ['Home', 'Sales*', 'Roster', 'Central', 'HQ', 'Money']); assert.equal(own.w.eval('VENUES.length'), 3); assert(own.w.eval('SHIFTS.length') > 0, 'the owner gets wages');
const snap = own.stores()['se-snap-v1-db']; assert(snap, 'the owner keeps a copy for an instant open');
for (const [who, view, venues] of [[G, 'foh:3', 'Red Square Glenorchy'], [K, 'chef:1,2', 'Red Square Cambridge,Luma Kitchen'], [F, 'foh:1', 'Red Square Cambridge']]) {
  calls = []; const his = await sales(O, view, own.stores()), mine = await sales(who, '');
  assert.equal(clean(his.app().innerHTML), clean(mine.app().innerHTML), 'sales for ' + view); assert.equal(his.$('filters').innerHTML, mine.$('filters').innerHTML);
  assert.equal(his.w.eval('VENUES.join()'), venues); assert.equal(his.w.eval('SHIFTS.length'), 0, 'no wages'); assert(his.w.eval('ROWS.length>0&&ROWS.every(r=>VENUES.indexOf(r.venue)>=0)'));
  assert(!his.w.eval('OWNER')); assert.match(his.banner(), /^Viewing as/); assert.deepEqual(his.links(), mine.links()); assert.deepEqual(his.links(), view === 'foh:3' ? ['Home', 'Sales*', 'HQ'] : ['Home', 'Sales*', 'Roster', 'Central']);
  assert(calls.filter(c => c[2] === '1').every(c => c[1] === view), 'every question carried the line'); assert(!calls.some(c => c[0] === 'sales_wages'), 'wages are not even asked for');
  assert.equal(his.stores()['se-snap-v1-db'], snap, 'the owner\'s kept copy is neither used nor replaced');
  // the venue's week on their screen is the same figure the owner sees for that venue
  const byDay = (q, ven) => q.w.eval(`(function(){ const m={}; ROWS.filter(r=>VENUES.indexOf(r.venue)>=0&&(${JSON.stringify(ven)}.indexOf(r.venue)>=0)).forEach(r=>{ m[r.day]=(m[r.day]||0)+r.sales; }); return JSON.stringify(Object.keys(m).sort().map(k=>[k,m[k].toFixed(2)])); })()`);
  assert(JSON.parse(byDay(his, venues.split(','))).length >= 7); assert.equal(byDay(his, venues.split(',')), byDay(own, venues.split(',')), 'day by day, their figures are the owner\'s figures for ' + venues);
  assert.deepEqual([...his.errs, ...mine.errs], []); }
assert.deepEqual(own.errs, []);

// 8. Roster
const roster = async (uid, view) => { const q = await open('roster-check.html', { uid, view }); await until(() => !/Loading/.test(q.text()) && q.text().length > 20, 'roster ' + uid.slice(-1) + view); await idle(); assert.deepEqual(q.errs, []); return q; };
const ro = await roster(O, ''); assert.deepEqual(ro.links(), ['Home', 'Sales', 'Roster*', 'Central', 'HQ', 'Money']); assert.match(ro.text(), /Kay/); assert.match(ro.text(), /Tee/);
for (const [who, view, yes, no] of [[K, 'chef:1,2', /Cambridge kitchen/i, /front of house/i], [F, 'foh:1', /front of house/i, /Cambridge kitchen/i]]) {
  const his = await roster(O, view), mine = await roster(who, ''); assert.equal(his.app().innerHTML, mine.app().innerHTML, 'roster for ' + view); assert.match(his.text(), yes); assert(!no.test(his.text()), 'not the other team'); assert.match(his.banner(), /^Viewing as/); assert.deepEqual(his.links(), ['Home', 'Sales', 'Roster*', 'Central']); }
const rg = await roster(O, 'foh:3'), rg2 = await roster(G, ''); assert.match(rg.text(), /isn't set up with a team/); assert.equal(rg.app().innerHTML, rg2.app().innerHTML);

// 9. Money: the owner's login only, and that includes the owner viewing as someone
const money = async (uid, view) => { const q = await open('suppliers.html', { uid, view }); await until(() => /owner's login only/.test(q.text()), 'money ' + uid.slice(-1) + view); return q; };
const mo = await money(O, 'foh:1'), mo2 = await money(F, ''); assert.equal(mo.app().innerHTML, mo2.app().innerHTML); assert.deepEqual(mo.links(), ['Home', 'Sales', 'Roster', 'Central']); assert.match(mo.banner(), /^Viewing as/); assert(!/\$\d/.test(mo.text()));
const mown = await open('suppliers.html', { uid: O }); await until(() => mown.links().length > 1, 'money menu'); assert.deepEqual(mown.links(), ['Home', 'Sales', 'Roster', 'Central', 'HQ', 'Money*']);

console.log('menu and view as: all checks pass' + (real ? ' on ' + real.length + ' real sales lines' : '')); process.exit(0);
