-- ============================================================
-- INOCASA / Thermomix Tunisie — quotes (devis) and order discounts
-- Run this AFTER 0025_invoices.sql.
-- ============================================================

-- A devis is a row of public.invoices with kind = 'devis' and no order:
-- numbered on its own yearly sequence by issue_document(), frozen like an
-- invoice. Once the client accepts it, the admin turns it into a sale and
-- the devis records which order it became — once only.

alter table public.invoices
  add column if not exists converted_order_id uuid references public.orders(id) on delete set null,
  add column if not exists converted_at timestamptz;

create unique index if not exists invoices_converted_order_idx
  on public.invoices (converted_order_id) where converted_order_id is not null;

-- A discount on an order, tax included, in TND: from a devis today, from
-- promo codes later. orders.total_ttc is the amount AFTER the discount
-- (subtotal_ht and total_tva follow it), so revenue and commissions count
-- what the client actually pays; the lines keep their catalogue prices.
alter table public.orders
  add column if not exists discount_ttc numeric(12, 3) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_discount_ttc_check') then
    alter table public.orders
      add constraint orders_discount_ttc_check check (discount_ttc >= 0);
  end if;
end $$;

notify pgrst, 'reload schema';
