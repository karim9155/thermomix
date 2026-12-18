-- ============================================================
-- INOCASA / Thermomix Tunisie — warranty length per product
-- Run this AFTER 0030_vente_facilite.sql.
-- ============================================================

-- The CGV (article 11): each product's warranty is the one shown on its
-- product sheet, and never less than the legal year. The warranty of a
-- machine is then followed by its serial number, from the date of its
-- sale — worked out when read (lib/admin/warranty.ts), so a correction
-- to an order's dates is reflected without a migration of its own.

alter table public.products
  add column if not exists warranty_months int not null default 12;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_warranty_months_check') then
    alter table public.products add constraint products_warranty_months_check
      check (warranty_months between 12 and 120);
  end if;
end $$;

-- Robots: two years, until the admin sets otherwise on the product sheet.
update public.products set warranty_months = 24 where category = 'robot' and warranty_months = 12;

notify pgrst, 'reload schema';
