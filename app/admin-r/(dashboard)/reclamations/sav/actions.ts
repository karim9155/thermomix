'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { getProductSlugBySku } from '@/lib/admin/products'
import { SAV_OUTCOME_LABELS, SAV_STEP_LABELS } from '@/lib/sav/format'
import {
  exchangeSavUnit,
  getSavCase,
  moveSavCase,
  openSavCase,
  type SavMoveInput,
  type SavOpenInput,
} from '@/lib/sav/store'

export type SavState = { error?: string }

function message(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? 'Données invalides.'
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

/** A case can take a machine off the shelf or put one back: the shop's stock follows. */
async function revalidateSav(id: string) {
  const found = await getSavCase(id)
  revalidatePath('/admin-r/reclamations', 'layout')
  revalidatePath('/admin-r/garanties')
  revalidatePath('/admin-r/livraisons', 'layout')
  if (!found) return
  revalidatePath(`/admin-r/produits/${found.sku}`)
  revalidatePath('/admin-r/produits')
  const slug = await getProductSlugBySku(found.sku)
  revalidatePath('/')
  revalidatePath('/boutique')
  if (slug) revalidatePath(`/boutique/${slug}`)
}

async function labelOf(id: string): Promise<string | null> {
  const found = await getSavCase(id)
  return found ? `${found.number} — ${found.serialNumber}` : null
}

export async function openSavCaseAction(input: SavOpenInput): Promise<SavState> {
  let id: string
  try {
    const staff = await requireStaff('reclamations')
    id = await openSavCase(input, staff)
    await logShopAction(staff, 'boutique.sav_ouvert', { type: 'sav', id }, { objet: await labelOf(id), info: input.problem })
  } catch (error) {
    return { error: message(error) }
  }
  await revalidateSav(id)
  redirect(`/admin-r/reclamations/sav/${id}`)
}

export async function moveSavCaseAction(id: string, input: SavMoveInput): Promise<SavState> {
  try {
    const staff = await requireStaff('reclamations')
    const before = await getSavCase(id)
    await moveSavCase(id, input, staff)
    const noteOnly = before?.step === input.step
    await logShopAction(staff, noteOnly ? 'boutique.sav_note' : 'boutique.sav_etape', { type: 'sav', id }, {
      objet: await labelOf(id),
      info: noteOnly ? null : input.outcome ? SAV_OUTCOME_LABELS[input.outcome] : SAV_STEP_LABELS[input.step],
    })
  } catch (error) {
    return { error: message(error) }
  }
  await revalidateSav(id)
  return {}
}

/** Changes which machine is on the client's order, so it needs Commandes too. */
export async function exchangeSavUnitAction(id: string, newUnitId: string): Promise<SavState> {
  try {
    await requireStaff('commandes')
    const staff = await requireStaff('reclamations')
    await exchangeSavUnit(id, newUnitId, staff)
    const after = await getSavCase(id)
    await logShopAction(staff, 'boutique.sav_echange', { type: 'sav', id }, {
      objet: after ? `${after.number} — ${after.serialNumber}` : null,
      info: after?.replacementSerial ? `Remplacé par ${after.replacementSerial}` : null,
    })
  } catch (error) {
    return { error: message(error) }
  }
  await revalidateSav(id)
  return {}
}
