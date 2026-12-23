'use server'

import { revalidatePath } from 'next/cache'
import { ZodError, z } from 'zod'
import { requireStaff, type Staff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  createPromoCode,
  deletePromoCode,
  setPromoCodeActive,
  type PromoCodeInput,
} from '@/lib/promo/codes'

export type PromoState = { error?: string; success?: boolean }

/** The code itself, for the history. */
async function codeOf(id: string): Promise<string | null> {
  const { data } = await createAdminClient().from('promo_codes').select('code').eq('id', id).maybeSingle()
  return data?.code ?? null
}

async function run(work: (staff: Staff) => Promise<void>): Promise<PromoState> {
  try {
    await work(await requireStaff('promos'))
  } catch (error) {
    if (error instanceof ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidatePath('/admin-r/codes-promo')
  return { success: true }
}

export async function createPromoCodeAction(input: PromoCodeInput): Promise<PromoState> {
  return run(async (staff) => {
    await createPromoCode(input)
    await logShopAction(staff, 'boutique.promo_creee', { type: 'promo', id: input.code }, { objet: input.code })
  })
}

export async function setPromoCodeActiveAction(id: string, active: boolean): Promise<PromoState> {
  return run(async (staff) => {
    await setPromoCodeActive(z.uuid().parse(id), active)
    await logShopAction(staff, active ? 'boutique.promo_activee' : 'boutique.promo_desactivee', { type: 'promo', id }, { objet: await codeOf(id) })
  })
}

export async function deletePromoCodeAction(id: string): Promise<PromoState> {
  return run(async (staff) => {
    // Read first: once deleted, only the history remembers the code.
    const code = await codeOf(z.uuid().parse(id))
    await deletePromoCode(id)
    await logShopAction(staff, 'boutique.promo_supprimee', { type: 'promo', id }, { objet: code })
  })
}
