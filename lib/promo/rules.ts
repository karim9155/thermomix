// Promo code rules. Pure and client-safe: the checkout shows the discount
// with the same function the server charges it with.

import type { ProductCategory } from '@/lib/product-format'

export type PromoKind = 'pourcentage' | 'montant'

export type PromoRule = {
  code: string
  kind: PromoKind
  /** Percent (1–90) or TND, tax included. */
  value: number
  /** Only these products count and get the discount; null = all. */
  category: ProductCategory | null
  /** Products TTC (in the category, if any) the cart must reach. */
  minOrderTTC: number
}

export type PromoLine = { category: ProductCategory; priceTTC: number; quantity: number }

export const PROMO_CODE_PATTERN = /^[A-Z0-9_-]{3,30}$/

/** " promo-10 " → "PROMO-10": codes are matched without case or spaces. */
export function normalizePromoCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase()
}

const CATEGORY_LABELS: Record<ProductCategory, string> = {
  robot: 'le Thermomix®',
  accessoire: 'les accessoires',
}

/** "-10 % sur les accessoires", "-50 DT". */
export function promoLabel(rule: Pick<PromoRule, 'kind' | 'value' | 'category'>): string {
  const amount =
    rule.kind === 'pourcentage'
      ? `-${rule.value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
      : `-${rule.value.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`
  return rule.category ? `${amount} sur ${CATEGORY_LABELS[rule.category]}` : amount
}

/**
 * The discount, TTC in TND rounded to the millime, that `rule` gives on
 * `lines` — or why it gives none. Never the whole order: something is
 * always left to pay.
 */
export function promoDiscount(rule: PromoRule, lines: PromoLine[]): { discount: number } | { error: string } {
  const eligible = lines
    .filter((line) => !rule.category || line.category === rule.category)
    .reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)
  const total = lines.reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)

  if (eligible <= 0) {
    return { error: `Ce code s’applique uniquement sur ${CATEGORY_LABELS[rule.category ?? 'accessoire']}.` }
  }
  if (eligible < rule.minOrderTTC) {
    const min = rule.minOrderTTC.toLocaleString('fr-FR', { maximumFractionDigits: 3 })
    return {
      error: rule.category
        ? `Ce code demande au moins ${min} DT d’achats sur ${CATEGORY_LABELS[rule.category]}.`
        : `Ce code demande au moins ${min} DT d’achats.`,
    }
  }

  const raw = rule.kind === 'pourcentage' ? (eligible * rule.value) / 100 : Math.min(rule.value, eligible)
  const discount = Math.round(raw * 1000) / 1000
  if (discount >= total) return { error: 'Ce code ne peut pas couvrir toute la commande.' }
  return { discount }
}
