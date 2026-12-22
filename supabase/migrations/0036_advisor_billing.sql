-- ============================================================
-- INOCASA / Thermomix Tunisie — advisors: billing details
-- Run this AFTER 0035_advisor_address_mf.sql, and BEFORE deploying the
-- code that reads these columns.
-- ============================================================

-- What the shop needs to pay an advisor and book the payment. All
-- nullable: many advisors have no patente yet.
--
--   patente  name the patente is registered under: a company
--            ('STE DREAMS') or a person, not always the advisor
--   mf       matricule fiscal, e.g. '1331321N/A/M/000'. Separate from
--            `matricule`, the advisor's fixed reference in the network.
--            Not unique: two advisors may work under one company.
--   rne      Registre National des Entreprises number, e.g. '1331321N'
--   rib      bank account, 20 digits; text, so leading zeros survive
--   banque   bank name
alter table advisors
  add column if not exists patente text,
  add column if not exists mf      text,
  add column if not exists rne     text,
  add column if not exists rib     text,
  add column if not exists banque  text;

alter table advisors drop constraint if exists advisors_mf_format_check;
alter table advisors
  add constraint advisors_mf_format_check
  check (mf is null or mf ~ '^[0-9A-Z/. -]{7,20}$');

alter table advisors drop constraint if exists advisors_rne_format_check;
alter table advisors
  add constraint advisors_rne_format_check
  check (rne is null or rne ~ '^[0-9A-Z]{7,20}$');

alter table advisors drop constraint if exists advisors_rib_format_check;
alter table advisors
  add constraint advisors_rib_format_check
  check (rib is null or rib ~ '^[0-9]{20}$');

-- Make the new columns visible to the API straight away.
notify pgrst, 'reload schema';
