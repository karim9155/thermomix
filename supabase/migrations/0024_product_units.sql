-- ============================================================
-- INOCASA / Thermomix Tunisie — serial-number stock
-- Run this AFTER 0023_product_invoice_name.sql.
-- ============================================================

-- Every Thermomix leaves the factory with a serial number (NS), which
-- goes on the invoice and is what the warranty follows. A product with
-- track_serials on is stocked as individual units, one row per machine,
-- instead of a bare count.

alter table public.products
  add column if not exists track_serials boolean not null default false;

create table if not exists public.product_units (
  id            uuid primary key default gen_random_uuid(),
  sku           text not null references public.products(sku) on update cascade on delete restrict,
  serial_number text not null,
  -- en_stock: on the shelf. vendu: assigned to an order (order_id), so
  -- it no longer counts as stock.
  status        text not null default 'en_stock' check (status in ('en_stock', 'vendu')),
  order_id      uuid references public.orders(id) on delete set null,
  sold_at       timestamptz,
  received_at   date not null default current_date,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint product_units_sold_check
    check ((status = 'vendu') = (order_id is not null and sold_at is not null))
);

-- One serial is one machine, whatever was typed around it.
create unique index if not exists product_units_serial_idx on public.product_units (upper(serial_number));
create index if not exists product_units_sku_status_idx on public.product_units (sku, status);
create index if not exists product_units_order_idx on public.product_units (order_id);

drop trigger if exists product_units_set_updated_at on public.product_units;
create trigger product_units_set_updated_at
  before update on public.product_units
  for each row execute function set_updated_at();

alter table public.product_units enable row level security;
-- Intentionally no policies — service-role only, like the other admin tables.

-- ---------- STOCK = UNITS ON THE SHELF ----------
-- For a tracked product, stock_quantity is the number of its units still
-- en_stock, recomputed here on every write so that no other path — the
-- delivery decrement, the product form, a manual UPDATE — can make it
-- disagree with the serial list. Named so it fires before
-- products_sync_in_stock (triggers run in name order), which then
-- derives in_stock from the corrected count.

create or replace function public.products_serial_stock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.track_serials then
    select count(*) into new.stock_quantity
      from product_units
     where sku = new.sku and status = 'en_stock';
  end if;
  return new;
end;
$$;

drop trigger if exists products_serial_stock on public.products;
create trigger products_serial_stock
  before insert or update of stock_quantity, track_serials on public.products
  for each row execute function public.products_serial_stock();

-- Any change to the units touches their product, which recounts.
create or replace function public.product_units_touch_stock()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update products set stock_quantity = stock_quantity where sku = old.sku;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.sku <> old.sku or new.status <> old.status) then
    update products set stock_quantity = stock_quantity where sku = new.sku;
  end if;
  return null;
end;
$$;

drop trigger if exists product_units_touch_stock on public.product_units;
create trigger product_units_touch_stock
  after insert or update or delete on public.product_units
  for each row execute function public.product_units_touch_stock();

-- The TM7 is the product the client tracks by serial. Its count drops to
-- the number of serials imported — zero until the list is entered.
-- stock_quantity is in the SET list so products_sync_in_stock (which only
-- watches that column) fires too and in_stock follows the new count.
update public.products set track_serials = true, stock_quantity = 0 where sku = '63151';

notify pgrst, 'reload schema';
