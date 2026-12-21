'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRecentSuperAdmin } from '@/lib/admin/guard'
import { isStaffRole } from '@/lib/admin/permissions'
import {
  inviteStaff,
  removeStaff,
  resendStaffInvitation,
  sendStaffPasswordReset,
  setStaffSuspended,
  updateStaff,
  type StaffAccessLink,
} from '@/lib/admin/staff'

/**
 * Team management. Every action: super admin only, signed in within the
 * last 30 minutes (requireRecentSuperAdmin), checked first inside the
 * try so a refusal comes back as a readable message.
 */

export type StaffActionState = {
  error?: string
  success?: boolean
  memberId?: string
  access?: StaffAccessLink
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

function revalidateTeam(memberId?: string) {
  revalidatePath('/admin-r/equipe')
  if (memberId) revalidatePath(`/admin-r/equipe/${memberId}`)
}

const fullNameSchema = z.string().trim().min(2, 'Indiquez le nom (2 caractères minimum).').max(120)

function readAccess(formData: FormData) {
  const role = formData.get('role')
  if (!isStaffRole(role)) return { error: 'Rôle invalide.' } as const

  // Anything malformed becomes "no access" in normalizePermissions().
  let permissions: unknown = {}
  try {
    permissions = JSON.parse(String(formData.get('permissions') ?? '{}'))
  } catch {
    permissions = {}
  }
  return { role, permissions } as const
}

const memberIdSchema = z.uuid()

// ---------- CREATE ----------

export async function createStaffAction(
  _prevState: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const fullName = fullNameSchema.safeParse(formData.get('fullName'))
  if (!fullName.success) return { error: fullName.error.issues[0]?.message ?? 'Nom invalide.' }

  const email = z.email('Adresse email invalide.').safeParse(String(formData.get('email') ?? '').trim())
  if (!email.success) return { error: email.error.issues[0]?.message ?? 'Adresse email invalide.' }

  const access = readAccess(formData)
  if ('error' in access) return { error: access.error }

  try {
    const actor = await requireRecentSuperAdmin()
    const { memberId, ...link } = await inviteStaff(
      { fullName: fullName.data, email: email.data, role: access.role, permissions: access.permissions },
      actor,
    )
    revalidateTeam(memberId)
    return { success: true, memberId, access: link }
  } catch (error) {
    return { error: message(error) }
  }
}

// ---------- EDIT ----------

export async function updateStaffAction(
  memberId: string,
  _prevState: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  if (!memberIdSchema.safeParse(memberId).success) return { error: 'Membre invalide.' }

  const fullName = fullNameSchema.safeParse(formData.get('fullName'))
  if (!fullName.success) return { error: fullName.error.issues[0]?.message ?? 'Nom invalide.' }

  const access = readAccess(formData)
  if ('error' in access) return { error: access.error }

  try {
    const actor = await requireRecentSuperAdmin()
    await updateStaff(
      memberId,
      { fullName: fullName.data, role: access.role, permissions: access.permissions },
      actor,
    )
  } catch (error) {
    return { error: message(error) }
  }
  revalidateTeam(memberId)
  return { success: true }
}

// ---------- ACCOUNT ----------

async function run(
  memberId: string,
  work: (actor: Awaited<ReturnType<typeof requireRecentSuperAdmin>>) => Promise<StaffAccessLink | void>,
): Promise<StaffActionState> {
  if (!memberIdSchema.safeParse(memberId).success) return { error: 'Membre invalide.' }
  try {
    const actor = await requireRecentSuperAdmin()
    const access = await work(actor)
    revalidateTeam(memberId)
    return access ? { success: true, access } : { success: true }
  } catch (error) {
    return { error: message(error) }
  }
}

export async function resendStaffInvitationAction(memberId: string): Promise<StaffActionState> {
  return run(memberId, (actor) => resendStaffInvitation(memberId, actor))
}

export async function sendStaffPasswordResetAction(memberId: string): Promise<StaffActionState> {
  return run(memberId, (actor) => sendStaffPasswordReset(memberId, actor))
}

export async function setStaffSuspendedAction(memberId: string, suspended: boolean): Promise<StaffActionState> {
  return run(memberId, (actor) => setStaffSuspended(memberId, suspended === true, actor))
}

export async function removeStaffAction(memberId: string): Promise<StaffActionState> {
  return run(memberId, (actor) => removeStaff(memberId, actor))
}
