'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/admin-auth'
import { getStaff, homeHrefFor } from '@/lib/admin/guard'
import { markStaffActivated } from '@/lib/admin/staff'
import { logActivity } from '@/lib/conseiller/activity'
import { passwordSchema } from '@/lib/conseiller/format'

export type PasswordState = { error?: string }

/**
 * Sets the signed-in staff member's password: first time for an invited
 * member, or after a reset link for an active one. Activates an invited
 * member. Identity comes from the verified session, never from the form.
 */
export async function setStaffPassword(
  _prevState: PasswordState,
  formData: FormData,
): Promise<PasswordState> {
  const parsed = passwordSchema.safeParse({
    password: formData.get('password'),
    confirm: formData.get('confirm'),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Mot de passe invalide.' }
  }

  const staff = await getStaff()
  if (!staff || staff.status === 'suspendu') {
    return { error: 'Session expirée. Utilisez à nouveau le lien reçu par email.' }
  }

  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
    if (error) {
      if (error.code === 'same_password') {
        return { error: "Choisissez un mot de passe différent de l'ancien." }
      }
      if (error.code === 'weak_password') {
        return { error: 'Mot de passe trop faible. Utilisez au moins 8 caractères.' }
      }
      return { error: 'Impossible de définir le mot de passe. Merci de réessayer.' }
    }

    await logActivity({
      actorId: staff.id,
      actorRole: 'admin',
      advisorId: null,
      action: 'staff.mot_de_passe_defini',
      entityType: 'admin_user',
      entityId: staff.id,
      details: { staff_role: staff.role },
    })

    if (staff.status === 'invite') await markStaffActivated(staff.id, staff.role)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  redirect(homeHrefFor(staff))
}
