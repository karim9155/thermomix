'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireAdvisor } from '@/lib/conseiller/guard'
import { logActivity } from '@/lib/conseiller/activity'
import { addComplaintMessage, complaintLabel, createComplaint, type ComplaintInput, type Viewer } from '@/lib/reclamations/store'

async function advisorViewer(): Promise<Viewer> {
  const advisor = await requireAdvisor()
  return { kind: 'conseiller', advisorId: advisor.id, name: `${advisor.prenom} ${advisor.nom}`.trim() }
}

function message(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? 'Données invalides.'
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

export async function fileAdvisorComplaintAction(input: ComplaintInput): Promise<{ error?: string }> {
  let id: string
  try {
    const viewer = await advisorViewer()
    id = await createComplaint(input, viewer)
    if (viewer.kind === 'conseiller') {
      await logActivity({
        actorId: viewer.advisorId,
        actorRole: 'conseiller',
        advisorId: viewer.advisorId,
        action: 'boutique.reclamation_deposee',
        entityType: 'reclamation',
        entityId: id,
        details: { objet: input.subject },
      })
    }
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/conseiller/reclamations')
  revalidatePath('/admin-r/reclamations')
  redirect(`/conseiller/reclamations/${id}`)
}

export async function replyAdvisorComplaintAction(id: string, body: string): Promise<{ error?: string }> {
  try {
    const viewer = await advisorViewer()
    await addComplaintMessage(id, { body }, viewer)
    if (viewer.kind === 'conseiller') {
      await logActivity({
        actorId: viewer.advisorId,
        actorRole: 'conseiller',
        advisorId: viewer.advisorId,
        action: 'boutique.reclamation_reponse',
        entityType: 'reclamation',
        entityId: id,
        details: { objet: await complaintLabel(id) },
      })
    }
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath(`/conseiller/reclamations/${id}`)
  revalidatePath('/conseiller/reclamations')
  revalidatePath('/admin-r/reclamations', 'layout')
  return {}
}
