import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { todayInTunis } from '@/lib/conseiller/sales'
import type { ProductCategory } from '@/lib/product-format'
import {
  PROMO_CODE_PATTERN,
  normalizePromoCode,
  promoDiscount,
  type PromoKind,
  type PromoLine,
  type PromoRule,
} from './rules'

// Promo codes (migration 0027): managed by the admin, typed by customers
// at checkout. Everything is checked here, server-side, at the moment the
// order is placed — what the checkout showed is only a preview.

export type PromoCode = PromoRule & {
  id: string
  description: string | null
  startsOn: string | null
  endsOn: string | null
  maxUses: number | null
  uses: number
  oncePerCustomer: boolean
  active: boolean
  createdAt: string
}

type PromoRow = {
  id: string
  code: string
  description: string | null
  kind: PromoKind
  value: number | string
  category: ProductCategory | null
  min_order_ttc: number | string
  starts_on: string | null
  ends_on: string | null
  max_uses: number | null
  uses: number
  once_per_customer: boolean
  active: boolean
  created_at: string
}

const PROMO_SELECT =
  'id, code, description, kind, value, category, min_order_ttc, starts_on, ends_on, max_uses, uses, once_per_customer, active, created_at'

function mapPromo(row: PromoRow): PromoCode {
  return {
    id: row.id,
    code: row.code,
    description: row.description,
    kind: row.kind,
    value: Number(row.value),
    category: row.category,
    minOrderTTC: Number(row.min_order_ttc),
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    maxUses: row.max_uses,
    uses: row.uses,
    oncePerCustomer: row.once_per_customer,
    active: row.active,
    createdAt: row.created_at,
  }
}

// ---------- ADMIN ----------

const optionalDate = z.union([z.literal(''), z.iso.date('Date invalide.')]).default('')

export const promoCodeSchema = z
  .object({
    code: z
      .string()
      .transform(normalizePromoCode)
      .refine((code) => PROMO_CODE_PATTERN.test(code), '3 à 30 caractères : lettres, chiffres, - ou _.'),
    description: z.string().trim().max(200).default(''),
    kind: z.enum(['pourcentage', 'montant']),
    value: z.number().positive('La valeur doit être positive.').max(1_000_000),
    category: z.enum(['', 'robot', 'accessoire']).default(''),
    minOrderTTC: z.number().min(0).max(1_000_000).default(0),
    startsOn: optionalDate,
    endsOn: optionalDate,
    maxUses: z.number().int().positive().max(1_000_000).nullable().default(null),
    oncePerCustomer: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'pourcentage' && value.value > 90) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Un pourcentage va de 1 à 90 %.' })
    }
    if (value.startsOn && value.endsOn && value.startsOn > value.endsOn) {
      ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'La fin est avant le début.' })
    }
  })

export type PromoCodeInput = z.input<typeof promoCodeSchema>

export async function listPromoCodes(): Promise<PromoCode[]> {
  const { data, error } = await createAdminClient()
    .from('promo_codes')
    .select(PROMO_SELECT)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`Impossible de charger les codes promo : ${error.message}`)
  return (data as PromoRow[]).map(mapPromo)
}

export async function createPromoCode(input: PromoCodeInput): Promise<void> {
  const promo = promoCodeSchema.parse(input)
  const { error } = await createAdminClient().from('promo_codes').insert({
    code: promo.code,
    description: promo.description || null,
    kind: promo.kind,
    value: promo.value,
    category: promo.category || null,
    min_order_ttc: promo.minOrderTTC,
    starts_on: promo.startsOn || null,
    ends_on: promo.endsOn || null,
    max_uses: promo.maxUses,
    once_per_customer: promo.oncePerCustomer,
  })
  if (error) {
    if (error.code === '23505') throw new Error(`Le code ${promo.code} existe déjà.`)
    throw new Error(`Impossible de créer le code : ${error.message}`)
  }
}

export async function setPromoCodeActive(id: string, active: boolean): Promise<void> {
  const { error } = await createAdminClient().from('promo_codes').update({ active }).eq('id', id)
  if (error) throw new Error(`Impossible de modifier le code : ${error.message}`)
}

/** Only a code never used: a used one stays, for the orders that name it. */
export async function deletePromoCode(id: string): Promise<void> {
  const { data, error } = await createAdminClient()
    .from('promo_codes')
    .delete()
    .eq('id', id)
    .eq('uses', 0)
    .select('id')
  if (error) throw new Error(`Impossible de supprimer le code : ${error.message}`)
  if (!data?.length) throw new Error('Ce code a déjà servi : désactivez-le plutôt.')
}

// ---------- CHECKOUT ----------

export type CheckedPromo = { promo: PromoCode; discount: number }

/**
 * Whether `rawCode` gives this customer a discount on these lines, and
 * how much. Doesn't take a use: claimPromoCode() does, once the order is
 * otherwise valid.
 */
export async function checkPromoCode(
  rawCode: string,
  userId: string,
  lines: PromoLine[],
): Promise<CheckedPromo | { error: string }> {
  const code = normalizePromoCode(rawCode)
  if (!PROMO_CODE_PATTERN.test(code)) return { error: 'Code promo invalide.' }

  const supabase = createAdminClient()
  const { data, error } = await supabase.from('promo_codes').select(PROMO_SELECT).eq('code', code).maybeSingle()
  if (error) throw new Error(`Impossible de vérifier le code : ${error.message}`)
  if (!data) return { error: 'Code promo invalide.' }
  const promo = mapPromo(data as PromoRow)

  const today = todayInTunis()
  if (!promo.active) return { error: 'Ce code promo n’est plus actif.' }
  if (promo.startsOn && today < promo.startsOn) return { error: 'Ce code promo n’est pas encore valable.' }
  if (promo.endsOn && today > promo.endsOn) return { error: 'Ce code promo a expiré.' }
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) return { error: 'Ce code promo est épuisé.' }

  if (promo.oncePerCustomer) {
    const { count, error: countError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('promo_code_id', promo.id)
      .neq('delivery_status', 'annulee')
    if (countError) throw new Error(`Impossible de vérifier le code : ${countError.message}`)
    if ((count ?? 0) > 0) return { error: 'Vous avez déjà utilisé ce code promo.' }
  }

  const result = promoDiscount(promo, lines)
  if ('error' in result) return result
  return { promo, discount: result.discount }
}

/** Takes one use; false when the last one was just taken by someone else. */
export async function claimPromoCode(id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('claim_promo_code', { p_id: id })
  if (error) throw new Error(`Impossible d’utiliser le code : ${error.message}`)
  return data === true
}

export async function releasePromoCode(id: string): Promise<void> {
  await createAdminClient().rpc('release_promo_code', { p_id: id })
}
