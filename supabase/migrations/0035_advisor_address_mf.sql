-- ============================================================
-- INOCASA / Thermomix Tunisie — advisors: matricule fiscal + address
-- Run this AFTER 0034_staff_activated_at.sql.
-- ============================================================

-- 1. The matricule is no longer limited to 8 digits. Some advisors are
-- companies (e.g. a SUARL) and are registered under their matricule
-- fiscal, such as '1922072D/B/M/000'. Accepted now: the existing 8-digit
-- codes, or a matricule fiscal made of digits, capital letters and the
-- separators '/', '.', '-' and space (7 to 20 characters). Same rule as a
-- client's CIN/MF (migration 0022). The app upper-cases it before saving,
-- so the unique index still treats '1922072d/b/m/000' as a duplicate.
alter table advisors
  drop constraint if exists advisors_matricule_format_check;
alter table advisors
  add constraint advisors_matricule_format_check
  check (
    matricule ~ '^[0-9]{8}$'
    or (matricule ~ '^[0-9A-Z/. -]{7,20}$' and matricule !~ '^[0-9]+$')
  );

-- 2. Full postal address. `region` (the governorate) already exists; this
-- adds the street, the town and the postcode. Nullable: advisors created
-- before this migration have none until the admin fills it in.
alter table advisors
  add column if not exists adresse text,
  add column if not exists ville text,
  add column if not exists code_postal text;

alter table advisors
  drop constraint if exists advisors_code_postal_format_check;
alter table advisors
  add constraint advisors_code_postal_format_check
  check (code_postal is null or code_postal ~ '^[0-9]{4}$');
