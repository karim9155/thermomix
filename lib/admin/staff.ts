import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { logActivity } from '@/lib/conseiller/activity'
import { sendStaffAccessEmail, type StaffEmailKind } from '@/lib/admin/staff-email'
import {
  isStaffRole,
  isStaffStatus,
  normalizePermissions,
  permissionsForStorage,
  type Permissions,
  type StaffRole,
  type StaffStatus,
} from '@/lib/admin/permissions'

/**
 * Staff (admin_users) data layer, behind the Équipe panel.
 *
 * Every write here goes through the service-role client: RLS lets a
 * signed-in user read their own row and nothing else, so nobody can
 * change their own role, status or access from the browser.
 *
 * None of these functions check who is asking — the caller must have run
 * the right guard from lib/admin/guard.ts first (requireRecentSuperAdmin
 * for everything that changes the team). They do enforce the rules that
 * hold whoever asks: nobody acts on themselves, an advisor's email never
 * joins the team, and (in the database, migration 0033) at least one
 * active super admin always remains.
 */

type Actor = { id: string; role: StaffRole }

export type StaffMember = {
  id: string
  email: string
  fullName: string | null
  role: StaffRole
  status: StaffStatus
  permissions: Permissions
  invitedBy: string | null
  activatedAt: string | null
  createdAt: string
}

export type StaffAccessLink = {
  /** One-time link to /admin-r/activation, shown to the super admin so it
      can be passed on by hand when email is not configured. */
  link: string
  emailSent: boolean
}

const SELECT = 'user_id, email, full_name, role, status, permissions, invited_by, activated_at, created_at'

type Row = {
  user_id: string
  email: string
  full_name: string | null
  role: string
  status: string
  permissions: unknown
  invited_by: string | null
  activated_at: string | null
  created_at: string
}

function toMember(row: Row): StaffMember {
  return {
    id: row.user_id,
    email: row.email,
    fullName: row.full_name,
    // An unknown value can only come from a hand edit; show it as the
    // least-privileged role rather than crash the panel.
    role: isStaffRole(row.role) ? row.role : 'operator',
    status: isStaffStatus(row.status) ? row.status : 'suspendu',
    permissions: normalizePermissions(row.permissions),
    invitedBy: row.invited_by,
    activatedAt: row.activated_at,
    createdAt: row.created_at,
  }
}

/** Turns database errors into messages a super admin can act on. */
function friendly(error: { code?: string; message: string }): Error {
  if (error.message.includes('Il doit rester au moins un super admin actif')) {
    return new Error('Impossible : il doit rester au moins un super admin actif.')
  }
  if (error.code === '23505') {
    return new Error("Cette personne fait déjà partie de l'équipe.")
  }
  return new Error('Une erreur est survenue. Merci de réessayer.')
}

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
}

function displayName(member: { fullName: string | null; email: string }): string {
  return member.fullName?.trim() || member.email
}

function assertNotSelf(targetId: string, actor: Actor, message: string): void {
  if (targetId === actor.id) throw new Error(message)
}

async function log(
  actor: Actor,
  action: string,
  targetId: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  await logActivity({
    actorId: actor.id,
    actorRole: 'admin',
    advisorId: null,
    action,
    entityType: 'admin_user',
    entityId: targetId,
    details: { staff_role: actor.role, ...details },
  })
}

// ---------- READ ----------

export async function listStaff(): Promise<StaffMember[]> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('admin_users')
    .select(SELECT)
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return ((data ?? []) as Row[]).map(toMember)
}

export async function getStaffMember(id: string): Promise<StaffMember | null> {
  const supabase = createAdminClient()
  const { data, error } = await supabase.from('admin_users').select(SELECT).eq('user_id', id).maybeSingle()

  if (error) throw new Error(error.message)
  return data ? toMember(data as Row) : null
}

async function requireMember(id: string): Promise<StaffMember> {
  const member = await getStaffMember(id)
  if (!member) throw new Error('Membre introuvable.')
  return member
}

/** True when an email belongs to a staff member (used to keep advisors apart). */
export async function isStaffEmail(email: string): Promise<boolean> {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from('admin_users')
    .select('user_id')
    .ilike('email', email.trim().replace(/[\\%_]/g, (c) => `\\${c}`))
    .limit(1)
  return (data ?? []).length > 0
}

// ---------- ACCESS LINKS ----------

/**
 * Generates a one-time link to /admin-r/activation and emails it.
 *
 * `invite` only works for an account that has never been confirmed; for
 * one that has (a customer joining the team, or a member who needs a new
 * password) a `recovery` link does the same job.
 *
 * The link points at our own page, which only verifies the token when the
 * person presses its button, so mail scanners can't burn it.
 */
async function issueAccessLink(
  member: { email: string; fullName: string | null },
  kind: StaffEmailKind,
): Promise<StaffAccessLink> {
  const supabase = createAdminClient()

  let tokenHash: string | undefined
  let type: 'invite' | 'recovery' = 'recovery'

  if (kind === 'invitation') {
    const { data, error } = await supabase.auth.admin.generateLink({ type: 'invite', email: member.email })
    if (!error && data.properties?.hashed_token) {
      tokenHash = data.properties.hashed_token
      type = 'invite'
    }
  }

  if (!tokenHash) {
    const { data, error } = await supabase.auth.admin.generateLink({ type: 'recovery', email: member.email })
    if (error || !data.properties?.hashed_token) {
      throw new Error("Impossible de générer le lien d'accès. Merci de réessayer.")
    }
    tokenHash = data.properties.hashed_token
  }

  const url = new URL('/admin-r/activation', siteUrl())
  url.searchParams.set('token_hash', tokenHash)
  url.searchParams.set('type', type)
  const link = url.toString()

  const emailSent = await sendStaffAccessEmail({
    kind,
    to: member.email,
    name: displayName(member),
    link,
  })

  return { link, emailSent }
}

// ---------- INVITE ----------

export type InviteStaffInput = {
  fullName: string
  email: string
  role: StaffRole
  permissions: unknown
}

/**
 * Adds someone to the team and sends their invitation. They start as
 * `invite` and choose their own password at /admin-r/activation.
 *
 * An email that already has a login (typically a customer) is linked, not
 * duplicated. An advisor's email is refused: whoever manages one kind of
 * account must not be able to mint sign-in links for the other.
 */
export async function inviteStaff(
  input: InviteStaffInput,
  actor: Actor,
): Promise<{ memberId: string } & StaffAccessLink> {
  const supabase = createAdminClient()
  const email = input.email.trim().toLowerCase()
  const fullName = input.fullName.trim()

  const { data: advisor } = await supabase.from('advisors').select('user_id').eq('email', email).maybeSingle()
  if (advisor) {
    throw new Error("Cet email appartient à un conseiller : il ne peut pas être ajouté à l'équipe.")
  }

  if (await isStaffEmail(email)) {
    throw new Error("Cette personne fait déjà partie de l'équipe.")
  }

  const { data: existingUserId, error: lookupError } = await supabase.rpc('auth_user_id_by_email', {
    p_email: email,
  })
  if (lookupError) throw new Error('Une erreur est survenue. Merci de réessayer.')

  let userId = existingUserId as string | null
  let createdAuthUser = false

  if (userId) {
    // The lookup above went by email; make sure the account isn't an
    // advisor under another spelling of it.
    const { data: advisorById } = await supabase.from('advisors').select('user_id').eq('user_id', userId).maybeSingle()
    if (advisorById) {
      throw new Error("Cet email appartient à un conseiller : il ne peut pas être ajouté à l'équipe.")
    }
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      email_confirm: false,
      user_metadata: { full_name: fullName },
    })
    if (error || !data.user) throw new Error('Impossible de créer le compte. Merci de réessayer.')
    userId = data.user.id
    createdAuthUser = true
  }

  const permissions = permissionsForStorage(input.role, input.permissions)

  const { error: insertError } = await supabase.from('admin_users').insert({
    user_id: userId,
    email,
    full_name: fullName,
    role: input.role,
    status: 'invite',
    permissions,
    invited_by: actor.id,
  })

  if (insertError) {
    // Don't leave an orphan login behind: it would block the next attempt.
    if (createdAuthUser) await supabase.auth.admin.deleteUser(userId)
    throw friendly(insertError)
  }

  await log(actor, 'staff.cree', userId, {
    email,
    role: input.role,
    permissions,
    compte_existant: !createdAuthUser,
  })

  const access = await issueAccessLink({ email, fullName }, 'invitation')
  await log(actor, 'staff.invitation_envoyee', userId, { email_envoye: access.emailSent })

  return { memberId: userId, ...access }
}

// ---------- EDIT ----------

export type UpdateStaffInput = {
  fullName: string
  role: StaffRole
  permissions: unknown
}

/** Changes someone's name, role and access grid. Never your own role or access. */
export async function updateStaff(targetId: string, input: UpdateStaffInput, actor: Actor): Promise<void> {
  const before = await requireMember(targetId)
  const fullName = input.fullName.trim()
  const permissions = permissionsForStorage(input.role, input.permissions)

  const beforeAccess = { role: before.role, permissions: permissionsForStorage(before.role, before.permissions) }
  const afterAccess = { role: input.role, permissions }
  const accessChanged = JSON.stringify(beforeAccess) !== JSON.stringify(afterAccess)

  if (accessChanged) {
    assertNotSelf(targetId, actor, 'Vous ne pouvez pas modifier votre propre rôle ni vos propres accès.')
  }

  const supabase = createAdminClient()
  const { error } = await supabase
    .from('admin_users')
    .update({ full_name: fullName, role: input.role, permissions })
    .eq('user_id', targetId)

  if (error) throw friendly(error)

  if (accessChanged) {
    await log(actor, 'staff.acces_modifie', targetId, { avant: beforeAccess, apres: afterAccess })
  }
  if ((before.fullName ?? '') !== fullName) {
    await log(actor, 'staff.nom_modifie', targetId, { avant: before.fullName, apres: fullName })
  }
}

// ---------- STATUS ----------

/**
 * Suspends or reactivates. Reactivating puts them back to `actif` if they
 * had activated their account, to `invite` if they never did.
 */
export async function setStaffSuspended(targetId: string, suspended: boolean, actor: Actor): Promise<void> {
  assertNotSelf(targetId, actor, 'Vous ne pouvez pas suspendre votre propre compte.')
  const member = await requireMember(targetId)

  if (suspended && member.status === 'suspendu') return
  if (!suspended && member.status !== 'suspendu') return

  const status: StaffStatus = suspended ? 'suspendu' : member.activatedAt ? 'actif' : 'invite'

  const supabase = createAdminClient()
  const { error } = await supabase.from('admin_users').update({ status }).eq('user_id', targetId)
  if (error) throw friendly(error)

  await log(actor, suspended ? 'staff.suspendu' : 'staff.reactive', targetId, {
    avant: member.status,
    apres: status,
  })
}

/**
 * Moves an invited member to `actif` once they have proved control of
 * their account (chose a password through their link, or signed in with
 * a password they already had). Returns true only if this call is the one
 * that activated them, so it is logged exactly once.
 *
 * Only ever `invite` → `actif`: a suspended member stays suspended.
 */
export async function markStaffActivated(userId: string, role: StaffRole): Promise<boolean> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('admin_users')
    .update({ status: 'actif', activated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'invite')
    .select('user_id')

  if (error) throw new Error("Impossible d'activer le compte. Merci de réessayer.")

  const activated = (data ?? []).length > 0
  if (activated) {
    await logActivity({
      actorId: userId,
      actorRole: 'admin',
      advisorId: null,
      action: 'staff.active',
      entityType: 'admin_user',
      entityId: userId,
      details: { staff_role: role },
    })
  }
  return activated
}

// ---------- LINKS ----------

export async function resendStaffInvitation(targetId: string, actor: Actor): Promise<StaffAccessLink> {
  const member = await requireMember(targetId)
  if (member.status !== 'invite') throw new Error('Ce membre a déjà activé son compte.')

  const access = await issueAccessLink(member, 'invitation')
  await log(actor, 'staff.invitation_envoyee', targetId, { email_envoye: access.emailSent })
  return access
}

export async function sendStaffPasswordReset(targetId: string, actor: Actor): Promise<StaffAccessLink> {
  assertNotSelf(
    targetId,
    actor,
    'Vous ne pouvez pas réinitialiser votre propre mot de passe ici. Déconnectez-vous et demandez-le à un autre super admin.',
  )
  const member = await requireMember(targetId)
  if (member.status !== 'actif') {
    throw new Error('Seul un compte actif peut recevoir un lien de réinitialisation.')
  }

  const access = await issueAccessLink(member, 'reinitialisation')
  await log(actor, 'staff.reinitialisation_envoyee', targetId, { email_envoye: access.emailSent })
  return access
}

// ---------- REMOVE ----------

/**
 * Takes someone off the team: deletes their admin_users row only. The
 * login stays — it may also be a customer's — and they can be invited
 * again later.
 */
export async function removeStaff(targetId: string, actor: Actor): Promise<void> {
  assertNotSelf(targetId, actor, "Vous ne pouvez pas vous retirer vous-même de l'équipe.")
  const member = await requireMember(targetId)

  const supabase = createAdminClient()
  const { error } = await supabase.from('admin_users').delete().eq('user_id', targetId)
  if (error) throw friendly(error)

  await log(actor, 'staff.retire', targetId, {
    email: member.email,
    role: member.role,
    status: member.status,
  })
}
