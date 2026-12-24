-- ROSTER CHECK: database side.  NOT YET APPLIED to the live project.
--
-- A manager never gets read access to roster_shifts or sales_lines. She calls
-- roster_check(), which works out the answer inside the database and returns team
-- totals only. Don't give her a user_venues row: that would open the raw sales lines.
--
-- This repo is public. The staffing thresholds are based on real takings, so they are
-- entered straight into roster_rules at install and never written down here.

-- Who may see which team
create table public.team_access (
  user_id   uuid not null references public.app_users(user_id) on delete cascade,
  venue_id  smallint not null references public.venues(id),
  area      text not null,
  primary key (user_id, venue_id, area)
);

-- What counts as thin or heavy, per team. Half hours are numbered from midnight: 16 = 8am.
create table public.roster_rules (
  venue_id     smallint not null references public.venues(id),
  area         text not null,
  thin_above   numeric not null,            -- expected sales per staff hour above this = thin
  heavy_below  numeric not null,            -- and below this = heavy
  min_staff    smallint not null default 2, -- never suggest going under this
  check_from   smallint not null default 16,-- before this is set-up, not judged
  check_to     smallint not null default 30,-- from here on is close-down, not judged
  primary key (venue_id, area),
  check (thin_above > heavy_below and check_to > check_from)
);

-- Days that aren't normal: left out of the history, and flagged when they're coming up
create table public.special_days (
  day    date primary key,
  label  text not null
);
insert into public.special_days (day, label) values
  ('2026-10-22', 'Royal Hobart Show Day'),
  ('2026-12-25', 'Christmas Day'),
  ('2026-12-26', 'Boxing Day'),
  ('2026-12-28', 'Boxing Day public holiday'),
  ('2027-01-01', 'New Year''s Day'),
  ('2027-01-26', 'Australia Day'),
  ('2027-02-08', 'Royal Hobart Regatta'),
  ('2027-03-08', 'Eight Hours Day'),
  ('2027-03-26', 'Good Friday'),
  ('2027-03-29', 'Easter Monday'),
  ('2027-04-25', 'Anzac Day'),
  ('2027-06-14', 'King''s Birthday'),
  ('2027-12-25', 'Christmas Day'),
  ('2027-12-27', 'Christmas Day public holiday'),
  ('2027-12-28', 'Boxing Day public holiday');

-- "This Saturday will be bigger than usual"
create table public.roster_day_notes (
  venue_id    smallint not null references public.venues(id),
  area        text not null,
  day         date not null,
  pct         smallint not null default 0 check (pct between -80 and 150),
  note        text check (char_length(note) <= 200),
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  primary key (venue_id, area, day)
);

-- Who opened it and when
create table public.page_views (
  id       bigint generated always as identity primary key,
  user_id  uuid not null,
  page     text not null,
  at       timestamptz not null default now()
);

alter table public.team_access      enable row level security;
alter table public.roster_rules     enable row level security;
alter table public.special_days     enable row level security;
alter table public.roster_day_notes enable row level security;
alter table public.page_views       enable row level security;

revoke all on public.team_access, public.roster_rules, public.special_days,
              public.roster_day_notes, public.page_views from anon, authenticated;
grant select, insert, update, delete on public.team_access, public.roster_rules, public.special_days to authenticated;
grant select on public.roster_day_notes, public.page_views to authenticated;
grant all on public.team_access, public.roster_rules, public.special_days,
             public.roster_day_notes, public.page_views to service_role;

create policy "owner manages team access" on public.team_access
  for all to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));
create policy "owner manages rules" on public.roster_rules
  for all to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));
create policy "owner manages special days" on public.special_days
  for all to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));
create policy "owner reads day notes" on public.roster_day_notes
  for select to authenticated using ((select private.is_owner()));
create policy "owner reads page views" on public.page_views
  for select to authenticated using ((select private.is_owner()));

create or replace function private.can_see_team(v smallint, a text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_owner()
      or exists (select 1 from public.team_access
                 where user_id = (select auth.uid()) and venue_id = v and area = a);
$$;
revoke all on function private.can_see_team(smallint, text) from public;
grant execute on function private.can_see_team(smallint, text) to authenticated;

-- Expected sales per half hour for one day: the last 8 normal same weekdays, without the
-- best and worst of them, averaged. Days when the feed dropped out are skipped, because
-- their sales land in one lump.
create or replace function private.expected_sales(v smallint, d date)
returns table (b smallint, amount numeric, days_used int)
language sql stable security definer set search_path = '' as $$
  with today as (select (now() at time zone 'Australia/Hobart')::date as t),
  lines as (
    select s.trade_date,
           (extract(hour from s.ts) * 2 + floor(extract(minute from s.ts) / 30))::smallint as b,
           sum(s.sales) as amount
    from public.sales_lines s, today
    where s.venue_id = v
      and s.trade_date >= least(d, today.t) - 112
      and s.trade_date <  least(d, today.t)
      and extract(isodow from s.trade_date) = extract(isodow from d)
      and not exists (select 1 from public.special_days x where x.day = s.trade_date)
    group by 1, 2
  ),
  days as (
    select l.trade_date, sum(l.amount) as total,
           max(l.amount) filter (where l.b between 16 and 27) as biggest,
           count(*) filter (where l.b between 16 and 27 and l.amount > 0) as busy_slots
    from lines l group by 1
  ),
  recent as (
    select trade_date, total from days
    where total > 0 and busy_slots >= 10 and biggest <= total * 0.35
    order by trade_date desc limit 8
  ),
  ranked as (
    select trade_date, count(*) over () as n,
           row_number() over (order by total, trade_date) as lo,
           row_number() over (order by total desc, trade_date desc) as hi
    from recent
  ),
  used as (select trade_date from ranked where n < 5 or (lo > 1 and hi > 1)),
  k as (select count(*)::int as n from used)
  select l.b, sum(l.amount) / k.n, k.n
  from lines l join used u using (trade_date) cross join k
  group by l.b, k.n;
$$;
revoke all on function private.expected_sales(smallint, date) from public, authenticated;

create or replace function public.roster_check(p_monday date, p_venue smallint default 1, p_area text default 'FOH')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  mon date := date_trunc('week', p_monday)::date;
  out jsonb;
begin
  if not coalesce(private.can_see_team(p_venue, p_area), false) then
    raise exception 'You don''t have access to this team' using errcode = '42501';
  end if;

  with week as (select (mon + i)::date as d from generate_series(0, 6) i),
  sh as (
    select r.*, row_number() over (order by r.starts, r.ends, r.deputy_id) as ord,
           case when r.ends > r.starts
                then least(1, r.hours / (extract(epoch from r.ends - r.starts) / 3600)) else 0 end as share
    from public.roster_shifts r
    where r.venue_id = p_venue and r.area = p_area and r.kind = 'shift'
      and r.shift_date between mon and mon + 6
  ),
  slots as (
    select w.d, g.b::smallint as b, w.d + g.b * interval '30 minutes' as t
    from week w cross join generate_series(0, 47) g(b)
  ),
  -- Breaks are taken out evenly across the shift, because Deputy doesn't say when they fall
  staff as (
    select s.d, s.b, sum(extract(epoch from least(sh.ends, s.t + interval '30 minutes') - greatest(sh.starts, s.t))
                         / 1800 * sh.share) as n
    from slots s join sh on not sh.is_open and sh.shift_date = s.d
     and sh.starts < s.t + interval '30 minutes' and sh.ends > s.t
    group by 1, 2
  ),
  expected as (select w.d, e.b, e.amount * (1 + coalesce(n.pct, 0) / 100.0) as amount, e.days_used
               from week w
               cross join lateral private.expected_sales(p_venue, w.d) e
               left join public.roster_day_notes n
                 on n.venue_id = p_venue and n.area = p_area and n.day = w.d),
  curve as (
    select s.d, jsonb_agg(jsonb_build_array(s.b, round(coalesce(e.amount, 0)), round(coalesce(st.n, 0), 2))
                          order by s.b) as slots
    from slots s
    left join expected e on e.d = s.d and e.b = s.b
    left join staff st   on st.d = s.d and st.b = s.b
    where coalesce(e.amount, 0) >= 1 or st.n > 0
    group by s.d
  ),
  per as (
    select w.d,
           (select round(sum(amount)) from expected e where e.d = w.d) as sales,
           (select max(days_used) from expected e where e.d = w.d) as days_used,
           count(distinct sh.employee) filter (where not sh.is_open) as people,
           coalesce(sum(sh.hours) filter (where not sh.is_open), 0) as hours,
           coalesce(sum(sh.cost)  filter (where not sh.is_open), 0) as cost,
           count(*) filter (where not sh.is_open and sh.cost_source = 'none') as uncosted,
           count(*) filter (where not sh.is_open and sh.published is false) as drafts,
           count(*) filter (where sh.is_open) as open_shifts,
           coalesce(jsonb_agg(jsonb_build_object(
             'who', case when sh.is_open then null else sh.employee end,
             'from', to_char(sh.starts, 'HH24:MI'), 'to', to_char(sh.ends, 'HH24:MI'),
             'hours', sh.hours, 'open', sh.is_open) order by sh.ord) filter (where sh.deputy_id is not null), '[]') as shifts
    from week w left join sh on sh.shift_date = w.d
    group by w.d
  ),
  -- A day with fewer than 3 people keeps its cost to itself. If that is only one day, the
  -- next smallest is held back too, or the week total would give it away.
  hide as (
    select d, people > 0 and (people < 3 or
             (count(*) filter (where people between 1 and 2) over () = 1
              and row_number() over (partition by people > 2 order by people, d) = 1)) as h
    from per
  )
  select jsonb_build_object(
    'monday', mon, 'area', p_area,
    'venue', (select name from public.venues where id = p_venue),
    'rules', (select to_jsonb(x) - 'venue_id' - 'area' from public.roster_rules x
              where x.venue_id = p_venue and x.area = p_area),
    'sales_to', (select max(trade_date) from public.daily_venue_sales where venue_id = p_venue),
    'roster_at', (select max(synced_at) from public.roster_shifts),
    'cost', (select round(sum(cost)) from per),
    'sales', (select round(sum(sales)) from per where people > 0),
    'hours', (select round(sum(hours), 1) from per),
    'days', (select jsonb_agg(jsonb_build_object(
        'day', per.d, 'sales', per.sales, 'days_used', coalesce(per.days_used, 0),
        'people', per.people, 'hours', round(per.hours, 1),
        'cost', case when hide.h then null else round(per.cost) end, 'cost_hidden', hide.h,
        'uncosted', per.uncosted, 'drafts', per.drafts, 'open', per.open_shifts,
        'pct', coalesce(n.pct, 0), 'note', n.note,
        'special', (select label from public.special_days sd where sd.day = per.d),
        'slots', coalesce(curve.slots, '[]'), 'shifts', per.shifts) order by per.d)
      from per join hide using (d) left join curve using (d)
      left join public.roster_day_notes n on n.venue_id = p_venue and n.area = p_area and n.day = per.d)
  ) into out;
  return out;
end $$;

create or replace function public.roster_note(p_day date, p_pct int, p_note text,
                                              p_venue smallint default 1, p_area text default 'FOH')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.can_see_team(p_venue, p_area), false) then
    raise exception 'You don''t have access to this team' using errcode = '42501';
  end if;
  insert into public.roster_day_notes (venue_id, area, day, pct, note, updated_by)
  values (p_venue, p_area, p_day, p_pct, nullif(trim(p_note), ''), (select auth.uid()))
  on conflict (venue_id, area, day) do update
    set pct = excluded.pct, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.log_view(p_page text)
returns void language sql security definer set search_path = '' as $$
  insert into public.page_views (user_id, page)
  select (select auth.uid()), left(p_page, 40)
  where exists (select 1 from public.app_users where user_id = (select auth.uid()));
$$;

revoke all on function public.roster_check(date, smallint, text) from public, anon;
revoke all on function public.roster_note(date, int, text, smallint, text) from public, anon;
revoke all on function public.log_view(text) from public, anon;
grant execute on function public.roster_check(date, smallint, text) to authenticated;
grant execute on function public.roster_note(date, int, text, smallint, text) to authenticated;
grant execute on function public.log_view(text) to authenticated;
