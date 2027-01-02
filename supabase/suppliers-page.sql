/* Supplier Explorer on Supabase (suppliers.html). Safe to run again. Needs invoices.sql and sales-page.sql.
   Everything comes back as CSV with the same headings as the Sheet tabs, so the page reads it with
   the code it already had. All three functions run as the person signed in: the tables are
   owner-only, so any other login gets headings and no rows. */

create or replace function private.tab_csv(p jsonb)
returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(
    (select coalesce(string_agg(private.csv(c), ',' order by i), '') from jsonb_array_elements_text(r) with ordinality x(c, i)),
    E'\n' order by n), '')
  from jsonb_array_elements(p) with ordinality y(r, n);
$$;
revoke all on function private.tab_csv(jsonb) from public;
grant execute on function private.tab_csv(jsonb) to authenticated;

/* Who you are, the small lists (one CSV per Sheet tab) and sales per venue per day. */
create or replace function public.supplier_start()
returns json language sql stable security invoker set search_path = '' as $$
  select json_build_object(
    'owner', private.is_owner(),
    'name', (select display_name from public.app_users where user_id = (select auth.uid())),
    'copied', (select max(synced_at) from public.invoices),
    'tabs', coalesce((select json_object_agg(name, private.tab_csv(rows)) from public.sheet_tabs), '{}'::json),
    'daily', 'date,venue,sales' || coalesce((
      select string_agg(E'\n' || d.trade_date || ',' || private.csv(v.name) || ',' || trim_scale(d.sales), '' order by d.trade_date, v.id)
      from public.daily_venue_sales d join public.venues v on v.id = d.venue_id), ''));
$$;

create or replace function public.supplier_invoices()
returns text language sql stable security invoker set search_path = '' as $$
  select 'scanned,venue,supplier,invoice_number,invoice_date,subtotal,gst,freight,total,category,type,status,source,pdf_url,cdl,order_ref' || coalesce(string_agg(
    E'\n' || to_char(i.scanned, 'YYYY-MM-DD HH24:MI:SS') || ',' || private.csv(v.name) || ',' || private.csv(i.supplier) || ',' || private.csv(i.invoice_number)
    || ',' || coalesce(i.invoice_date::text, '') || ',' || trim_scale(i.subtotal) || ',' || trim_scale(i.gst) || ',' || trim_scale(i.freight) || ',' || trim_scale(i.total)
    || ',' || private.csv(i.category) || ',' || i.type || ',' || private.csv(i.status) || ',' || private.csv(i.source) || ',' || private.csv(i.pdf_url)
    || ',' || coalesce(trim_scale(i.cdl)::text, '') || ',' || private.csv(i.order_ref), '' order by i.sheet_row), '')
  from public.invoices i join public.venues v on v.id = i.venue_id;
$$;

create or replace function public.supplier_lines()
returns text language sql stable security invoker set search_path = '' as $$
  select 'invoice_number,supplier,venue,item_code,description,qty,unit,unit_price,line_total' || coalesce(string_agg(
    E'\n' || private.csv(l.invoice_number) || ',' || private.csv(l.supplier) || ',' || private.csv(v.name) || ',' || private.csv(l.item_code) || ',' || private.csv(l.description)
    || ',' || trim_scale(l.qty) || ',' || private.csv(l.unit) || ',' || coalesce(trim_scale(l.unit_price)::text, '') || ',' || trim_scale(l.line_total), '' order by l.sheet_row), '')
  from public.invoice_lines l join public.venues v on v.id = l.venue_id;
$$;

revoke all on function public.supplier_start(), public.supplier_invoices(), public.supplier_lines() from public, anon;
grant execute on function public.supplier_start(), public.supplier_invoices(), public.supplier_lines() to authenticated;
