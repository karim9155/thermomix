import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatPrice } from '@/lib/product-format'
import { reconcileSaleCommission } from '@/lib/conseiller/remuneration'
import {
  PAYMENT_KINDS,
  roundMillimes,
  type OrderPayment,
  type PaymentKind,
  type PaymentSummary,
} from '@/lib/admin/payment-format'

// Payments recorded against an order, each with a numbered receipt
// (migration 0029). Used by précommandes: the client pays by transfers,
// and the order becomes paid on its own once they reach the amount due.
// The numbering and the "fully paid" switch happen in the database
// (record_order_payment), under a lock on the order.

export const paymentSchema = z.object({
  amount: z.number().positive('Le montant doit être positif.').max(1_000_000),
  paidOn: z.iso.date('Date invalide.'),
  method: z.enum(PAYMENT_KINDS),
  bankReference: z.string().trim().max(80).default(''),
  note: z.string().trim().max(300).default(''),
})

export type PaymentInput = z.input<typeof paymentSchema>

type PaymentRow = {
  id: string
  amount: number
  paid_on: string
  method: PaymentKind
  bank_reference: string | null
  note: string | null
  receipt_number: string
  created_at: string
  cancelled_at: string | null
  cancel_reason: string | null
}

const PAYMENT_SELECT =
  'id, amount, paid_on, method, bank_reference, note, receipt_number, created_at, cancelled_at, cancel_reason'

function mapPayment(row: PaymentRow): OrderPayment {
  return {
    id: row.id,
    amount: Number(row.amount),
    paidOn: row.paid_on,
    method: row.method,
    bankReference: row.bank_reference,
    note: row.note,
    receiptNumber: row.receipt_number,
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
  }
}

export function amountDue(order: { total_ttc: number | string; delivery_fee: number | string | null; timbre_fiscal: number | string | null }): number {
  return roundMillimes(Number(order.total_ttc) + Number(order.delivery_fee ?? 0) + Number(order.timbre_fiscal ?? 0))
}

/** Every payment of an order (cancelled ones included), and what is left. */
export async function paymentSummary(orderId: string): Promise<PaymentSummary> {
  const supabase = createAdminClient()
  const [{ data: order, error: orderError }, { data: rows, error }] = await Promise.all([
    supabase.from('orders').select('total_ttc, delivery_fee, timbre_fiscal').eq('id', orderId).single(),
    supabase.from('order_payments').select(PAYMENT_SELECT).eq('order_id', orderId).order('created_at'),
  ])
  if (orderError || !order) throw new Error('Commande introuvable.')
  if (error) throw new Error(error.message)

  const payments = ((rows ?? []) as PaymentRow[]).map(mapPayment)
  const due = amountDue(order)
  const paid = roundMillimes(payments.filter((p) => !p.cancelledAt).reduce((sum, p) => sum + p.amount, 0))
  return { due, paid, remaining: roundMillimes(due - paid), payments }
}

async function orderByReference(reference: string) {
  const { data, error } = await createAdminClient()
    .from('orders')
    .select('id, advisor_id, payment_method')
    .eq('reference', reference)
    .maybeSingle()
  if (error || !data) throw new Error('Commande introuvable.')
  return data
}

/** "code: Message" from the database functions → "Message". */
export function databaseMessage(message: string): string {
  const match = /^[a-z_]+: ([\s\S]*)$/.exec(message)
  // Amounts come out of SQL as "3300.000 DT"; print them as the site does.
  return (match ? match[1] : message).replace(/(\d+\.\d{3}) DT/g, (_, amount: string) => formatPrice(Number(amount)))
}

export async function recordPayment(reference: string, input: PaymentInput, adminUserId: string): Promise<OrderPayment> {
  const payment = paymentSchema.parse(input)
  const order = await orderByReference(reference)

  const { data, error } = await createAdminClient().rpc('record_order_payment', {
    p_order: order.id,
    p_amount: roundMillimes(payment.amount),
    p_paid_on: payment.paidOn,
    p_method: payment.method,
    p_reference: payment.bankReference,
    p_note: payment.note,
    p_by: adminUserId,
  })
  if (error) throw new Error(databaseMessage(error.message))

  // The last payment may have made the order paid, which earns the
  // referring advisor's commission.
  if (order.advisor_id) await reconcileSaleCommission(order.id, adminUserId)
  return mapPayment(data as PaymentRow)
}

export async function cancelPayment(
  reference: string,
  paymentId: string,
  reason: string,
  adminUserId: string,
): Promise<void> {
  const order = await orderByReference(reference)
  const supabase = createAdminClient()

  const { data: payment } = await supabase
    .from('order_payments')
    .select('id')
    .eq('id', paymentId)
    .eq('order_id', order.id)
    .maybeSingle()
  if (!payment) throw new Error('Paiement introuvable.')

  const { error } = await supabase.rpc('cancel_order_payment', {
    p_payment: paymentId,
    p_reason: reason.trim().slice(0, 300),
    p_by: adminUserId,
  })
  if (error) throw new Error(databaseMessage(error.message))

  if (order.advisor_id) await reconcileSaleCommission(order.id, adminUserId)
}

// ---------- RECEIPT ----------

export type PaymentReceipt = {
  payment: OrderPayment
  order: {
    reference: string
    clientName: string
    telephone: string
    email: string | null
    cinMf: string | null
    userId: string | null
  }
  /** Due, and paid with this payment and every earlier one still standing. */
  due: number
  paidToDate: number
  remaining: number
}

export async function paymentReceipt(paymentId: string): Promise<PaymentReceipt | null> {
  const supabase = createAdminClient()
  const { data: row } = await supabase
    .from('order_payments')
    .select(`${PAYMENT_SELECT}, order_id`)
    .eq('id', paymentId)
    .maybeSingle()
  if (!row) return null

  const { data: order } = await supabase
    .from('orders')
    .select('id, reference, prenom, nom, telephone, email, cin_mf, user_id, total_ttc, delivery_fee, timbre_fiscal')
    .eq('id', row.order_id)
    .single()
  if (!order) return null

  const { data: others } = await supabase
    .from('order_payments')
    .select('amount, created_at, cancelled_at')
    .eq('order_id', order.id)
    .lte('created_at', row.created_at)

  const payment = mapPayment(row as PaymentRow)
  const due = amountDue(order)
  const paidToDate = roundMillimes(
    (others ?? []).filter((p) => !p.cancelled_at).reduce((sum, p) => sum + Number(p.amount), 0),
  )
  return {
    payment,
    order: {
      reference: order.reference,
      clientName: `${order.prenom ?? ''} ${order.nom ?? ''}`.trim(),
      telephone: order.telephone ?? '',
      email: order.email ?? null,
      cinMf: order.cin_mf ?? null,
      userId: order.user_id ?? null,
    },
    due,
    paidToDate,
    remaining: roundMillimes(due - paidToDate),
  }
}

/**
 * Same, by reference. Callers outside the admin must have proved the
 * order belongs to the user first (getCustomerOrder).
 */
export async function paymentSummaryForReference(reference: string): Promise<PaymentSummary> {
  const order = await orderByReference(reference)
  return paymentSummary(order.id)
}
