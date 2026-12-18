'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireAdvisor } from '@/lib/conseiller/guard'
import { addComplaintMessage, createComplaint, type ComplaintInput, type Viewer } from '@/lib/reclamations/store'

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
    id = await createComplaint(input, await advisorViewer())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/conseiller/reclamations')
  revalidatePath('/admin-r/reclamations')
  redirect(`/conseiller/reclamations/${id}`)
}

export async function replyAdvisorComplaintAction(id: string, body: string): Promise<{ error?: string }> {
  try {
    await addComplaintMessage(id, { body }, await advisorViewer())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath(`/conseiller/reclamations/${id}`)
  revalidatePath('/conseiller/reclamations')
  revalidatePath('/admin-r/reclamations', 'layout')
  return {}
}
