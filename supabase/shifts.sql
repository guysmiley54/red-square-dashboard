/* Actual shifts and wages, from Deputy by way of the DeputyShifts tab. Owner only. Safe to run again.
   replace_shifts: the script swaps the lot in one go, so nobody ever reads a half-loaded table.
   sales_wages: the owner's shifts from a date on, as CSV for sales.html. Anyone else gets no rows. */
create table if not exists public.shifts (
  id          bigint generated always as identity primary key,
  shift_date  date not null,
  venue_id    smallint not null references public.venues(id),
  kind        text not null check (kind in ('shift','training','leave')),
  area        text,
  employee    text not null,
  starts      time,
  ends        time,
  hours       numeric(6,2) not null,
  cost        numeric(10,2) not null,
  cost_basis  text not null check (cost_basis in ('final','salary','pending')),
  rate        numeric(10,4),
  synced_at   timestamptz not null default now()
);
comment on table public.shifts is 'Worked shifts and wage cost from Deputy. Owner only: contains pay.';
create index if not exists shifts_date on public.shifts (shift_date);
alter table public.shifts enable row level security;
revoke all on public.shifts from anon, authenticated;
grant select on public.shifts to authenticated;
grant select, insert, update, delete on public.shifts to service_role;
drop policy if exists "owner reads shifts" on public.shifts;
create policy "owner reads shifts" on public.shifts for select to authenticated using ((select private.is_owner()));

create or replace function public.replace_shifts(p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_from date; v_new int; v_old int;
begin
  select min((r->>'d')::date), count(*) into v_from, v_new from jsonb_array_elements(p_rows) r;
  if v_new = 0 then raise exception 'No shifts sent. Kept what was there.'; end if;
  select count(*) into v_old from public.shifts;
  if v_new < v_old * 0.8 then raise exception 'Only % shifts sent against % held. Kept what was there.', v_new, v_old; end if;
  delete from public.shifts where shift_date >= v_from;
  insert into public.shifts (shift_date, venue_id, kind, area, employee, starts, ends, hours, cost, cost_basis, rate)
  select (r->>'d')::date, (r->>'v')::smallint, r->>'k', nullif(r->>'a', ''), r->>'n', nullif(r->>'s', '')::time, nullif(r->>'e', '')::time,
         (r->>'h')::numeric, (r->>'c')::numeric, r->>'b', nullif(r->>'r', '')::numeric
  from jsonb_array_elements(p_rows) with ordinality x(r, n) order by n;
  return v_new;
end $$;
revoke all on function public.replace_shifts(jsonb) from public, anon, authenticated;
grant execute on function public.replace_shifts(jsonb) to service_role;

create or replace function public.sales_wages(p_from date)
returns text language sql stable security invoker set search_path = '' as $$
  select 'date,venue,kind,area,employee,start,end,hours,cost,costed,rate' || coalesce(string_agg(
    E'\n' || s.shift_date || ',' || private.csv(v.name) || ',' || s.kind || ',' || private.csv(s.area) || ',' || private.csv(s.employee)
    || ',' || coalesce(to_char(s.starts, 'HH24:MI'), '') || ',' || coalesce(to_char(s.ends, 'HH24:MI'), '')
    || ',' || trim_scale(s.hours) || ',' || trim_scale(s.cost) || ',' || s.cost_basis || ',' || coalesce(trim_scale(s.rate)::text, ''), '' order by s.id), '')
  from public.shifts s join public.venues v on v.id = s.venue_id where s.shift_date >= p_from;
$$;
revoke all on function public.sales_wages(date) from public, anon;
grant execute on function public.sales_wages(date) to authenticated;
