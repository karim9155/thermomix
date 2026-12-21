'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { ZodError } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import { createDevis, type DevisInput } from '@/lib/invoice/devis'

export type DevisState = { error?: string }

/** Issues the devis, then opens it. */
export async function createDevisAction(input: DevisInput): Promise<DevisState> {
  let id: string
  try {
    const admin = await requireStaff('devis')
    id = await createDevis(input, admin.id)
  } catch (error) {
    if (error instanceof ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/devis')
  redirect(`/admin-r/devis/${id}`)
}
