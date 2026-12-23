'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { ZodError } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { createDevis, getDevis, type DevisInput } from '@/lib/invoice/devis'

export type DevisState = { error?: string }

/** Issues the devis, then opens it. */
export async function createDevisAction(input: DevisInput): Promise<DevisState> {
  let id: string
  try {
    const admin = await requireStaff('devis')
    id = await createDevis(input, admin.id)
    const devis = await getDevis(id).catch(() => undefined)
    await logShopAction(admin, 'boutique.devis_cree', { type: 'devis', id }, {
      objet: devis ? `Devis N° ${devis.number}` : null,
      info: devis?.clientName ?? null,
    })
  } catch (error) {
    if (error instanceof ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/devis')
  redirect(`/admin-r/devis/${id}`)
}
