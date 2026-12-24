'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/admin-auth'
import { getStaff } from '@/lib/admin/guard'
import { logActivity } from '@/lib/conseiller/activity'

export async function logout() {
  // Read before signing out: afterwards there is no one to name.
  const staff = await getStaff()
  if (staff) {
    await logActivity({
      actorId: staff.id,
      actorRole: 'admin',
      advisorId: null,
      action: 'staff.deconnexion',
      entityType: 'admin_user',
      entityId: staff.id,
    })
  }

  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/admin-r/login')
}
