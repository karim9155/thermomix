-- ============================================================
-- INOCASA / Thermomix Tunisie — products: invoice name
-- Run this AFTER 0022_client_cin_mf.sql.
-- ============================================================

-- The designation printed on invoices and quotes, which is the
-- supplier's wording ('Thermomix TM7 230V TN', 'Set TM7 Cutter+ IDB 1-2')
-- rather than the marketing name the shop shows ('Thermomix® TM7',
-- 'Découpe-Minute+ Thermomix® TM7'). Null = use the shop name.

alter table public.products
  add column if not exists invoice_name text;

-- Snapshot on each order line, like `name`: an invoice printed later must
-- read what the product was called when it was sold.
alter table public.order_items
  add column if not exists invoice_name text;

-- Filled by the database rather than by each of the three places that
-- write order lines (checkout, admin sale, advisor order form), so none
-- of them can forget it: the product's invoice name, else the line's
-- own name.
create or replace function public.order_items_set_invoice_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.invoice_name is null then
    select coalesce(p.invoice_name, new.name)
      into new.invoice_name
      from products p
     where p.sku = new.sku;
    new.invoice_name := coalesce(new.invoice_name, new.name);
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_set_invoice_name on public.order_items;
create trigger order_items_set_invoice_name
  before insert on public.order_items
  for each row execute function public.order_items_set_invoice_name();

-- Lines already sold.
update public.order_items oi
   set invoice_name = coalesce(p.invoice_name, oi.name)
  from public.products p
 where p.sku = oi.sku
   and oi.invoice_name is null;
update public.order_items
   set invoice_name = name
 where invoice_name is null;

notify pgrst, 'reload schema';
