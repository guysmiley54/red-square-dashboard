/* Red Square Dashboard: who a login is, which sections it gets, and the owner's "view as". Safe to run again.

   VIEW AS. The owner's pages can send one extra line with every question to the database:
       x-view-as: chef:1        a head chef at venue 1
       x-view-as: foh:1,2       a front of house manager at venues 1 and 2
   While it is there the database answers as if that person had asked. The owner is no longer the
   owner, sees only those venues and only that person's teams. Every rule already reads
   private.is_owner(), my_venues(), can_see_venue() and can_see_team(), so nothing else changes and
   what the owner sees is decided by the same rules a real login would meet.

   It can only take access away. It is read only when the login really is the owner, so anyone else
   sending it changes nothing. A line that can't be read gives no access at all, so a typo never
   looks like "staff can see everything".

   The test stand-in for a real staff login is: a role in app_users, rows in user_venues, and rows in
   team_access for private.role_areas(role) at those venues. Set real logins up the same way. */

alter table public.app_users drop constraint if exists app_users_role_check;
alter table public.app_users add constraint app_users_role_check
  check (role in ('owner', 'chef', 'foh', 'manager', 'staff'));

-- The teams a role leads, as Deputy spells them (Luma calls them Bar and BOH)
create or replace function private.role_areas(r text)
returns text[] language sql immutable set search_path = '' as $$
  select case r when 'chef' then array['Kitchen', 'BOH'] when 'foh' then array['FOH', 'Bar'] else array[]::text[] end;
$$;

create or replace function private.real_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_users
                 where user_id = (select auth.uid()) and role = 'owner');
$$;

-- What the owner asked to view as, exactly as sent. Nothing for anyone else.
create or replace function private.view_as_raw()
returns text language sql stable security definer set search_path = '' as $$
  select case when private.real_owner() then
    nullif(trim(nullif(current_setting('request.headers', true), '')::json ->> 'x-view-as'), '') end;
$$;

create or replace function private.viewing()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.view_as_raw() is not null;
$$;

create or replace function private.view_role()
returns text language sql stable security definer set search_path = '' as $$
  select case when r ~ '^(chef|foh):[0-9]{1,4}(,[0-9]{1,4}){0,9}$' then split_part(r, ':', 1) end
  from (select private.view_as_raw() as r) x;
$$;

create or replace function private.view_venues()
returns setof smallint language sql stable security definer set search_path = '' as $$
  select v.id from public.venues v
  where private.view_role() is not null
    and v.id::text = any (string_to_array(split_part(private.view_as_raw(), ':', 2), ','));
$$;

create or replace function private.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.real_owner() and not private.viewing();
$$;

create or replace function private.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select case when private.viewing() then private.view_role()
              else (select role from public.app_users where user_id = (select auth.uid())) end;
$$;

create or replace function private.my_venues()
returns setof smallint language sql stable security definer set search_path = '' as $$
  select v.id from public.venues v where private.is_owner()
  union
  select uv.venue_id from public.user_venues uv where uv.user_id = (select auth.uid()) and not private.viewing()
  union
  select private.view_venues();
$$;

create or replace function private.can_see_venue(v smallint)
returns boolean language sql stable security definer set search_path = '' as $$
  select v in (select private.my_venues());
$$;

create or replace function private.can_see_team(v smallint, a text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when private.viewing()
    then v in (select private.view_venues()) and a = any (private.role_areas(private.view_role()))
    else private.is_owner()
      or exists (select 1 from public.team_access
                 where user_id = (select auth.uid()) and venue_id = v and area = a) end;
$$;

revoke all on function private.role_areas(text), private.real_owner(), private.view_as_raw(), private.viewing(),
  private.view_role(), private.view_venues(), private.my_role() from public;
revoke all on function private.is_owner(), private.my_venues(), private.can_see_venue(smallint),
  private.can_see_team(smallint, text) from public;
grant execute on function private.is_owner(), private.my_venues(), private.can_see_venue(smallint),
  private.can_see_team(smallint, text) to authenticated;

/* Who is asking and what the menu should show. The menu only draws what this says: the sections
   themselves are still guarded by their own rules.
   switch: this login may use "view as" (the owner, whether or not it is on right now).
   central and hq are the old Cambridge Central and Glenorchy HQ pages, listed by venue so the menu can link
   them. They still read the public Sheets and are NOT guarded by the database. Buying replaces them. */
create or replace function public.me()
returns json language sql stable security definer set search_path = '' as $$
  with w as (
    select private.is_owner() as owner, private.viewing() as viewing,
           exists (select 1 from private.my_venues()) as has_venue,
           exists (select 1 from public.roster_teams t where private.can_see_team(t.venue_id, t.area)) as has_team,
           exists (select 1 from public.venues x where x.code in ('cambridge', 'luma') and x.id in (select private.my_venues())) as central,
           exists (select 1 from public.venues x where x.code = 'glenorchy' and x.id in (select private.my_venues())) as hq
  )
  select json_build_object(
    'name', (select display_name from public.app_users where user_id = (select auth.uid())),
    'role', private.my_role(),
    'owner', w.owner,
    'switch', private.real_owner(),
    'viewing', case when w.viewing then json_build_object('role', private.view_role(),
                 'venues', coalesce((select json_agg(v.id order by v.sort_order) from public.venues v
                                     where v.id in (select private.view_venues())), '[]'::json)) end,
    'venues', coalesce((select json_agg(json_build_object('id', v.id, 'name', v.name) order by v.sort_order)
                        from public.venues v where v.id in (select private.my_venues())), '[]'::json),
    'everywhere', case when private.real_owner() then
                    (select json_agg(json_build_object('id', v.id, 'name', v.name) order by v.sort_order) from public.venues v) end,
    'sections', (select coalesce(json_agg(s.k order by s.n), '[]'::json)
                 from (values (1, 'sales', w.has_venue), (2, 'roster', w.has_team), (3, 'central', w.central), (4, 'hq', w.hq), (5, 'money', w.owner)) s(n, k, ok)
                 where s.ok))
  from w;
$$;
revoke all on function public.me() from public, anon;
grant execute on function public.me() to authenticated;
