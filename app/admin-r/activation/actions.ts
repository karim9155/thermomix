'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/admin-auth'

export type ActivationState = { error?: string }

const LINK_INVALID =
  "Ce lien n'est plus valide (déjà utilisé ou expiré). Demandez un nouveau lien à un super admin."

/**
 * Exchanges the one-time token from a staff invitation or password-reset
 * email for a session. Runs on a button press, never on page load: mail
 * scanners that pre-open links would otherwise spend the token first.
 *
 * A valid token is not enough on its own: the account must be on the
 * team. An advisor's or customer's link opened here gets no session.
 */
export async function activateStaffAccess(
  _prevState: ActivationState,
  formData: FormData,
): Promise<ActivationState> {
  const tokenHash = String(formData.get('token_hash') ?? '')
  const type = formData.get('type') === 'invite' ? 'invite' : 'recovery'

  if (!tokenHash) {
    return { error: 'Lien incomplet. Utilisez le lien reçu par email.' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })

  if (error || !data.user) {
    return { error: LINK_INVALID }
  }

  const { data: staffRow } = await supabase
    .from('admin_users')
    .select('status')
    .eq('user_id', data.user.id)
    .maybeSingle()

  if (!staffRow || staffRow.status === 'suspendu') {
    await supabase.auth.signOut()
    return { error: LINK_INVALID }
  }

  redirect('/admin-r/mot-de-passe')
}
