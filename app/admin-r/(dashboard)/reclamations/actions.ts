'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { addComplaintMessage, setComplaintStatus } from '@/lib/reclamations/store'
import { COMPLAINT_STATUS_LABELS, type ComplaintStatus } from '@/lib/reclamations/format'

function message(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? 'Données invalides.'
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

/** Whose complaint it is and what about, for the history. */
async function subjectOf(id: string): Promise<string | null> {
  const { data } = await createAdminClient().from('complaints').select('client_name, subject').eq('id', id).maybeSingle()
  return data ? `${data.client_name} — ${data.subject}` : null
}

function revalidate(id: string) {
  revalidatePath(`/admin-r/reclamations/${id}`)
  revalidatePath('/admin-r/reclamations')
  revalidatePath(`/compte/reclamations/${id}`)
  revalidatePath('/compte/reclamations')
  revalidatePath(`/conseiller/reclamations/${id}`)
  revalidatePath('/conseiller/reclamations')
}

export async function adminReplyComplaintAction(id: string, body: string, internal: boolean): Promise<{ error?: string }> {
  try {
    const admin = await requireStaff('reclamations')
    await addComplaintMessage(id, { body, internal }, { kind: 'admin', userId: admin.id })
    await logShopAction(admin, internal ? 'boutique.reclamation_note' : 'boutique.reclamation_reponse', { type: 'reclamation', id }, { objet: await subjectOf(id) })
  } catch (error) {
    return { error: message(error) }
  }
  revalidate(id)
  return {}
}

export async function setComplaintStatusAction(id: string, status: ComplaintStatus): Promise<{ error?: string }> {
  try {
    const admin = await requireStaff('reclamations')
    await setComplaintStatus(id, status, { kind: 'admin', userId: admin.id })
    await logShopAction(admin, 'boutique.reclamation_statut', { type: 'reclamation', id }, {
      objet: await subjectOf(id),
      info: COMPLAINT_STATUS_LABELS[status],
    })
  } catch (error) {
    return { error: message(error) }
  }
  revalidate(id)
  return {}
}
