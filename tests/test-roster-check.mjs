/* node tests/test-roster-check.mjs
   Needs: npm i @electric-sql/pglite (a real Postgres in memory). Made-up data throughout. */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert'; import vm from 'vm';
const require = createRequire(process.env.PGLITE_FROM || import.meta.url), { PGlite } = require('@electric-sql/pglite');
const root = new URL('..', import.meta.url).pathname, sql = fs.readFileSync(root + 'supabase/roster-check.sql', 'utf8'), html = fs.readFileSync(root + 'roster-check.html', 'utf8');
const OWNER = '00000000-0000-0000-0000-000000000001', BOSS = '00000000-0000-0000-0000-000000000002', STAFF = '00000000-0000-0000-0000-000000000003', NOBODY = '00000000-0000-0000-0000-000000000004';

export const base = `
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
create table public.venues(id smallint primary key, name text); insert into venues values (1,'Red Square Cambridge'),(2,'Luma Kitchen'),(3,'Red Square Glenorchy');
create table public.app_users(user_id uuid primary key references auth.users, display_name text, role text);
create table public.sales_lines(id bigint generated always as identity, ts timestamp, trade_date date, venue_id smallint, category text default 'Dine In', sales numeric);
create table public.daily_venue_sales(trade_date date, venue_id smallint, sales numeric);
create table public.roster_shifts(deputy_id bigint primary key, shift_date date, venue_id smallint, kind text default 'shift', area text, employee text, starts timestamp, ends timestamp, hours numeric, cost numeric, cost_source text default 'deputy', published boolean, is_open boolean default false, synced_at timestamptz default now());
create schema private; grant usage on schema private to authenticated;
create function private.is_owner() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.app_users where user_id = (select auth.uid()) and role = 'owner') $$;
revoke all on function private.is_owner() from public; grant execute on function private.is_owner() to authenticated;
alter table roster_shifts enable row level security; alter table sales_lines enable row level security; alter table app_users enable row level security; alter table venues enable row level security; alter table daily_venue_sales enable row level security;
grant select on roster_shifts, sales_lines, app_users, venues, daily_venue_sales to authenticated;
create policy o on roster_shifts for select to authenticated using (private.is_owner());`;

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const db = new PGlite(); await db.exec(base); await db.exec(sql);
  await db.exec(`insert into auth.users values ('${OWNER}'),('${BOSS}'),('${STAFF}'),('${NOBODY}');
    insert into app_users values ('${OWNER}','o','owner'),('${BOSS}','b','manager'),('${STAFF}','s','staff');
    insert into team_access values ('${BOSS}',1,'FOH'); insert into venue_targets values (1,30,1); insert into roster_teams(venue_id,area,label,lead,email,sort_order,sales_basis,budget_pct,thin_above,heavy_below) values (1,'FOH','Front of house','Tee','t@x.au',1,'all',16,200,80),(1,'Kitchen','Kitchen','Kay',null,2,'food',13,200,80);`);
  // Next week, so every history day is in the past. 20 weeks of $100 half hours, 8am to 3pm.
  const { rows: [{ mon }] } = await db.query(`select (date_trunc('week',(now() at time zone 'Australia/Hobart'))::date+7)::text mon`);
  await db.exec(`delete from special_days;
    insert into sales_lines(ts,trade_date,venue_id,sales) select d+b*interval '30 min'+interval '7 min', d::date, 1, 100 from generate_series('${mon}'::date-140,'${mon}'::date-8,interval '1 day') d, generate_series(16,29) b;
    insert into daily_venue_sales values ('${mon}'::date-8,1,1);
    insert into roster_shifts(deputy_id,shift_date,venue_id,area,employee,starts,ends,hours,cost,published) select i*10+k,'${mon}'::date+i,1,'FOH','P'||k,'${mon}'::date+i+time '08:00','${mon}'::date+i+time '16:00',7.5,200+k,false from generate_series(0,4) i, generate_series(1,3) k;
    insert into roster_shifts(deputy_id,shift_date,venue_id,area,employee,starts,ends,hours,cost) values
     (901,'${mon}',1,'Kitchen','Chef','${mon} 07:00','${mon} 15:00',7.5,9999),(902,'${mon}',3,'FOH','Glen','${mon} 07:00','${mon} 15:00',7.5,8888),
     (903,'${mon}'::date+5,1,'FOH','Solo','${mon}'::date+5+time '08:00','${mon}'::date+5+time '14:00',6,777);
    insert into roster_shifts(deputy_id,shift_date,venue_id,area,starts,ends,hours,cost,is_open,cost_source) values (904,'${mon}',1,'FOH','${mon} 09:00','${mon} 12:00',3,0,true,'none');`);
  const as = async (uid, q, role = 'authenticated') => { await db.exec(`set test.uid='${uid}'; set role ${role}`); try { return (await db.query(q)).rows; } finally { await db.exec('reset role'); } };
  const week = async uid => (await as(uid, `select roster_check('${mon}') r`))[0].r;

  // --- who can see what
  const w = await week(BOSS), wo = await week(OWNER);
  assert.equal(w.team.budget_pct, null, 'a lead is not told the guide'); assert.equal(wo.team.budget_pct, 16);
  assert.deepEqual({ ...wo, team: 0 }, { ...w, team: 0 }, 'otherwise the owner sees exactly the same view');
  const mine = async u => (await as(u, 'select roster_teams_mine() r'))[0].r;
  assert.deepEqual(await mine(BOSS), { owner: false, name: 'b', teams: [{ venue: 1, area: 'FOH', label: 'Front of house', lead: 'Tee', email: null }] });
  assert.equal((await mine(OWNER)).teams.length, 2); assert.equal((await mine(OWNER)).teams[0].email, 't@x.au'); assert.equal((await mine(STAFF)).teams.length, 0);
  const text = JSON.stringify(w); assert(!/Chef|9999|Glen|8888|deputy_id/.test(text), 'no kitchen, no other venue');
  assert(!/"cost":20[123]\b/.test(text), 'no single shift cost');
  for (const q of ['select * from roster_shifts', 'select * from sales_lines', 'select * from team_access', 'select * from roster_teams', 'select * from venue_targets', 'select * from page_views', 'select * from roster_day_notes']) assert.equal((await as(BOSS, q)).length, 0, q);
  const no = (uid, q, role) => assert.rejects(as(uid, q, role), /access|permission denied|Only the owner/, uid + q);
  await no(BOSS, `select roster_check('${mon}', 1::smallint, 'Kitchen')`); await no(BOSS, `select roster_check('${mon}', 3::smallint, 'FOH')`);
  await no(STAFF, `select roster_check('${mon}')`); await no(NOBODY, `select roster_check('${mon}')`); await no('', `select roster_check('${mon}')`); await no('', `select roster_check('${mon}')`, 'anon');
  await no(STAFF, `select roster_note('${mon}',10,'x')`); await no(BOSS, `select * from private.expected_sales(1::smallint,'${mon}')`);
  await no('', `select * from roster_shifts`, 'anon');
  await assert.rejects(as(BOSS, `insert into team_access values ('${BOSS}',3,'FOH')`)); await assert.rejects(as(BOSS, `insert into roster_day_notes values (3,'FOH','${mon}',5)`));

  await no(BOSS, `select roster_combined('${mon}')`); await no(STAFF, `select roster_combined('${mon}')`); await no('', `select roster_combined('${mon}')`, 'anon');
  await no(BOSS, `select roster_budget(30,1,'{"FOH":20}')`); await no('', 'select roster_teams_mine()', 'anon');

  // --- small team days, including the one the week total would give away
  const D = w.days; assert.equal(D.length, 7);
  assert(D[5].cost === null && D[5].cost_hidden, 'one person: hidden'); assert.equal(D.filter(d => d.cost_hidden).length, 2, 'and one more, so it can not be worked out');
  assert(D[1].cost === 606 && D[6].cost === 0 && !D[6].cost_hidden); assert.equal(w.cost, 606 * 5 + 777);
  assert.equal(D[0].people, 3); assert.equal(D[0].open, 1); assert.equal(D[0].drafts, 3);

  // --- expected sales and people on
  const slot = (d, b) => d.slots.find(s => s[0] === b);
  assert.equal(D[0].sales, 1400); assert.equal(D[0].days_used, 6, 'eight days, less best and worst');
  assert.equal(slot(D[0], 20)[1], 100); assert(Math.abs(slot(D[0], 20)[2] - 3 * 7.5 / 8) < .01, 'open shifts are not people');
  // kitchen work follows food, but its share is of all sales
  await db.exec(`update sales_lines set sales=60; insert into sales_lines(ts,trade_date,venue_id,category,sales) select ts,trade_date,1,'Beverage',40 from sales_lines where category='Dine In'`);
  const kit = (await as(OWNER, `select roster_check('${mon}',1::smallint,'Kitchen') r`))[0].r; assert.equal(slot(kit.days[0], 20)[1], 60); assert.equal(kit.days[0].sales, 1400);
  assert.equal(slot((await week(BOSS)).days[0], 20)[1], 100);
  // combined view
  const comb = async () => (await as(OWNER, `select roster_combined('${mon}') r`))[0].r; let c = await comb();
  assert.deepEqual(c.teams.map(t => [t.area, t.cost, t.budget_pct]), [['FOH', w.cost, 16], ['Kitchen', 9999, 13]]);
  assert.equal(c.sales, 1400 * 6, 'the day nobody is on is left out'); assert.deepEqual(c.days[0].missing, []); assert.deepEqual(c.days[1].missing, ['Kay']); assert.deepEqual(c.days[0].cost, { FOH: 606, Kitchen: 9999 });
  await as(OWNER, `select roster_budget(29.5,1,'{"FOH":15.5,"Kitchen":13,"Nope":9}')`); c = await comb();
  assert.deepEqual([c.target.wage_pct, ...c.teams.map(t => t.budget_pct)], [29.5, 15.5, 13]); await assert.rejects(as(OWNER, `select roster_budget(130,1,'{}')`));
  await db.exec(`delete from sales_lines where category='Beverage'; update sales_lines set sales=100`);
  // a feed dropout (all in one lump), a huge day and a holiday must not move it
  await db.exec(`delete from sales_lines where trade_date in ('${mon}'::date-14,'${mon}'::date-21); insert into sales_lines(ts,trade_date,venue_id,sales) values ('${mon}'::date-14+time '12:00','${mon}'::date-14,1,1400);
    insert into sales_lines(ts,trade_date,venue_id,sales) select '${mon}'::date-21+b*interval '30 min','${mon}'::date-21,1,500 from generate_series(16,29) b;
    update sales_lines set sales=300 where trade_date='${mon}'::date-28; insert into special_days values ('${mon}'::date-28,'Holiday'),('${mon}'::date+2,'Show Day')`);
  let x = await week(BOSS); assert.equal(x.days[0].sales, 1400); assert.equal(x.days[2].special, 'Show Day');
  await as(BOSS, `select roster_note('${mon}',20,' Footy ')`); x = await week(BOSS);
  assert.equal(x.days[0].sales, 1680); assert.equal(x.days[0].note, 'Footy'); await as(BOSS, `select roster_note('${mon}',0,'')`); assert.equal((await week(BOSS)).days[0].note, null);
  await assert.rejects(as(BOSS, `select roster_note('${mon}',900,'')`));
  await as(BOSS, `select log_view('roster-check')`); await as(NOBODY, `select log_view('x')`); assert.equal((await as(OWNER, 'select * from page_views')).length, 1);
  await as(BOSS, `select roster_note('${mon}',10,'')`); assert.equal((await comb()).days[0].sales, 1540, 'one note moves every view'); await as(BOSS, `select roster_note('${mon}',0,'')`);
  // any day of the week finds its Monday; a week with nothing in it still answers
  assert.equal((await as(BOSS, `select roster_check('${mon}'::date+3) r`))[0].r.monday, mon);
  const e = (await as(BOSS, `select roster_check('${mon}'::date+70) r`))[0].r; assert(e.days.length === 7 && e.cost === 0 && e.days[0].shifts.length === 0);

  // --- suggestions
  const ctx = {}; vm.createContext(ctx); vm.runInContext(html.match(/<script id="engine">([\s\S]*?)<\/script>/)[1] + ';this.RC=RC', ctx); const RC = ctx.RC;
  const rules = { thin_above: 200, heavy_below: 80, min_staff: 2, check_from: 16, check_to: 30 };
  const day = (shifts, sales, o = {}) => { const m = t => +t.slice(0, 2) * 60 + +t.slice(3); const S = shifts.map(([who, from, to]) => ({ who, from, to, hours: (m(to) - m(from)) / 60, open: false }));
    return { people: S.length, days_used: 6, special: null, shifts: S, slots: Array.from({ length: 20 }, (_, i) => i + 14).map(b => [b, sales(b), S.reduce((n, s) => n + Math.max(0, Math.min(m(s.to), b * 30 + 30) - Math.max(m(s.from), b * 30)) / 30, 0)]), ...o }; };
  const flat = [['A', '08:00', '16:00'], ['B', '08:00', '16:00'], ['C', '08:00', '16:00']];
  let r = RC.check(day(flat, () => 200), rules); assert.equal(r.state, 'ok'); assert.equal(r.tips.length, 0);
  r = RC.check(day([...flat.slice(0, 2), ['C', '10:00', '16:00']], b => b >= 18 && b < 20 ? 280 : 180), rules); assert.equal(r.state, 'thin'); assert.match(r.tips[0].how, /^Start C at 9am instead of 10am\.$/);
  r = RC.check(day(flat, b => b >= 24 && b < 27 ? 400 : 200), rules); assert.match(r.tips[0].how, /keep breaks clear/); assert(!/extra 3-hour/.test(r.tips[0].how), 'too short for another body');
  r = RC.check(day(flat, b => b >= 18 && b < 26 ? 400 : 200), rules); assert.match(r.tips[0].how, /extra 3-hour shift/);
  r = RC.check(day([...flat, ['D', '09:00', '15:00'], ['E', '11:00', '15:00'], ['F', '12:30', '15:00']], b => b >= 28 ? 40 : 290), rules);
  assert.equal(r.state, 'heavy'); assert.match(r.tips[0].how, /Try finishing D and E at 2pm instead of 3pm/, 'never below 3 hours, never the closers'); assert(!/F /.test(r.tips[0].how));
  const sal = day([...flat, ['D', '09:00', '15:00'], ['E', '10:00', '15:00'], ['F', '12:30', '15:00']], b => b >= 28 ? 40 : 290); sal.shifts[3].fixed = true;
  r = RC.check(sal, rules); assert.match(r.tips[0].how, /finishing E at 2pm/, 'moving a salaried hour saves nothing'); assert(!/D/.test(r.tips[0].how)); assert.equal(r.tips[0].hours, -1);
  assert.equal(r.tips[0].sales, 80); assert(r.tips[0].each < r.tips[0].rest);
  const txt = RC.message({ from: 'Al', lead: 'Kay', label: 'Kitchen', venue: 'Cafe', basis: 'food', week: 'x', figures: true, tips: r.tips.map(t => ({ ...t, day: 'Friday' })) });
  assert.match(txt, /^Hi Kay\n\n.*One thing/s); assert.match(txt, /Friday 2pm to 3pm looks quiet\nWe'd expect about \$80 in food sales/); assert(!/wage|budget|guide|undefined|NaN/i.test(txt));
  const two = RC.message({ from: 'Al', lead: 'Kay', label: 'Kitchen', venue: 'Cafe', week: 'x', figures: true, tips: ['Monday', 'Friday'].map(d => ({ ...r.tips[0], day: d })) });
  assert.match(two, /Monday and Friday 2pm to 3pm look quiet/); assert.equal(two.match(/contracted hours/g).length, 1);
  assert(!/\$/.test(RC.message({ from: 'Al', lead: 'Kay', label: 'Kitchen', venue: 'Cafe', week: 'x', figures: false, tips: r.tips })), 'no figures unless asked');
  r = RC.check(day(flat, b => b >= 28 ? 40 : 200), { ...rules, min_staff: 3 }); assert.equal(r.state, 'ok', 'never under the minimum');
  r = RC.check(day(flat, b => b === 22 ? 900 : 200), rules); assert.equal(r.state, 'ok', 'one odd half hour is noise');
  r = RC.check(day(flat, b => b >= 30 ? 0 : 200), rules); assert.equal(r.state, 'ok', 'close-down is not judged');
  for (const [o, s] of [[{ special: 'Anzac Day' }, 'special'], [{ days_used: 2 }, 'unsure'], [{ people: 0 }, 'empty']]) { r = RC.check(day(flat, () => 900, o), rules); assert.equal(r.state, s); assert.equal(r.tips.length, 0); }
  assert.equal(RC.check(day(flat, () => 900), null).state, 'unsure');
  const gap = day(flat, b => b >= 24 && b < 27 ? 400 : 200); gap.shifts.push({ who: null, from: '09:00', to: '15:00', hours: 5.5, open: true });
  r = RC.check(gap, rules); assert.match(r.tips[0].how, /^Fill the open shift from 9am to 3pm first/); assert.equal(r.tips[0].hours, 5.5); assert(!/null/.test(JSON.stringify(r.tips)));
  const now = Date.parse('2026-12-24T04:00:00Z');
  assert.equal(RC.stale({ sales_to: '2026-12-23', roster_at: '2026-12-24T03:40:00Z' }, '2026-12-24', now).length, 0); assert.equal(RC.stale({ sales_to: '2026-12-18', roster_at: '2026-12-23T20:00:00Z' }, '2026-12-24', now).length, 2); assert.equal(RC.stale({}, '2026-12-24', now).length, 2);
  assert.equal(RC.monday('2026-12-27'), '2026-12-21'); assert.equal(RC.monday('2026-12-28'), '2026-12-28');
  console.log('ALL PASS, roster check');
}
