'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/admin-auth'
import { homeHrefFor } from '@/lib/admin/guard'
import { markStaffActivated } from '@/lib/admin/staff'
import { logActivity } from '@/lib/conseiller/activity'
import { isStaffRole, normalizePermissions } from '@/lib/admin/permissions'

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
})

export type LoginState = { error?: string }

const GENERIC_ERROR = 'Identifiants invalides.'

export async function login(_prevState: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  })

  if (!parsed.success) {
    return { error: GENERIC_ERROR }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data)

  if (error) {
    // Never reveal whether the email exists — same message for both cases.
    return { error: GENERIC_ERROR }
  }

  // Valid credentials are not the same as admin rights: customer accounts
  // live in the same auth.users table (see migration 0006). Signing one in
  // here would leave it holding a session the proxy immediately bounces off
  // /admin-r, so check membership and sign it straight back out — with the
  // same generic message, which also avoids revealing that the account
  // exists but isn't an admin.
  //
  // A suspended member is refused the same way, so the message never
  // reveals that the account exists.
  //
  // An invited member who signs in with a password is an existing account
  // (typically a customer) that was added to the team: they already own a
  // password, so signing in with it is proof enough to activate — the
  // same rule as for advisors.
  const { data: adminRow } = await supabase
    .from('admin_users')
    .select('user_id, role, status, permissions')
    .eq('user_id', data.user.id)
    .maybeSingle()

  if (!adminRow || !isStaffRole(adminRow.role) || adminRow.status === 'suspendu') {
    await supabase.auth.signOut()
    return { error: GENERIC_ERROR }
  }

  if (adminRow.status === 'invite') {
    try {
      await markStaffActivated(data.user.id, adminRow.role)
    } catch {
      await supabase.auth.signOut()
      return { error: 'Impossible de finaliser la connexion. Merci de réessayer.' }
    }
  } else if (adminRow.status !== 'actif') {
    await supabase.auth.signOut()
    return { error: GENERIC_ERROR }
  }

  await logActivity({
    actorId: data.user.id,
    actorRole: 'admin',
    advisorId: null,
    action: 'staff.connexion',
    entityType: 'admin_user',
    entityId: data.user.id,
  })

  redirect(
    homeHrefFor({ role: adminRow.role, permissions: normalizePermissions(adminRow.permissions) }),
  )
}
