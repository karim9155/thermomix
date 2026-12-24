'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCustomer } from '@/lib/compte/guard'
import { logCustomerAction } from '@/lib/admin/audit'
import { addComplaintMessage, complaintLabel, createComplaint, type ComplaintInput, type Viewer } from '@/lib/reclamations/store'

async function clientViewer(): Promise<Extract<Viewer, { kind: 'client' }>> {
  const customer = await getCustomer()
  if (!customer) throw new Error('Connectez-vous pour continuer.')
  return { kind: 'client', userId: customer.id, name: `${customer.prenom} ${customer.nom}`.trim() }
}

function message(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? 'Données invalides.'
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

export async function fileComplaintAction(input: ComplaintInput): Promise<{ error?: string }> {
  let id: string
  try {
    const viewer = await clientViewer()
    id = await createComplaint(input, viewer)
    await logCustomerAction(
      { id: viewer.userId, name: viewer.name },
      'boutique.reclamation_deposee',
      { type: 'reclamation', id },
      { objet: await complaintLabel(id) },
    )
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/compte/reclamations')
  revalidatePath('/admin-r/reclamations')
  redirect(`/compte/reclamations/${id}?envoyee=1`)
}

export async function replyComplaintAction(id: string, body: string): Promise<{ error?: string }> {
  try {
    const viewer = await clientViewer()
    await addComplaintMessage(id, { body }, viewer)
    await logCustomerAction(
      { id: viewer.userId, name: viewer.name },
      'boutique.reclamation_reponse',
      { type: 'reclamation', id },
      { objet: await complaintLabel(id) },
    )
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath(`/compte/reclamations/${id}`)
  revalidatePath('/compte/reclamations')
  revalidatePath('/admin-r/reclamations', 'layout')
  return {}
}
