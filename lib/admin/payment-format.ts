// Client-safe types and labels for order payments (migration 0029).

/** What the admin can pick for a payment typed in by hand. */
export const PAYMENT_KINDS = ['virement', 'versement', 'especes', 'cheque', 'carte', 'retenue'] as const
/** 'effet': the cashing of a bill of exchange (vente par facilité). */
export type PaymentKind = (typeof PAYMENT_KINDS)[number] | 'effet'

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  virement: 'Virement',
  versement: 'Versement bancaire',
  especes: 'Espèces',
  cheque: 'Chèque',
  carte: 'TPE (carte)',
  retenue: 'Retenue à la source',
  effet: 'Effet (kimbiala)',
}

export type OrderPayment = {
  id: string
  amount: number
  paidOn: string
  method: PaymentKind
  bankReference: string | null
  note: string | null
  receiptNumber: string
  createdAt: string
  cancelledAt: string | null
  cancelReason: string | null
}

export type PaymentSummary = {
  /** Products net of discount, plus delivery and stamp. */
  due: number
  paid: number
  remaining: number
  payments: OrderPayment[]
}

// ---------- EFFECTS (vente par facilité) ----------

export type EffectStatus = 'a_echoir' | 'echu' | 'impaye' | 'encaisse'

export const EFFECT_STATUS_LABELS: Record<EffectStatus, string> = {
  a_echoir: 'À échoir',
  echu: 'Échu',
  impaye: 'Impayé',
  encaisse: 'Encaissé',
}

export type OrderEffect = {
  id: string
  position: number
  effectNumber: string
  amount: number
  dueDate: string
  status: EffectStatus
  paymentId: string | null
  receiptNumber: string | null
  paidOn: string | null
  rejectedAt: string | null
  rejectNote: string | null
}

/** Cashed wins; then bounced; then past its due date; else still to come. */
export function effectStatus(
  effect: { paymentId: string | null; rejectedAt: string | null; dueDate: string },
  today: string,
): EffectStatus {
  if (effect.paymentId) return 'encaisse'
  if (effect.rejectedAt) return 'impaye'
  return effect.dueDate < today ? 'echu' : 'a_echoir'
}

/**
 * Splits what is left after the down payment into `count` effects, monthly
 * from `firstDue`: equal amounts in whole dinars, the last one taking the
 * remainder (with any millimes), as kimbiala are usually written.
 */
export function splitSchedule(total: number, count: number, firstDue: string): { amount: number; dueDate: string }[] {
  if (count < 1 || total <= 0) return []
  const base = Math.floor(total / count)
  const [year, month, dayOfMonth] = firstDue.split('-').map(Number)
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 + index, 1))
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    date.setUTCDate(Math.min(dayOfMonth, lastDay))
    const amount = index === count - 1 ? roundMillimes(total - base * (count - 1)) : base
    return { amount, dueDate: date.toISOString().slice(0, 10) }
  })
}

/** What the client owes for an order: products, delivery and timbre fiscal. */
export function amountDue(order: { total_ttc: number | string; delivery_fee: number | string | null; timbre_fiscal: number | string | null }): number {
  return roundMillimes(Number(order.total_ttc) + Number(order.delivery_fee ?? 0) + Number(order.timbre_fiscal ?? 0))
}

export function roundMillimes(value: number): number {
  return Math.round(value * 1000) / 1000
}
