/* Sales Explorer on Supabase. Safe to run again.
   1. Access rules work out WHICH venues once per query. They used to ask once per row, which took
      9 seconds on a month of sales. Supabase stops a query at 8.
   2. sales_start: who you are, what you can see, and the name clean-up lists.
   3. sales_days: the sales lines for the days asked for, as CSV.
   Both functions run as the person signed in, so the access rules still decide what comes back. */

-- Replaced since by supabase/view-as.sql (the owner's "view as"). If this file is run again, run that one after it.
create or replace function private.my_venues()
returns setof smallint language sql stable security definer set search_path = '' as $$
  select v.id from public.venues v where private.is_owner()
  union
  select uv.venue_id from public.user_venues uv where uv.user_id = (select auth.uid());
$$;
revoke all on function private.my_venues() from public;
grant execute on function private.my_venues() to authenticated;

drop policy if exists "venue staff read sales" on public.sales_lines;
create policy "venue staff read sales" on public.sales_lines
  for select to authenticated using (venue_id in (select private.my_venues()));
drop policy if exists "venue staff read daily" on public.daily_venue_sales;
create policy "venue staff read daily" on public.daily_venue_sales
  for select to authenticated using (venue_id in (select private.my_venues()));

create or replace function private.csv(v text)
returns text language sql immutable set search_path = '' as $$
  select case when v ~ '[",\r\n]' then '"' || replace(v, '"', '""') || '"' else coalesce(v, '') end;
$$;
revoke all on function private.csv(text) from public;
grant execute on function private.csv(text) to authenticated;

create or replace function public.sales_start()
returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'owner', private.is_owner(),
    'name', (select display_name from public.app_users where user_id = (select auth.uid())),
    'venues', coalesce((select json_agg(name order by sort_order) from public.venues
                        where id in (select private.my_venues())), '[]'::json),
    'items', 'item_from,maps_to' || coalesce((select string_agg(E'\n' || private.csv(item_from) || ',' || private.csv(maps_to), '' order by item_from)
                        from public.item_map), ''),
    'overrides', 'kind,from,group,type,service' || coalesce((select string_agg(E'\n' || kind || ',' || private.csv(from_name) || ',' || private.csv(grp) || ',' || private.csv(type) || ',' || private.csv(service), '' order by id)
                        from public.sales_overrides), ''));
$$;

create or replace function public.sales_days(p_days date[])
returns text language plpgsql stable security invoker set search_path = '' as $$
begin
  if coalesce(cardinality(p_days), 0) not between 1 and 70 then
    raise exception 'Ask for between 1 and 70 days' using errcode = '22023';
  end if;
  return 'timestamp,date,venue,category,department,item,qty,sales' || coalesce((
    select string_agg(E'\n' || to_char(s.ts, 'YYYY-MM-DD HH24:MI:SS') || ',' || s.trade_date || ',' || private.csv(v.name)
             || ',' || private.csv(s.category) || ',' || private.csv(s.department) || ',' || private.csv(s.item)
             || ',' || trim_scale(s.qty) || ',' || trim_scale(s.sales), '' order by s.id)
    from public.sales_lines s join public.venues v on v.id = s.venue_id
    where s.trade_date = any (p_days)), '');
end $$;

revoke all on function public.sales_start() from public, anon;
revoke all on function public.sales_days(date[]) from public, anon;
grant execute on function public.sales_start() to authenticated;
grant execute on function public.sales_days(date[]) to authenticated;
