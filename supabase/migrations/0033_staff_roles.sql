-- ============================================================
-- INOCASA / Thermomix Tunisie — staff roles and per-person access
-- Run this AFTER 0032_reclamations.sql.
-- ============================================================

-- Until now a row in admin_users meant "full access to /admin-r". This
-- adds who the person is, a role, an account status and a per-person
-- access grid, so the super admin can hand out exactly what each staff
-- member needs.
--
--   role         super_admin → everything, manages the team; its stored
--                               permissions are ignored (kept as {}).
--                admin / operator → only what `permissions` grants. The
--                               role is just the preset they started from.
--
--   status       invite    → invited, has not chosen a password yet; may
--                             only reach the set-password page.
--                actif     → normal access.
--                suspendu  → refused everywhere.
--
--   permissions  { "sections": { "<section>": "none"|"read"|"write" },
--                  "flags":    { "<flag>": true|false } }
--                Always read through normalizePermissions()
--                (lib/admin/permissions.ts): unknown keys are dropped and
--                missing or invalid values become none / false, so a
--                broken value can only ever give LESS access. The check
--                below only guarantees the shape is an object.
--
-- Every row that exists today belongs to someone who already has full
-- access, so they all become active super admins: nobody loses anything
-- when this runs.
--
-- Writes stay service-role only. The single RLS policy from 0004 still
-- lets a signed-in user read their own row and nothing else; there is
-- deliberately no insert / update / delete policy, so nobody can change
-- their own role or permissions from the browser.

-- ---------- COLUMNS ----------

alter table public.admin_users
  add column if not exists full_name   text,
  add column if not exists role        text,
  add column if not exists status      text,
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists invited_by  uuid references auth.users(id) on delete set null,
  add column if not exists updated_at  timestamptz not null default now();

-- Existing members keep full access.
update public.admin_users set role   = 'super_admin' where role   is null;
update public.admin_users set status = 'actif'       where status is null;

-- New rows default to the LEAST access: an operator who has not activated
-- yet, with an empty grid. The team panel always sets these explicitly;
-- the defaults only matter for a row added by hand.
alter table public.admin_users
  alter column role   set not null,
  alter column role   set default 'operator',
  alter column status set not null,
  alter column status set default 'invite';

alter table public.admin_users drop constraint if exists admin_users_role_check;
alter table public.admin_users
  add constraint admin_users_role_check
  check (role in ('super_admin', 'admin', 'operator'));

alter table public.admin_users drop constraint if exists admin_users_status_check;
alter table public.admin_users
  add constraint admin_users_status_check
  check (status in ('invite', 'actif', 'suspendu'));

alter table public.admin_users drop constraint if exists admin_users_permissions_check;
alter table public.admin_users
  add constraint admin_users_permissions_check
  check (jsonb_typeof(permissions) = 'object');

alter table public.admin_users drop constraint if exists admin_users_full_name_check;
alter table public.admin_users
  add constraint admin_users_full_name_check
  check (full_name is null or length(trim(full_name)) between 1 and 120);

-- One staff member per email, whatever the case. auth.users already keeps
-- emails unique; this keeps the copy here from drifting.
create unique index if not exists admin_users_email_lower_idx
  on public.admin_users (lower(email));

create index if not exists admin_users_role_status_idx
  on public.admin_users (role, status);

drop trigger if exists admin_users_set_updated_at on public.admin_users;
create trigger admin_users_set_updated_at
  before update on public.admin_users
  for each row execute function set_updated_at();

-- ---------- ALWAYS KEEP AN ACTIVE SUPER ADMIN ----------
-- Refuses any change that would leave nobody able to manage the team:
-- demoting, suspending or removing the last active super admin — from the
-- app, the SQL editor, or an auth.users delete cascading down here.
--
-- AFTER ... FOR EACH ROW triggers run once the whole statement is done,
-- so the check sees the final state even when one statement touches
-- several rows (e.g. demoting two super admins at once).
--
-- It only checks when the OLD row was an active super admin, so a table
-- with no super admin at all (before anyone is set up) never blocks
-- unrelated edits.

create or replace function public.admin_users_keep_a_super_admin()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.role = 'super_admin' and old.status = 'actif' then
    if not exists (
      select 1 from public.admin_users
      where role = 'super_admin' and status = 'actif'
    ) then
      raise exception 'Il doit rester au moins un super admin actif.'
        using errcode = 'check_violation';
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists admin_users_keep_a_super_admin on public.admin_users;
create trigger admin_users_keep_a_super_admin
  after update or delete on public.admin_users
  for each row execute function public.admin_users_keep_a_super_admin();
