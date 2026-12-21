'use server'

import { revalidatePath } from 'next/cache'
import { ZodError, z } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import {
  createPromoCode,
  deletePromoCode,
  setPromoCodeActive,
  type PromoCodeInput,
} from '@/lib/promo/codes'

export type PromoState = { error?: string; success?: boolean }

async function run(work: () => Promise<void>): Promise<PromoState> {
  try {
    await requireStaff('promos')
    await work()
  } catch (error) {
    if (error instanceof ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidatePath('/admin-r/codes-promo')
  return { success: true }
}

export async function createPromoCodeAction(input: PromoCodeInput): Promise<PromoState> {
  return run(() => createPromoCode(input))
}

export async function setPromoCodeActiveAction(id: string, active: boolean): Promise<PromoState> {
  return run(() => setPromoCodeActive(z.uuid().parse(id), active))
}

export async function deletePromoCodeAction(id: string): Promise<PromoState> {
  return run(() => deletePromoCode(z.uuid().parse(id)))
}
