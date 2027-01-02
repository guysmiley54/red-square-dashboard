/* Supplier invoices, their lines, and the small lists the dashboards read, copied from BG Ops Data.
   Owner only for now: the list includes rent, accounting and finance bills. Safe to run again.

   The Sheet stays the original. Each row keeps its Sheet row number, so a copy changes only the rows
   that changed, and any figure here can be traced back to its cell.
   sync_invoices: both tabs in one go, so nobody reads an invoice without its lines.
   sync_sales_lists: Overrides and ItemMap, which nothing kept in step before.
   sync_tab: the small lists, kept as they are in the Sheet. */

create table if not exists public.invoices (
  sheet_row      integer primary key,
  scanned        timestamp not null,
  venue_id       smallint not null references public.venues(id),
  supplier       text not null,
  invoice_number text not null,
  invoice_date   date,
  spend_date     date generated always as (coalesce(invoice_date, scanned::date)) stored,
  subtotal       numeric not null,
  gst            numeric not null,
  freight        numeric not null,
  total          numeric not null,
  category       text not null,
  type           text not null check (type in ('invoice','credit_note','superseded')),
  status         text not null,
  source         text not null,
  pdf_url        text,
  cdl            numeric,
  order_ref      text,
  synced_at      timestamptz not null default now()
);
comment on table public.invoices is 'Copy of the Invoices tab. Owner only. type superseded = an order replaced by its tax invoice: leave out of spend.';
comment on column public.invoices.spend_date is 'The invoice date, or the day it was scanned when the date could not be read.';
create index if not exists invoices_spend_date on public.invoices (spend_date);
create index if not exists invoices_venue on public.invoices (venue_id);

create table if not exists public.invoice_lines (
  sheet_row      integer primary key,
  invoice_number text not null,
  supplier       text not null,
  venue_id       smallint not null references public.venues(id),
  item_code      text,
  description    text not null,
  qty            numeric not null,
  unit           text,
  unit_price     numeric,
  line_total     numeric not null,
  synced_at      timestamptz not null default now()
);
comment on table public.invoice_lines is 'Copy of the InvoiceLines tab. Owner only. Joins to invoices on supplier and invoice_number.';
create index if not exists invoice_lines_invoice on public.invoice_lines (invoice_number, supplier);
create index if not exists invoice_lines_venue on public.invoice_lines (venue_id);

create table if not exists public.sheet_tabs (
  name      text primary key,
  rows      jsonb not null check (jsonb_typeof(rows) = 'array'),
  synced_at timestamptz not null default now()
);
comment on table public.sheet_tabs is 'Small BG Ops Data lists as they appear in the Sheet, heading row first. Owner only: Sales holds wages.';

do $$ declare t text; begin
  foreach t in array array['invoices','invoice_lines','sheet_tabs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('drop policy if exists "owner reads %s" on public.%I', t, t);
    execute format('create policy "owner reads %s" on public.%I for select to authenticated using ((select private.is_owner()))', t, t);
  end loop;
end $$;

/* Each row arrives as [sheet row, then the tab's columns in order]. */
create or replace function public.sync_invoices(p_invoices jsonb, p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path = '' set statement_timeout = '60s' as $$
declare v_bad text; v_new int; v_old int; v_inv int; v_lin int; v_gone int; v_gone2 int;
begin
  perform pg_advisory_xact_lock(hashtext('sync_invoices'));
  v_new := jsonb_array_length(p_invoices); select count(*) into v_old from public.invoices;
  if v_new = 0 or v_new < v_old * 0.9 then raise exception 'Only % invoices sent against % held. Kept what was there.', v_new, v_old; end if;
  v_new := jsonb_array_length(p_lines); select count(*) into v_old from public.invoice_lines;
  if v_new = 0 or v_new < v_old * 0.9 then raise exception 'Only % lines sent against % held. Kept what was there.', v_new, v_old; end if;

  select string_agg(x.w, ', ') into v_bad from (
    select 'Invoices row ' || (r->>0) || ' (' || coalesce(r->>2, '') || ')' w from jsonb_array_elements(p_invoices) r
      where not exists (select 1 from public.venues v where v.name = r->>2)
    union all
    select 'InvoiceLines row ' || (r->>0) || ' (' || coalesce(r->>3, '') || ')' from jsonb_array_elements(p_lines) r
      where not exists (select 1 from public.venues v where v.name = r->>3)
    limit 5) x;
  if v_bad is not null then raise exception 'Unknown venue: %. Kept what was there.', v_bad; end if;

  insert into public.invoices as t (sheet_row, scanned, venue_id, supplier, invoice_number, invoice_date, subtotal, gst, freight, total,
                                    category, type, status, source, pdf_url, cdl, order_ref)
  select (r->>0)::int, (r->>1)::timestamp, v.id, r->>3, r->>4, nullif(r->>5, '')::date, (r->>6)::numeric, (r->>7)::numeric, (r->>8)::numeric, (r->>9)::numeric,
         r->>10, r->>11, r->>12, r->>13, nullif(r->>14, ''), (r->>15)::numeric, nullif(r->>16, '')
  from jsonb_array_elements(p_invoices) r join public.venues v on v.name = r->>2
  on conflict (sheet_row) do update set scanned = excluded.scanned, venue_id = excluded.venue_id, supplier = excluded.supplier,
    invoice_number = excluded.invoice_number, invoice_date = excluded.invoice_date, subtotal = excluded.subtotal, gst = excluded.gst,
    freight = excluded.freight, total = excluded.total, category = excluded.category, type = excluded.type, status = excluded.status,
    source = excluded.source, pdf_url = excluded.pdf_url, cdl = excluded.cdl, order_ref = excluded.order_ref, synced_at = now()
  where (t.scanned, t.venue_id, t.supplier, t.invoice_number, t.invoice_date, t.subtotal, t.gst, t.freight, t.total, t.category, t.type, t.status,
         t.source, t.pdf_url, t.cdl, t.order_ref) is distinct from
        (excluded.scanned, excluded.venue_id, excluded.supplier, excluded.invoice_number, excluded.invoice_date, excluded.subtotal, excluded.gst,
         excluded.freight, excluded.total, excluded.category, excluded.type, excluded.status, excluded.source, excluded.pdf_url, excluded.cdl, excluded.order_ref);
  get diagnostics v_inv = row_count;
  delete from public.invoices t where t.sheet_row not in (select (r->>0)::int from jsonb_array_elements(p_invoices) r);
  get diagnostics v_gone = row_count;

  insert into public.invoice_lines as t (sheet_row, invoice_number, supplier, venue_id, item_code, description, qty, unit, unit_price, line_total)
  select (r->>0)::int, r->>1, r->>2, v.id, nullif(r->>4, ''), r->>5, (r->>6)::numeric, nullif(r->>7, ''), (r->>8)::numeric, (r->>9)::numeric
  from jsonb_array_elements(p_lines) r join public.venues v on v.name = r->>3
  on conflict (sheet_row) do update set invoice_number = excluded.invoice_number, supplier = excluded.supplier, venue_id = excluded.venue_id,
    item_code = excluded.item_code, description = excluded.description, qty = excluded.qty, unit = excluded.unit,
    unit_price = excluded.unit_price, line_total = excluded.line_total, synced_at = now()
  where (t.invoice_number, t.supplier, t.venue_id, t.item_code, t.description, t.qty, t.unit, t.unit_price, t.line_total) is distinct from
        (excluded.invoice_number, excluded.supplier, excluded.venue_id, excluded.item_code, excluded.description, excluded.qty, excluded.unit,
         excluded.unit_price, excluded.line_total);
  get diagnostics v_lin = row_count;
  delete from public.invoice_lines t where t.sheet_row not in (select (r->>0)::int from jsonb_array_elements(p_lines) r);
  get diagnostics v_gone2 = row_count;

  return jsonb_build_object('invoices', (select count(*) from public.invoices), 'total', (select sum(total) from public.invoices),
    'lines', (select count(*) from public.invoice_lines), 'line_total', (select sum(line_total) from public.invoice_lines),
    'changed', v_inv + v_lin, 'removed', v_gone + v_gone2);
end $$;

/* Overrides: [kind, from, group, type, service, confidence]. ItemMap: [item_from, maps_to].
   The Sheet repeats some names and the dashboards use the last one, so the last one is what is kept. */
create or replace function public.sync_sales_lists(p_overrides jsonb, p_items jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_o int; v_i int; v_old int;
begin
  perform pg_advisory_xact_lock(hashtext('sync_sales_lists'));
  delete from public.sales_overrides where id is not null; get diagnostics v_old = row_count;
  insert into public.sales_overrides (kind, from_name, grp, type, service, confidence)
  select k, f, g, t, s, c from (
    select distinct on (r->>0, r->>1) r->>0 k, r->>1 f, nullif(r->>2, '') g, nullif(r->>3, '') t, nullif(r->>4, '') s, nullif(r->>5, '') c, n
    from jsonb_array_elements(p_overrides) with ordinality x(r, n) where r->>1 <> '' order by r->>0, r->>1, n desc) q order by n;
  get diagnostics v_o = row_count;
  if v_o = 0 or v_o < v_old * 0.8 then raise exception 'Only % overrides sent against % held. Kept what was there.', v_o, v_old; end if;
  delete from public.item_map where item_from is not null; get diagnostics v_old = row_count;
  insert into public.item_map (item_from, maps_to)
  select distinct on (r->>0) r->>0, r->>1 from jsonb_array_elements(p_items) with ordinality x(r, n) where r->>0 <> '' and r->>1 <> '' order by r->>0, n desc;
  get diagnostics v_i = row_count;
  if v_i = 0 or v_i < v_old * 0.8 then raise exception 'Only % item names sent against % held. Kept what was there.', v_i, v_old; end if;
  return jsonb_build_object('overrides', v_o, 'items', v_i);
end $$;

create or replace function public.sync_tab(p_name text, p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_new int := jsonb_array_length(p_rows); v_old int;
begin
  select jsonb_array_length(rows) into v_old from public.sheet_tabs where name = p_name;
  if v_new = 0 or v_new < coalesce(v_old, 0) * 0.5 then raise exception '%: only % rows sent against % held. Kept what was there.', p_name, v_new, coalesce(v_old, 0); end if;
  insert into public.sheet_tabs (name, rows) values (p_name, p_rows)
  on conflict (name) do update set rows = excluded.rows, synced_at = now();
  return v_new - 1;
end $$;

revoke all on function public.sync_invoices(jsonb, jsonb), public.sync_sales_lists(jsonb, jsonb), public.sync_tab(text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_invoices(jsonb, jsonb), public.sync_sales_lists(jsonb, jsonb), public.sync_tab(text, jsonb) to service_role;
