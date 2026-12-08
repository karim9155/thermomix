-- ============================================================
-- INOCASA / Thermomix Tunisie — advisors: CIN
-- Run this AFTER 0020_advisor_matricule.sql.
-- ============================================================

-- The advisor's national identity card number (Carte d'Identité
-- Nationale): 8 digits. Stored as text like the matricule, so a leading
-- zero ('01234567') survives.
--
-- NULLABLE on purpose. Unlike the matricule, a CIN cannot be invented
-- for the advisors who predate this column — it has to be typed in by
-- the admin. The forms require it for every new advisor and recruit
-- application; existing advisors show it as missing until it is filled.

alter table advisors
  add column if not exists cin text;

alter table advisors
  drop constraint if exists advisors_cin_format_check;
alter table advisors
  add constraint advisors_cin_format_check
  check (cin is null or cin ~ '^[0-9]{8}$');

-- One person, one advisor account. Several NULLs are allowed by a plain
-- unique index, so the advisors still missing a CIN don't collide.
create unique index if not exists advisors_cin_idx on advisors (cin);

-- The recruit's CIN, given by the sponsoring advisor with the application
-- and copied onto the advisor row when the admin accepts it. Nullable for
-- applications submitted before this column existed: the admin types it
-- in when accepting those.
alter table advisor_applications
  add column if not exists cin text;

alter table advisor_applications
  drop constraint if exists advisor_applications_cin_format_check;
alter table advisor_applications
  add constraint advisor_applications_cin_format_check
  check (cin is null or cin ~ '^[0-9]{8}$');
