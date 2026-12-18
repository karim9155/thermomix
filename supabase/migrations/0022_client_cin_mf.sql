-- ============================================================
-- INOCASA / Thermomix Tunisie — clients: CIN or MF
-- Run this AFTER 0021_advisor_cin.sql.
-- ============================================================

-- The client's identifier printed on invoices: a CIN (8 digits) for a
-- person, or a matricule fiscal (e.g. '1922072D/B/M/000') for a company.
-- One free-text column rather than two, as on the paper invoice
-- ("CIN/M.F"); the application normalises it (trimmed, upper case) and
-- checks its shape.
--
-- On `clients` (advisor-entered clients) and on `orders`, which keep a
-- copy taken when the order is made, like the name and phone: an
-- invoice must show what was true at the time of the sale, and shop
-- clients have no row of their own anywhere else.

alter table clients
  add column if not exists cin_mf text;

alter table clients
  drop constraint if exists clients_cin_mf_format_check;
alter table clients
  add constraint clients_cin_mf_format_check
  check (cin_mf is null or cin_mf ~ '^[0-9A-Z/. -]{7,20}$');

alter table orders
  add column if not exists cin_mf text;

alter table orders
  drop constraint if exists orders_cin_mf_format_check;
alter table orders
  add constraint orders_cin_mf_format_check
  check (cin_mf is null or cin_mf ~ '^[0-9A-Z/. -]{7,20}$');
