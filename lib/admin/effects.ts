import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { reconcileSaleCommission } from '@/lib/conseiller/remuneration'
import { todayInTunis } from '@/lib/conseiller/sales'
import { databaseMessage } from '@/lib/admin/payments'
import { effectStatus, type EffectStatus, type OrderEffect } from '@/lib/admin/payment-format'

// The bills of exchange (effets, "kimbiala") of a vente par facilité
// (migration 0030). Each is cashed when paid — which records a payment
// and its receipt — or marked unpaid when it bounces.

export const effectLineSchema = z.object({
  effectNumber: z.string().trim().min(1, 'Indiquez le numéro de chaque effet.').max(40),
  amount: z.number().positive('Chaque effet doit avoir un montant positif.').max(1_000_000),
  dueDate: z.iso.date('Échéance invalide.'),
})

export type EffectLineInput = z.input<typeof effectLineSchema>

type EffectRow = {
  id: string
  position: number
  effect_number: string
  amount: number
  due_date: string
  payment_id: string | null
  rejected_at: string | null
  reject_note: string | null
  payment: { receipt_number: string; paid_on: string } | null
}

const EFFECT_SELECT = `
  id, position, effect_number, amount, due_date, payment_id, rejected_at, reject_note,
  payment:order_payments!order_effects_payment_id_fkey ( receipt_number, paid_on )
`

function mapEffect(row: EffectRow, today: string): OrderEffect {
  const base = {
    id: row.id,
    position: row.position,
    effectNumber: row.effect_number,
    amount: Number(row.amount),
    dueDate: row.due_date,
    paymentId: row.payment_id,
    receiptNumber: row.payment?.receipt_number ?? null,
    paidOn: row.payment?.paid_on ?? null,
    rejectedAt: row.rejected_at,
    rejectNote: row.reject_note,
  }
  return { ...base, status: effectStatus(base, today) }
}

/** Writes a new sale's schedule. The caller has checked it adds up. */
export async function insertEffects(orderId: string, effects: EffectLineInput[]): Promise<void> {
  const rows = effects.map((effect, index) => {
    const line = effectLineSchema.parse(effect)
    return {
      order_id: orderId,
      position: index + 1,
      effect_number: line.effectNumber,
      amount: Math.round(line.amount * 1000) / 1000,
      due_date: line.dueDate,
    }
  })
  const { error } = await createAdminClient().from('order_effects').insert(rows)
  if (error) throw new Error(`Impossible d’enregistrer les effets : ${error.message}`)
}

export async function listOrderEffects(orderId: string): Promise<OrderEffect[]> {
  const { data, error } = await createAdminClient()
    .from('order_effects')
    .select(EFFECT_SELECT)
    .eq('order_id', orderId)
    .order('position')
  if (error) throw new Error(error.message)
  const today = todayInTunis()
  return ((data ?? []) as unknown as EffectRow[]).map((row) => mapEffect(row, today))
}

async function effectOfOrder(reference: string, effectId: string) {
  const supabase = createAdminClient()
  const { data: order } = await supabase
    .from('orders')
    .select('id, advisor_id')
    .eq('reference', reference)
    .maybeSingle()
  if (!order) throw new Error('Commande introuvable.')
  const { data: effect } = await supabase
    .from('order_effects')
    .select('id, payment_id')
    .eq('id', effectId)
    .eq('order_id', order.id)
    .maybeSingle()
  if (!effect) throw new Error('Effet introuvable.')
  return { order, effect }
}

/** The effect was paid: records its payment and receipt. */
export async function cashEffect(reference: string, effectId: string, paidOn: string, adminUserId: string): Promise<void> {
  const date = z.iso.date('Date invalide.').parse(paidOn)
  const { order } = await effectOfOrder(reference, effectId)
  const { error } = await createAdminClient().rpc('cash_order_effect', {
    p_effect: effectId,
    p_paid_on: date,
    p_by: adminUserId,
  })
  if (error) throw new Error(databaseMessage(error.message))
  // The last one makes the sale paid, which earns the advisor's commission.
  if (order.advisor_id) await reconcileSaleCommission(order.id, adminUserId)
}

/** Returned unpaid by the bank (or, with null, that mark taken off). */
export async function setEffectRejected(reference: string, effectId: string, note: string | null): Promise<void> {
  const { effect } = await effectOfOrder(reference, effectId)
  if (effect.payment_id) throw new Error('Cet effet est encaissé.')
  const { error } = await createAdminClient()
    .from('order_effects')
    .update(
      note === null
        ? { rejected_at: null, reject_note: null }
        : { rejected_at: new Date().toISOString(), reject_note: note.trim().slice(0, 300) || null },
    )
    .eq('id', effectId)
  if (error) throw new Error(error.message)
}

// ---------- ÉCHÉANCES (all sales) ----------

export type DueEffect = OrderEffect & {
  orderReference: string
  clientName: string
  telephone: string
}

/** Every effect of every sale, with its order and client, by due date. */
export async function listAllEffects(): Promise<DueEffect[]> {
  const today = todayInTunis()
  const rows = await fetchAll<EffectRow & { order: { reference: string; prenom: string | null; nom: string | null; telephone: string | null; delivery_status: string } }>(
    (from, to) =>
      createAdminClient()
        .from('order_effects')
        .select(`${EFFECT_SELECT}, order:orders!order_effects_order_id_fkey ( reference, prenom, nom, telephone, delivery_status )`)
        .order('due_date')
        .order('id')
        .range(from, to) as never,
  )
  return rows
    .filter((row) => row.order.delivery_status !== 'annulee')
    .map((row) => ({
      ...mapEffect(row, today),
      orderReference: row.order.reference,
      clientName: `${row.order.prenom ?? ''} ${row.order.nom ?? ''}`.trim(),
      telephone: row.order.telephone ?? '',
    }))
}

export const EFFECT_FILTERS: { key: 'echu' | 'a_echoir' | 'impaye' | 'encaisse' | 'tous'; label: string; statuses: EffectStatus[] }[] = [
  { key: 'echu', label: 'Échus', statuses: ['echu', 'impaye'] },
  { key: 'a_echoir', label: 'À échoir', statuses: ['a_echoir'] },
  { key: 'impaye', label: 'Impayés', statuses: ['impaye'] },
  { key: 'encaisse', label: 'Encaissés', statuses: ['encaisse'] },
  { key: 'tous', label: 'Tous', statuses: ['a_echoir', 'echu', 'impaye', 'encaisse'] },
]

/** Same, by reference — after proving the order is the caller's (getCustomerOrder). */
export async function effectsForReference(reference: string): Promise<OrderEffect[]> {
  const { data: order } = await createAdminClient().from('orders').select('id').eq('reference', reference).maybeSingle()
  return order ? listOrderEffects(order.id) : []
}
