import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { paymentMethodLabel } from '@/components/admin/badges'
import { missingSerials, orderUnits } from '@/lib/admin/units'
import { amountInWords, computeInvoice, type InvoiceLineInput } from './compute'
import { SHOP_SALE_SOURCE } from './company'
import type { InvoiceDocument, IssuedInvoice } from './document'

// Invoices issued from orders (migration 0025). Numbering and the insert
// happen in one database call (issue_document) so two admins can't take
// the same number; everything printed is frozen into invoices.data.

type InvoiceRow = { id: string; number: string; issued_at: string; data: InvoiceDocument }

function mapInvoice(row: InvoiceRow): IssuedInvoice {
  return { id: row.id, number: row.number, issuedAt: row.issued_at, document: row.data }
}

/** The order's invoice, or null when none has been issued yet. */
export async function orderInvoice(orderId: string): Promise<IssuedInvoice | null> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('invoices')
    .select('id, number, issued_at, data')
    .eq('kind', 'facture')
    .eq('order_id', orderId)
    .maybeSingle()
  if (error) throw new Error(`Impossible de charger la facture : ${error.message}`)
  return data ? mapInvoice(data as InvoiceRow) : null
}

// ---------- WHAT AN INVOICE WOULD SAY ----------

export type InvoiceDraft = {
  orderId: string
  lines: InvoiceLineInput[]
  deliveryTTC: number
  /** The order's own discount, the invoice's by default. */
  discountTTC: number
  /** What the order itself totals, fees included, to compare with. */
  orderTotal: number
  /** Why it can't be issued yet, if it can't. */
  blocked: string | null
}

const ORDER_SELECT = `
  id, reference, prenom, nom, telephone, email, adresse, ville, gouvernorat,
  cin_mf, delivery_method, delivery_fee, timbre_fiscal, total_ttc, discount_ttc,
  payment_method, status, delivery_status, sale_status, source, advisor_id, installer_id,
  order_items ( sku, name, invoice_name, quantity, price_ht, price_ttc )
`

async function loadOrder(reference: string) {
  const supabase = createAdminClient()
  const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('reference', reference).maybeSingle()
  if (error) throw new Error(`Impossible de charger la commande : ${error.message}`)
  if (!data) throw new Error('Commande introuvable.')
  return data as any
}

function draftFrom(
  order: any,
  serials: Map<string, string[]>,
  warranty: Map<string, number> = new Map(),
): Omit<InvoiceDraft, 'blocked'> {
  const lines: InvoiceLineInput[] = (order.order_items ?? []).map((item: any) => ({
    sku: item.sku,
    designation: item.invoice_name || item.name,
    quantity: item.quantity,
    priceTTC: Number(item.price_ttc),
    priceHT: Number(item.price_ht),
    serials: [],
  }))
  // A product on two lines shares one pool of serials: hand them out in
  // line order, as many as each line has machines.
  for (const line of lines) {
    const pool = serials.get(line.sku)
    if (pool?.length) {
      line.serials = pool.splice(0, line.quantity)
      line.warrantyMonths = warranty.get(line.sku)
    }
  }
  const deliveryTTC = order.delivery_method === 'domicile' ? Number(order.delivery_fee ?? 0) : 0
  return {
    orderId: order.id,
    lines,
    deliveryTTC,
    discountTTC: Number(order.discount_ttc ?? 0),
    orderTotal: Number(order.total_ttc) + deliveryTTC + Number(order.timbre_fiscal ?? 0),
  }
}

/** Warranty months of the products on the order. */
async function warrantyBySku(order: any): Promise<Map<string, number>> {
  const skus = [...new Set((order.order_items ?? []).map((item: any) => item.sku as string))]
  if (skus.length === 0) return new Map()
  const { data } = await createAdminClient().from('products').select('sku, warranty_months').in('sku', skus)
  return new Map((data ?? []).map((row) => [row.sku, Number(row.warranty_months)]))
}

async function serialsByProduct(orderId: string): Promise<Map<string, string[]>> {
  const units = await orderUnits(orderId)
  const bySku = new Map<string, string[]>()
  for (const unit of units) bySku.set(unit.sku, [...(bySku.get(unit.sku) ?? []), unit.serialNumber])
  return bySku
}

async function blockedReason(order: any): Promise<string | null> {
  if (order.delivery_status === 'annulee' || order.sale_status === 'annule') {
    return 'Commande annulée : aucune facture ne peut être émise.'
  }
  // A précommande is invoiced when it is paid in full.
  if (order.payment_method === 'precommande' && order.status !== 'payee') {
    return 'Précommande pas encore payée en totalité : la facture s’établit au dernier versement.'
  }
  // Before the admin validates it, a bon de commande can still change.
  if (order.source === 'conseiller' && ['brouillon', 'a_facturer'].includes(order.sale_status ?? '')) {
    return "Validez d'abord ce bon de commande."
  }
  if (!order.order_items?.length) return 'Commande sans article.'
  const missing = await missingSerials(order.id)
  if (missing.length > 0) return `Attribuez d'abord les numéros de série : ${missing.join(', ')}.`
  return null
}

/** The figures an invoice for this order would carry, for the preview. */
export async function invoiceDraft(reference: string): Promise<InvoiceDraft> {
  const order = await loadOrder(reference)
  const draft = draftFrom(order, await serialsByProduct(order.id), await warrantyBySku(order))
  return { ...draft, blocked: await blockedReason(order) }
}

// ---------- ISSUING ----------

export async function issueInvoice(
  reference: string,
  discountTTC: number,
  adminUserId: string,
): Promise<IssuedInvoice> {
  const order = await loadOrder(reference)
  const blocked = await blockedReason(order)
  if (blocked) throw new Error(blocked)
  if (await orderInvoice(order.id)) throw new Error('Cette commande a déjà une facture.')

  const draft = draftFrom(order, await serialsByProduct(order.id), await warrantyBySku(order))
  const productsTTC = draft.lines.reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)
  if (!Number.isFinite(discountTTC) || discountTTC < 0) throw new Error('Remise invalide.')
  if (discountTTC >= productsTTC) throw new Error('La remise dépasse le montant des articles.')

  const { lines, totals } = computeInvoice({ lines: draft.lines, discountTTC, deliveryTTC: draft.deliveryTTC })

  const supabase = createAdminClient()
  // The seller and the installer are both advisors, printed as code — name.
  const advisorIds = [order.advisor_id, order.installer_id].filter(Boolean)
  const { data: advisorRows } = advisorIds.length
    ? await supabase.from('advisors').select('user_id, matricule, prenom, nom').in('user_id', advisorIds)
    : { data: [] }
  const advisorRef = (id: string | null) => {
    const advisor = (advisorRows ?? []).find((row) => row.user_id === id)
    return advisor ? { code: advisor.matricule, name: `${advisor.prenom} ${advisor.nom}`.trim() } : null
  }
  const source = advisorRef(order.advisor_id) ?? SHOP_SALE_SOURCE
  const installer = advisorRef(order.installer_id)

  const pickup = order.delivery_method !== 'domicile'
  const document: Omit<InvoiceDocument, 'number'> = {
    kind: 'facture',
    issuedAt: new Date().toISOString(),
    orderReference: order.reference,
    client: {
      name: `${order.prenom ?? ''} ${order.nom ?? ''}`.trim(),
      phone: order.telephone ?? '',
      email: order.email ?? null,
      address: pickup
        ? []
        : [order.adresse, [order.ville, order.gouvernorat].filter(Boolean).join(', ')].filter(Boolean),
      cinMf: order.cin_mf ?? null,
    },
    source,
    ...(installer ? { installer } : {}),
    paymentMethod: paymentMethodLabel(order.payment_method),
    deliveryMethod: pickup ? 'boutique' : 'domicile',
    lines,
    discountTTC,
    deliveryTTC: draft.deliveryTTC,
    totals,
    amountInWords: amountInWords(totals.totalTTC),
  }

  const { data, error } = await supabase.rpc('issue_document', {
    p_kind: 'facture',
    p_order_id: order.id,
    p_data: document,
    p_issued_by: adminUserId,
  })
  if (error) {
    if (error.code === '23505') throw new Error('Cette commande a déjà une facture.')
    throw new Error(`Impossible d'émettre la facture : ${error.message}`)
  }
  const row = (Array.isArray(data) ? data[0] : data) as InvoiceRow
  return mapInvoice(row)
}

/**
 * The invoice for an order, looked up by reference with the service role.
 * It checks no ownership: call it only once the caller is known to be
 * allowed to see the order (the admin, or getCustomerOrder() returned it).
 */
export async function invoiceForReference(reference: string): Promise<IssuedInvoice | null> {
  const { data: order, error } = await createAdminClient()
    .from('orders')
    .select('id')
    .eq('reference', reference)
    .maybeSingle()
  if (error) throw new Error(`Impossible de charger la commande : ${error.message}`)
  return order ? orderInvoice(order.id) : null
}
