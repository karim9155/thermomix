-- ============================================================
-- INOCASA / Thermomix Tunisie — Vorwerk invoice number, client address
-- on shop sales, team history
-- Run this AFTER 0036_advisor_billing.sql, and BEFORE deploying the code
-- that reads these columns.
-- ============================================================

-- 1. The supplier (Vorwerk) invoice a machine arrived on, typed when its
-- serial is put in stock. Null for machines entered without one.
alter table public.product_units
  add column if not exists vorwerk_invoice text;

alter table public.product_units drop constraint if exists product_units_vorwerk_invoice_check;
alter table public.product_units
  add constraint product_units_vorwerk_invoice_check
  check (vorwerk_invoice is null or length(vorwerk_invoice) between 1 and 60);

-- 2. The client's own address, kept for statistics. Separate from
-- adresse / ville / gouvernorat, which say where the goods are handed
-- over: for an in-store sale those hold the shop's address.
alter table public.orders
  add column if not exists client_adresse     text,
  add column if not exists client_ville       text,
  add column if not exists client_gouvernorat text,
  add column if not exists client_code_postal text;

alter table public.orders drop constraint if exists orders_client_code_postal_check;
alter table public.orders
  add constraint orders_client_code_postal_check
  check (client_code_postal is null or client_code_postal ~ '^[0-9]{4}$');

-- 3. The team history page filters the log by who did it.
create index if not exists activity_log_actor_idx
  on public.activity_log (actor_id, created_at desc);

notify pgrst, 'reload schema';
