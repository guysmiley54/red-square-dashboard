/* PGLITE_FROM=<folder with node_modules>/x.js node tests/test-view-as.mjs
   The owner's "view as" (supabase/view-as.sql), on a stand-in for the live database with the live access rules.
   The point of it: the owner viewing as a chef or a front of house manager gets exactly what a real login
   set up that way gets, on every function and every table. Made-up data. */
import { createRequire } from 'module'; import fs from 'fs'; import assert from 'assert';
const { PGlite } = createRequire(process.env.PGLITE_FROM || import.meta.url)('@electric-sql/pglite');
const root = new URL('..', import.meta.url).pathname, rd = f => fs.readFileSync(root + 'supabase/' + f + '.sql', 'utf8');
const id = n => '00000000-0000-0000-0000-00000000000' + n;
export const O = id(1), F = id(2), K = id(3), N = id(4);   // owner, FOH manager at venue 1, chef at venues 1 and 2, signed in but not set up

/* The live tables these rules sit on, with the live policies (read from the database on 2 Jan 2027). */
export const base = `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
create schema private;
grant usage on schema auth, public, private to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated;
create table public.venues(id smallint primary key, code text, name text unique, stock_site text, sort_order smallint);
insert into venues values (1,'cambridge','Red Square Cambridge',null,1),(2,'luma','Luma Kitchen',null,2),(3,'glenorchy','Red Square Glenorchy',null,3);
create table public.app_users(user_id uuid primary key references auth.users on delete cascade, display_name text,
  role text constraint app_users_role_check check (role in ('owner','manager','staff')), created_at timestamptz default now());
create table public.user_venues(user_id uuid references public.app_users on delete cascade, venue_id smallint references public.venues, primary key (user_id, venue_id));
create table public.venue_aliases(alias text primary key, venue_id smallint);
create table public.item_map(item_from text primary key, maps_to text);
create table public.sales_overrides(id int primary key, kind text, from_name text, grp text, type text, service text);
create table public.sales_lines(id bigint generated always as identity primary key, ts timestamp, trade_date date, venue_id smallint, category text default 'Dine In', department text, item text, qty numeric(12,3) default 1, sales numeric(12,2));
create table public.daily_venue_sales(trade_date date, venue_id smallint, sales numeric, primary key (trade_date, venue_id));
create table public.roster_shifts(deputy_id bigint primary key, shift_date date, venue_id smallint, kind text default 'shift', area text, employee text, starts timestamp, ends timestamp, hours numeric, cost numeric, cost_source text default 'deputy', published boolean, is_open boolean default false, synced_at timestamptz default now());
create function private.is_owner() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_users where user_id = (select auth.uid()) and role = 'owner') $$;
create function private.can_see_venue(v smallint) returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_owner() or exists (select 1 from public.user_venues where user_id = (select auth.uid()) and venue_id = v) $$;
revoke all on function private.is_owner(), private.can_see_venue(smallint) from public; grant execute on function private.is_owner(), private.can_see_venue(smallint) to authenticated;
grant select on venues, venue_aliases, sales_lines, daily_venue_sales, roster_shifts to authenticated;
grant select, insert, update, delete on app_users, user_venues, sales_overrides, item_map to authenticated;
alter table venues enable row level security; alter table app_users enable row level security; alter table user_venues enable row level security; alter table venue_aliases enable row level security;
alter table item_map enable row level security; alter table sales_overrides enable row level security; alter table sales_lines enable row level security; alter table daily_venue_sales enable row level security; alter table roster_shifts enable row level security;
create policy "owner manages users" on app_users for all to authenticated using (private.is_owner()) with check (private.is_owner());
create policy "see self or owner sees all" on app_users for select to authenticated using (user_id = (select auth.uid()) or private.is_owner());
create policy "owner manages venue links" on user_venues for all to authenticated using (private.is_owner()) with check (private.is_owner());
create policy "see own venue links or owner" on user_venues for select to authenticated using (user_id = (select auth.uid()) or private.is_owner());
create policy "owner edits item map" on item_map for all to authenticated using (private.is_owner()) with check (private.is_owner());
create policy "read item map" on item_map for select to authenticated using (true);
create policy "owner edits overrides" on sales_overrides for all to authenticated using (private.is_owner()) with check (private.is_owner());
create policy "read overrides" on sales_overrides for select to authenticated using (true);
create policy "read aliases" on venue_aliases for select to authenticated using (true);
create policy "see own venues" on venues for select to authenticated using (private.can_see_venue(id));
create policy "owner reads rosters" on roster_shifts for select to authenticated using ((select private.is_owner()));`;
export const files = ['sales-page', 'roster-check', 'shifts', 'invoices', 'suppliers-page'];

/* Ask as a login, with or without the view-as line, the way the API does it. */
export const asker = db => async (uid, view, q, p, role = 'authenticated') => {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)`, [uid || '', view == null ? '{"user-agent":"x"}' : JSON.stringify({ 'user-agent': 'x', 'x-view-as': view })]);
  await db.exec(`set role ${role}`); try { return (await db.query(q, p)).rows; } finally { try { await db.exec('reset role'); } catch (e) { /* inside a failed transaction: the caller rolls back and resets */ } } };

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const db = new PGlite(); await db.exec(base); for (const f of files) await db.exec(rd(f));
  const { rows: [{ mon }] } = await db.query(`select (date_trunc('week', (now() at time zone 'Australia/Hobart'))::date + 7)::text mon`);
  await db.exec(`insert into auth.users values ('${O}'),('${F}'),('${K}'),('${N}');
    insert into app_users(user_id, display_name, role) values ('${O}','Own','owner'),('${F}','Fay','manager'),('${K}','Kit','staff');
    insert into user_venues values ('${F}',1),('${K}',1),('${K}',2);
    insert into team_access values ('${F}',1,'FOH'),('${K}',1,'Kitchen'),('${K}',2,'BOH');
    insert into venue_targets values (1,30,1),(2,30,1);
    insert into roster_teams(venue_id,area,label,lead,email,sort_order,sales_basis,budget_pct,thin_above,heavy_below) values
      (1,'FOH','Front of house','Tee','t@x.au',1,'all',16,200,80),(1,'Kitchen','Kitchen','Kay',null,2,'food',13,200,80),
      (2,'Bar','Bar','Bo',null,1,'all',16,200,80),(2,'BOH','Kitchen','Kay',null,2,'food',13,200,80);
    delete from special_days;
    insert into sales_lines(ts,trade_date,venue_id,item,sales) select d+b*interval '30 min'+interval '7 min', d::date, v, 'Thing '||v, 100*v
      from generate_series('${mon}'::date-70,'${mon}'::date-8,interval '1 day') d, generate_series(16,29) b, generate_series(1,3) v;
    insert into daily_venue_sales select trade_date, venue_id, sum(sales) from sales_lines group by 1,2;
    insert into roster_shifts(deputy_id,shift_date,venue_id,area,employee,starts,ends,hours,cost)
      select row_number() over (), '${mon}'::date+i, v, a, 'P'||k, '${mon}'::date+i+time '08:00', '${mon}'::date+i+time '16:00', 7.5, 200+k
      from generate_series(0,4) i, generate_series(1,2) k, (values (1,'FOH'),(1,'Kitchen'),(2,'Bar'),(2,'BOH'),(3,'FOH')) t(v,a);
    insert into shifts(shift_date,venue_id,kind,area,employee,starts,ends,hours,cost,cost_basis) select '${mon}'::date-9, v, 'shift', 'FOH', 'Paid '||v, '08:00','16:00',7.5,250,'final' from generate_series(1,3) v;
    insert into invoices(sheet_row,scanned,venue_id,supplier,invoice_number,invoice_date,subtotal,gst,freight,total,category,type,status,source) values (2,now(),1,'PFD','A1','${mon}'::date-9,100,10,0,110,'Food','invoice','OK','email'),(3,now(),3,'PFD','A2','${mon}'::date-9,50,5,0,55,'Food','invoice','OK','email');
    insert into invoice_lines(sheet_row,invoice_number,supplier,venue_id,description,qty,unit,unit_price,line_total) values (2,'A1','PFD',1,'Flour',1,'EA',100,100);
    insert into sheet_tabs(name, rows) values ('FixedCosts','[["name","amount"],["Rent","1"]]');
    insert into item_map values ('a','A'); insert into sales_overrides values (1,'item','Chips','Kitchen requests',null,null);`);
  const as = asker(db);
  const tables = (await db.query(`select tablename t from pg_tables where schemaname = 'public' order by 1`)).rows.map(r => r.t);
  const teams = [[1, 'FOH'], [1, 'Kitchen'], [2, 'Bar'], [2, 'BOH'], [3, 'FOH']];
  const days = `array['${mon}'::date-9,'${mon}'::date-8]`;
  const one = async (uid, view, q, p) => { try { return (await as(uid, view, `select (${q}) x`, p))[0].x; } catch (e) { return 'ERROR ' + e.message; } };
  const noName = j => { if (j && typeof j === 'object') { const c = { ...j }; delete c.name; return c; } return j; };
  /* Everything a login can ask for. Each write is tried and rolled back. */
  async function everything(uid, view, withMe = true) {
    const out = { start: noName(await one(uid, view, 'sales_start()')), days: await one(uid, view, `sales_days(${days})`), wages: await one(uid, view, `sales_wages('2020-01-01')`),
      mine: noName(await one(uid, view, 'roster_teams_mine()')), sup: noName(await one(uid, view, 'supplier_start()')), inv: await one(uid, view, 'supplier_invoices()'), lines: await one(uid, view, 'supplier_lines()') };
    for (const [v, a] of teams) out[`check ${v} ${a}`] = await one(uid, view, `roster_check('${mon}', ${v}::smallint, '${a}')`);
    for (const v of [1, 2, 3]) out['combined ' + v] = await one(uid, view, `roster_combined('${mon}', ${v}::smallint)`);
    for (const t of tables) out['table ' + t] = await one(uid, view, `select count(*)::int from public.${t}`);
    const tryWrite = async (name, q, raw) => { await db.exec('begin');
      if (raw) { try { out['write ' + name] = (await as(uid, view, q)).length; } catch (e) { out['write ' + name] = 'ERROR ' + e.message; } } else out['write ' + name] = await one(uid, view, q);
      await db.exec('rollback'); await db.exec('reset role'); };
    await tryWrite('budget', `select 'done' from (select roster_budget(31, 1, '{"FOH": 17}'::jsonb, 1::smallint)) z`);
    for (const v of [1, 2, 3]) await tryWrite('note ' + v, `select 'done' from (select roster_note('${mon}', 10, 'busy', ${v}::smallint)) z`);
    await tryWrite('special day', `insert into public.special_days values ('2031-01-01','x') returning 1`, true);
    await tryWrite('own access', `insert into public.user_venues values ('${uid}', 3) returning 1`, true);
    await tryWrite('own role', `update public.app_users set role = 'owner', display_name = 'Me' where user_id = '${uid}' returning 1`, true);
    await tryWrite('team access', `insert into public.team_access values ('${uid}', 3, 'FOH') returning 1`, true);
    await tryWrite('item map', `delete from public.item_map returning 1`, true);
    await tryWrite('sales', `delete from public.sales_lines where venue_id = 1 returning 1`, true);
    if (withMe) out.me = await one(uid, view, 'me()');
    return out;
  }
  const same = (a, b, what) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) assert.deepStrictEqual(a[k], b[k], what + ': ' + k); };

  // 1. Nothing changes for anyone who isn't viewing as someone
  const before = {}; for (const u of [O, F, K, N]) before[u] = await everything(u, null, false);
  await db.exec(rd('view-as')); await db.exec(rd('view-as'));
  for (const u of [O, F, K, N]) same(before[u], await everything(u, null, false), 'unchanged for ' + u.slice(-1));
  assert.equal(before[O].start.owner, true); assert.equal(before[O].start.venues.length, 3); assert.equal(before[O]['table invoices'], 2); assert.equal(before[O]['write budget'], 'done'); assert.deepEqual(['special day', 'own access', 'own role', 'team access', 'item map'].map(k => before[O]['write ' + k]), [1, 1, 1, 1, 1], 'the owner can change these'); assert.match(before[O]['write sales'], /ERROR permission denied/);
  assert.equal(before[F].days.split('\n').length, 29, 'the FOH login sees two days of venue 1 only'); assert.equal(before[F]['table shifts'], 0); assert.equal(before[F]['table invoices'], 0);
  assert.match(before[F]['combined 1'], /ERROR.*access/); assert.match(before[F]['check 1 Kitchen'], /ERROR.*access/); assert.equal(typeof before[F]['check 1 FOH'], 'object');
  await db.exec(`update app_users set role = 'foh' where user_id = '${F}'; update app_users set role = 'chef' where user_id = '${K}'`);
  await assert.rejects(db.exec(`update app_users set role = 'boss' where user_id = '${F}'`), /app_users_role_check/);

  // 2. The owner viewing as a role gets exactly what the real login set up that way gets
  const real = { [F]: await everything(F, null), [K]: await everything(K, null) };
  const strip = e => { const c = { ...e, me: { ...e.me } }; for (const k of ['name', 'switch', 'viewing', 'everywhere']) delete c.me[k]; return c; };
  const ownerWrites = e => { const c = { ...e }; for (const k of ['write own access', 'write own role', 'write team access', 'table user_venues']) delete c[k]; return c; };   // the asker's own rows: a real login has its venue links, the owner has none
  const asFoh = await everything(O, 'foh:1'), asChef = await everything(O, 'chef:1,2');
  same(ownerWrites(strip(asFoh)), ownerWrites(strip(real[F])), 'owner as foh:1 against the real FOH login');
  same(ownerWrites(strip(asChef)), ownerWrites(strip(real[K])), 'owner as chef:1,2 against the real chef login');
  for (const e of [asFoh, asChef]) for (const k of ['write own access', 'write own role', 'write team access', 'write budget', 'write special day', 'write item map', 'write sales'])
    assert(e[k] === 0 || /ERROR/.test(e[k]), "while viewing, the owner cannot change " + k + ": " + JSON.stringify(e[k]));
  assert.deepEqual(asFoh.me, { name: 'Own', role: 'foh', owner: false, switch: true, viewing: { role: 'foh', venues: [1] }, venues: [{ id: 1, name: 'Red Square Cambridge' }],
    everywhere: [{ id: 1, name: 'Red Square Cambridge' }, { id: 2, name: 'Luma Kitchen' }, { id: 3, name: 'Red Square Glenorchy' }], sections: ['sales', 'roster', 'central'] });
  assert.deepEqual(real[F].me, { name: 'Fay', role: 'foh', owner: false, switch: false, viewing: null, venues: [{ id: 1, name: 'Red Square Cambridge' }], everywhere: null, sections: ['sales', 'roster', 'central'] });
  assert.deepEqual(asChef.me.viewing, { role: 'chef', venues: [1, 2] }); assert.deepEqual(asChef.me.sections, ['sales', 'roster', 'central']); assert.deepEqual((await everything(O, 'chef:2')).me.sections, ['sales', 'roster', 'central'], 'Luma buys through Cambridge'); assert.deepEqual(asChef.mine.teams.map(t => t.venue + t.area), ['1Kitchen', '2BOH']);
  assert.equal(asChef.wages.split('\n').length, 1, 'no wages'); assert.equal(asChef['table invoices'], 0); assert.equal(asChef['table shifts'], 0); assert.equal(asChef['table roster_shifts'], 0);
  assert.equal(asChef.days.split('\n').length, 57, 'venues 1 and 2, not 3'); assert(!/Glenorchy/.test(asChef.days));
  assert.match(asFoh['check 1 Kitchen'], /ERROR.*access/); assert.match(asFoh['check 3 FOH'], /ERROR.*access/); assert.equal(asFoh['write note 1'], 'done'); assert.match(asFoh['write note 3'], /ERROR.*access/);
  const glen = await everything(O, 'foh:3'); assert.deepEqual(glen.me.sections, ['sales', 'hq'], 'no roster team at Glenorchy yet'); assert.deepEqual(glen.start.venues, ['Red Square Glenorchy']);

  // 3. The owner back as the owner
  const me = (await as(O, null, 'select me() j'))[0].j;
  assert.deepEqual([me.role, me.owner, me.switch, me.viewing, me.venues.length, me.sections], ['owner', true, true, null, 3, ['sales', 'roster', 'central', 'hq', 'money']]);
  for (const h of ['{}', '', '{"x-view-as":""}', '{"x-view-as":"  "}']) { await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.headers', $2, false)`, [O, h]);
    await db.exec('set role authenticated'); const r = (await db.query('select me() j')).rows[0].j; await db.exec('reset role'); assert.deepEqual([r.owner, r.viewing], [true, null], 'headers ' + h); }

  // 4. Only the owner's login can use it, and it only ever takes access away
  for (const [u, who] of [[F, 'FOH'], [K, 'chef'], [N, 'nobody']]) for (const v of ['chef:1,2,3', 'foh:3', 'owner:1', 'x'])
    same(await everything(u, v), await everything(u, null), `${who} sending ${v} changes nothing`);
  assert.deepEqual((await as(N, null, 'select me() j'))[0].j, { name: null, role: null, owner: false, switch: false, viewing: null, venues: [], everywhere: null, sections: [] });
  for (const v of ['owner:1', 'chef', 'chef:', 'chef:1;2', 'foh:99', 'CHEF:1', 'chef:1, 2', 'chef:1,2,3,4,5,6,7,8,9,10,11', "foh:1' or '1'='1", 'all']) {
    const e = await everything(O, v); assert.deepEqual([e.me.owner, e.me.venues, e.me.sections, e.me.switch], [false, [], [], true], 'unreadable "' + v + '" opens nothing');
    assert.equal(e.days.split('\n').length, 1); assert.equal(e['table invoices'], 0); assert.equal(e['table sales_lines'], 0); assert.deepEqual(e.start.venues, []); assert.deepEqual(e.mine.teams, []); }
  const all3 = await everything(O, 'foh:1,2,3'); assert.equal(all3.me.owner, false); assert.equal(all3['table invoices'], 0); assert.equal(all3.wages.split('\n').length, 1); assert.equal(all3.me.venues.length, 3);
  await assert.rejects(as('', null, 'select me()', [], 'anon'), /permission denied/); await assert.rejects(as(O, 'chef:1', 'select private.view_as_raw()'), /permission denied/);
  console.log('view as: all checks pass (' + Object.keys(asFoh).length + ' questions per login, ' + tables.length + ' tables)');
}
