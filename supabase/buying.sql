/* Buying on Supabase: which invoices each login may have. Safe to run again. Needs invoices.sql and view-as.sql.

   BOOKS. Cambridge Central is one ledger for Red Square Cambridge and Luma Kitchen (same building, Luma draws on
   Cambridge's deliveries). Glenorchy HQ is Glenorchy's. venues.books says which ledger a venue belongs to, and a
   login buys for every venue in the books of any venue it has. The owner has all of them.

   COST OF GOODS ONLY, for everyone but the owner. This is the rule Cambridge Central and Glenorchy HQ already apply
   in the browser (NON_COGS and rowGroup in order-builder.html), moved into the database so rent, energy, repairs,
   subscriptions and the other overheads are never sent to a staff login at all:
     - the supplier's name is followed through SupplierConfig's merge_into to where it ends up
     - its group there decides, or failing a group the invoice's own category
     - anything in the overheads list is left out
   tests/test-buying-sql.mjs checks this against the page's own code on the real invoices.

   The tables stay owner-only. Staff read through buying_invoices() and buying_lines(), which apply the two rules. */

alter table public.venues add column if not exists books text;
update public.venues set books = case when code in ('cambridge', 'luma') then 'cambridge' else code end where books is null;

create or replace function private.my_books()
returns setof smallint language sql stable security definer set search_path = '' as $$
  select v.id from public.venues v
  where v.books in (select x.books from public.venues x where x.id in (select private.my_venues()));
$$;

-- As the pages do it: lower case, letters and digits only
create or replace function private.norm(s text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(s, '')), '[^a-z0-9]', '', 'g');
$$;

-- SupplierConfig as the pages read it: one entry per supplier name, the last row for a name wins
create or replace function private.supplier_cfg()
returns table (k text, merge_to text, grp text) language sql stable security definer set search_path = '' as $$
  with t as (select rows from public.sheet_tabs where name = 'SupplierConfig'),
  h as (select (select min(i) - 1 from jsonb_array_elements_text(t.rows -> 0) with ordinality x(c, i) where lower(trim(c)) = 'supplier') as s,
               (select min(i) - 1 from jsonb_array_elements_text(t.rows -> 0) with ordinality x(c, i) where lower(trim(c)) = 'merge_into') as m,
               (select min(i) - 1 from jsonb_array_elements_text(t.rows -> 0) with ordinality x(c, i) where lower(trim(c)) = 'group') as g
        from t)
  select distinct on (private.norm(r ->> h.s::int)) private.norm(r ->> h.s::int), trim(coalesce(r ->> h.m::int, '')), trim(coalesce(r ->> h.g::int, ''))
  from t, h, jsonb_array_elements(t.rows) with ordinality y(r, n)
  where n > 1 and h.s is not null and private.norm(r ->> h.s::int) <> ''
  order by private.norm(r ->> h.s::int), n desc;
$$;

/* Where a supplier name ends up (fin) and the group it has there ('' when none), following merge_into the way the
   pages' applyCfg does: keep moving while the current name merges somewhere it has not already left. */
drop function if exists private.supplier_groups(text[]);
create function private.supplier_groups(names text[])
returns table (k text, fin text, grp text) language sql stable security definer set search_path = '' as $$
  with recursive cfg as (select * from private.supplier_cfg()),
  walk(start, cur, seen, depth) as (
    select n, n, array[]::text[], 0 from (select distinct private.norm(x) as n from unnest(names) x) s
    union all
    select w.start, private.norm(c.merge_to), w.seen || w.cur, w.depth + 1
    from walk w join cfg c on c.k = w.cur
    where c.merge_to <> '' and private.norm(c.merge_to) <> all (w.seen) and w.depth < 50
  ),
  fin as (select distinct on (start) start, cur from walk order by start, depth desc)
  select f.start, f.cur, coalesce((select c.grp from cfg c where c.k = f.cur), '') from fin f;
$$;

create or replace function private.is_cogs(grp text, category text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(trim(coalesce(nullif(nullif(grp, ''), 'Ungrouped'), nullif(category, ''), 'Ungrouped')))
    <> all (array['cleaning', 'equipment', 'repairs', 'maintenance', 'repairs & maintenance', 'utilities', 'energy', 'overheads',
                  'admin', 'insurance', 'rent', 'subscriptions', 'freight', 'waste', 'waste management', 'misc', 'other']);
$$;

-- The invoice rows this login may have: everything for the owner, its own books' cost of goods for anyone else
create or replace function private.buying_rows()
returns setof integer language sql stable security definer set search_path = '' as $$
  select i.sheet_row from public.invoices i where private.is_owner()
  union all
  select i.sheet_row
  from public.invoices i
  left join private.supplier_groups(array(select distinct supplier from public.invoices)) g on g.k = private.norm(i.supplier)
  where not private.is_owner()
    and i.venue_id in (select private.my_books())
    and private.is_cogs(g.grp, i.category);
$$;

revoke all on function private.my_books(), private.norm(text), private.supplier_cfg(), private.supplier_groups(text[]),
  private.is_cogs(text, text), private.buying_rows() from public;

/* Invoices and lines as CSV with the Sheet tabs' headings, so the page reads them with the code it already has. */
create or replace function public.buying_invoices()
returns text language sql stable security definer set search_path = '' as $$
  select 'scanned,venue,supplier,invoice_number,invoice_date,subtotal,gst,freight,total,category,type,status,source,pdf_url,cdl,order_ref' || coalesce(string_agg(
    E'\n' || to_char(i.scanned, 'YYYY-MM-DD HH24:MI:SS') || ',' || private.csv(v.name) || ',' || private.csv(i.supplier) || ',' || private.csv(i.invoice_number)
    || ',' || coalesce(i.invoice_date::text, '') || ',' || trim_scale(i.subtotal) || ',' || trim_scale(i.gst) || ',' || trim_scale(i.freight) || ',' || trim_scale(i.total)
    || ',' || private.csv(i.category) || ',' || i.type || ',' || private.csv(i.status) || ',' || private.csv(i.source) || ',' || private.csv(i.pdf_url)
    || ',' || coalesce(trim_scale(i.cdl)::text, '') || ',' || private.csv(i.order_ref), '' order by i.sheet_row), '')
  from public.invoices i join public.venues v on v.id = i.venue_id
  where i.sheet_row in (select private.buying_rows());
$$;

/* A line goes with its invoice, matched the way the pages match them: the supplier name after merging, and the
   invoice number, both reduced to letters and digits. Staff get a line only when it is in their books and its
   invoice is one they may have. */
create or replace function public.buying_lines()
returns text language sql stable security definer set search_path = '' as $$
  with g as (select * from private.supplier_groups(array(select supplier from public.invoices union select supplier from public.invoice_lines))),
  mine as (select distinct gi.fin as s, private.norm(i.invoice_number) as n
           from public.invoices i join g gi on gi.k = private.norm(i.supplier)
           where not private.is_owner() and i.sheet_row in (select private.buying_rows())),
  ok as (
    select l.sheet_row from public.invoice_lines l where private.is_owner()
    union all
    select l.sheet_row from public.invoice_lines l join g gl on gl.k = private.norm(l.supplier)
    where not private.is_owner() and l.venue_id in (select private.my_books())
      and exists (select 1 from mine m where m.s = gl.fin and m.n = private.norm(l.invoice_number))
  )
  select 'invoice_number,supplier,venue,item_code,description,qty,unit,unit_price,line_total' || coalesce(string_agg(
    E'\n' || private.csv(l.invoice_number) || ',' || private.csv(l.supplier) || ',' || private.csv(v.name) || ',' || private.csv(l.item_code) || ',' || private.csv(l.description)
    || ',' || trim_scale(l.qty) || ',' || private.csv(l.unit) || ',' || coalesce(trim_scale(l.unit_price)::text, '') || ',' || trim_scale(l.line_total), '' order by l.sheet_row), '')
  from public.invoice_lines l join public.venues v on v.id = l.venue_id
  where l.sheet_row in (select sheet_row from ok);
$$;

revoke all on function public.buying_invoices(), public.buying_lines() from public, anon;
grant execute on function public.buying_invoices(), public.buying_lines() to authenticated;
