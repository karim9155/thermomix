import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/admin-auth'
import {
  ACCESS_DENIED_HREF,
  can,
  firstAllowedHref,
  hasFlag,
  isStaffRole,
  isStaffStatus,
  normalizePermissions,
  type Flag,
  type Level,
  type Section,
  type StaffAccess,
  type StaffRole,
  type StaffStatus,
} from '@/lib/admin/permissions'

/**
 * Who may do what in /admin-r. The model itself (roles, sections, levels,
 * switches) lives in lib/admin/permissions.ts; this file applies it to the
 * person making the request.
 *
 * Layers, and which one is the boundary:
 *   proxy.ts   → optimistic: is there a session cookie at all?
 *   layout     → display only (sidebar). NOT a security check: a layout
 *                is not re-run on every client navigation.
 *   each page, server action and route handler → the real check, through
 *                one of the require* guards below.
 *
 * Pages use the *Page guards, which REDIRECT. Server actions and route
 * handlers use the others, which THROW — a redirect() thrown inside an
 * action's try/catch would be caught and shown as an error message.
 */

export type Staff = StaffAccess & {
  id: string
  email: string
  fullName: string | null
  status: StaffStatus
}

/** Kept for existing callers, which only read `id` and `email`. */
export type AdminUser = Staff

type Lookup =
  | { kind: 'signed_out' }
  | { kind: 'not_staff' }
  | { kind: 'staff'; staff: Staff }

/**
 * Reads the caller's own admin_users row, fresh on every request, so a
 * role change, suspension or removal applies on their very next click.
 *
 * getUser() re-validates the session against Supabase Auth; the row is
 * read through the cookie session client and the "read own row" policy
 * (migration 0004), so this never needs the service-role key.
 *
 * Wrapped in React's cache(): the layout and every guard below run in the
 * same request, and this makes their two network calls happen once. It
 * is per-request only — the next request checks again from scratch.
 *
 * Fails closed: a query error, an unknown role or an unknown status is
 * treated as "not staff".
 */
const lookupStaff = cache(async (): Promise<Lookup> => {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return { kind: 'signed_out' }

  const { data: row, error } = await supabase
    .from('admin_users')
    .select('user_id, email, full_name, role, status, permissions')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    // Most likely migration 0033 has not been applied (missing columns).
    // Refuse rather than guess.
    console.error('[admin guard] admin_users lookup failed:', error.message)
    return { kind: 'not_staff' }
  }

  if (!row || !isStaffRole(row.role) || !isStaffStatus(row.status)) {
    return { kind: 'not_staff' }
  }

  const role: StaffRole = row.role

  return {
    kind: 'staff',
    staff: {
      id: user.id,
      email: user.email ?? row.email ?? '',
      fullName: row.full_name ?? null,
      role,
      status: row.status,
      // A super admin's stored grid is ignored by can()/hasFlag(); it is
      // still normalized so nothing downstream ever sees raw JSON.
      permissions: normalizePermissions(row.permissions),
    },
  }
})

/**
 * The caller's staff record whatever their status, or null when they are
 * signed out or not staff. For places that need to tell an invited or
 * suspended member apart (login page, set-password page). Everything else
 * should use a require* guard.
 */
export async function getStaff(): Promise<Staff | null> {
  const result = await lookupStaff()
  return result.kind === 'staff' ? result.staff : null
}

/** The /admin-r page an ACTIVE staff member lands on. */
export function homeHrefFor(staff: StaffAccess): string {
  return firstAllowedHref(staff) ?? ACCESS_DENIED_HREF
}

// ---------- SERVER ACTIONS & ROUTE HANDLERS (throw) ----------

const DENIED = 'Accès refusé : vous n’avez pas les droits nécessaires.'

/** Any ACTIVE staff member. */
export async function requireAdmin(): Promise<Staff> {
  const result = await lookupStaff()

  if (result.kind === 'signed_out') throw new Error('Non authentifié.')
  if (result.kind === 'not_staff') {
    throw new Error("Accès refusé : ce compte n'est pas administrateur.")
  }

  const { staff } = result
  if (staff.status === 'suspendu') throw new Error('Accès refusé : ce compte est suspendu.')
  if (staff.status !== 'actif') {
    throw new Error("Accès refusé : ce compte n'est pas encore activé.")
  }

  return staff
}

/** An active staff member with at least `level` on `section`. Defaults to 'write'. */
export async function requireStaff(section: Section, level: Level = 'write'): Promise<Staff> {
  const staff = await requireAdmin()
  if (!can(staff, section, level)) throw new Error(DENIED)
  return staff
}

/** A risky action: the switch must be on AND the section level enough. */
export async function requireFlag(flag: Flag, section: Section, level: Level): Promise<Staff> {
  const staff = await requireAdmin()
  if (!hasFlag(staff, flag, section, level)) throw new Error(DENIED)
  return staff
}

/** Team management. */
export async function requireSuperAdmin(): Promise<Staff> {
  const staff = await requireAdmin()
  if (staff.role !== 'super_admin') throw new Error(DENIED)
  return staff
}

// ---------- RECENT SIGN-IN (team management) ----------

/** How recently a super admin must have signed in to change the team. */
export const RECENT_SIGN_IN_MINUTES = 30

/**
 * When the current session was last authenticated (password, or an
 * invitation / reset link), from the access token's `amr` claim. Token
 * refreshes don't move it: it is the moment of the actual sign-in.
 * Null when it can't be read — callers treat that as "not recent".
 */
async function lastSignInAt(): Promise<number | null> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const amr = (data?.claims as { amr?: unknown } | undefined)?.amr
  if (!Array.isArray(amr)) return null

  const timestamps = amr
    .map((entry) => (entry && typeof entry === 'object' ? (entry as { timestamp?: unknown }).timestamp : null))
    .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))

  return timestamps.length > 0 ? Math.max(...timestamps) * 1000 : null
}

/** For display: whether the team panel's actions will be accepted right now. */
export async function signedInRecently(): Promise<boolean> {
  const at = await lastSignInAt()
  return at !== null && Date.now() - at <= RECENT_SIGN_IN_MINUTES * 60_000
}

/**
 * Every change to the team. A stolen or forgotten-open session is not
 * enough to hand out access: the super admin must have actually signed in
 * within the last RECENT_SIGN_IN_MINUTES minutes.
 */
export async function requireRecentSuperAdmin(): Promise<Staff> {
  const staff = await requireSuperAdmin()
  if (!(await signedInRecently())) {
    throw new Error(
      `Par sécurité, reconnectez-vous pour modifier l'équipe (connexion de moins de ${RECENT_SIGN_IN_MINUTES} minutes requise).`,
    )
  }
  return staff
}

// ---------- PAGES (redirect) ----------

/**
 * Any ACTIVE staff member, or a redirect:
 *   signed out / not staff / suspended → /admin-r/login
 *   invited, no password yet           → /admin-r/mot-de-passe
 */
export async function requireAdminPage(): Promise<Staff> {
  const result = await lookupStaff()

  if (result.kind !== 'staff') redirect('/admin-r/login')

  const { staff } = result
  if (staff.status === 'invite') redirect('/admin-r/mot-de-passe')
  if (staff.status !== 'actif') redirect('/admin-r/login')

  return staff
}

/**
 * A section page. When refused, sends the person to the first section
 * they CAN open, or to the access-denied page when they have none.
 *
 * This never loops: firstAllowedHref() only returns the landing page of a
 * section the person can read, and landing pages require 'read'. Keep it
 * that way — guard each section's landing page (SECTION_HREFS) with its
 * own section at 'read'.
 */
export async function requireStaffPage(section: Section, level: Level = 'read'): Promise<Staff> {
  const staff = await requireAdminPage()
  if (!can(staff, section, level)) redirect(homeHrefFor(staff))
  return staff
}

/** A page that needs a switch (e.g. one that mints access links). */
export async function requireFlagPage(flag: Flag, section: Section, level: Level): Promise<Staff> {
  const staff = await requireAdminPage()
  if (!hasFlag(staff, flag, section, level)) redirect(homeHrefFor(staff))
  return staff
}

/** Team pages. */
export async function requireSuperAdminPage(): Promise<Staff> {
  const staff = await requireAdminPage()
  if (staff.role !== 'super_admin') redirect(homeHrefFor(staff))
  return staff
}

// ---------- ACTIVITY LOG ----------

/**
 * Who did it, for activity_log. actor_role stays 'admin' for every staff
 * member (the advisor journal keys off that value); the exact role goes
 * in `staffRole`, for callers that record it in the entry's details.
 */
export function staffActor(staff: Staff): { id: string; role: 'admin'; staffRole: StaffRole } {
  return { id: staff.id, role: 'admin', staffRole: staff.role }
}
