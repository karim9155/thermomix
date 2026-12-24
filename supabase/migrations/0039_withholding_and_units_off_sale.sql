-- ============================================================
-- INOCASA / Thermomix Tunisie — withholding tax, machines off sale
-- Run this AFTER 0038_commission_exempt_sales.sql.
-- ============================================================

-- 1. Part of an invoice can be settled by a retenue à la source: the
-- client pays it to the State and hands over the certificate.
alter table public.order_payments drop constraint if exists order_payments_method_check;
alter table public.order_payments add constraint order_payments_method_check
  check (method in ('virement', 'especes', 'cheque', 'carte', 'retenue', 'effet'));

-- 2. A machine the shop holds but cannot sell: in repair, or for
-- demonstrations. The note says why. The stock count only includes
-- en_stock units, so these leave it.
alter table public.product_units drop constraint if exists product_units_status_check;
alter table public.product_units add constraint product_units_status_check
  check (status in ('en_stock', 'vendu', 'hors_vente'));

notify pgrst, 'reload schema';
