-- ============================================================
-- INOCASA / Thermomix Tunisie — when a staff member activated
-- Run this AFTER 0033_staff_roles.sql.
-- ============================================================

-- Reactivating a suspended member puts them back where they were: `actif`
-- if they had activated their account, `invite` if they never did. This
-- records which, and when. Set by markStaffActivated() (lib/admin/staff.ts).
--
-- Everyone already `actif` (or suspended after being active — there is no
-- such row yet) is treated as activated at the time they were added.

alter table public.admin_users
  add column if not exists activated_at timestamptz;

update public.admin_users
  set activated_at = created_at
  where activated_at is null and status in ('actif', 'suspendu');
