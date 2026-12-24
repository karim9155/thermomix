import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type {
  DeliveryStatus,
  OrderSource,
  PaymentStatus,
  PaymentMethod,
} from '@/lib/admin/order-format'
import { DELIVERY_STATUSES, ESTIMATED_DELIVERY_EVENT, PAYMENT_EVENT } from '@/lib/admin/order-format'
import { reconcileSaleCommission } from '@/lib/conseiller/remuneration'
import { amountDue } from '@/lib/admin/payment-format'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { missingSerials, releaseOrderUnits } from '@/lib/admin/units'

const INVOICE_BUCKET = 'order-invoices'

export type { DeliveryStatus, PaymentStatus, PaymentMethod } from '@/lib/admin/order-format'
// Re-exported for server-side convenience only — client components must
// import DELIVERY_STATUSES from '@/lib/admin/order-format' directly, never
// through this module (see the note at the top of that file).
export { DELIVERY_STATUSES, ESTIMATED_DELIVERY_EVENT }

export type AdminOrderListItem = {
  reference: string
  createdAt: string
  prenom: string
  nom: string
  telephone: string
  ville: string
  /** The products alone, TTC. */
  totalTTC: number
  /** Products, delivery and timbre fiscal: the total of the invoice. */
  amountDue: number
  paymentMethod: PaymentMethod
  status: PaymentStatus
  deliveryStatus: DeliveryStatus
  estimatedDelivery: string | null
  source: OrderSource
  /** When an advisor sale was invoiced; null for web orders. */
  invoicedAt: string | null
  /** The advisor who sold it (order form) or brought the customer (link). */
  advisorId: string | null
  advisorName: string | null
  attributionSource: 'lien' | 'admin' | null
}

export type AdminOrderItem = {
  sku: string
  name: string
  quantity: number
  priceHT: number
  priceTTC: number
}

export type AdminOrderHistoryEntry = {
  id: string
  fromStatus: string | null
  toStatus: string
  changedAt: string
  changedByEmail: string | null
}

export type AdminOrderDetail = AdminOrderListItem & {
  id: string
  /** The customer account that placed it; null for guest and advisor orders. */
  userId: string | null
  email: string | null
  adresse: string
  gouvernorat: string
  /** The client's own address, typed on a shop sale (migration 0037). */
  clientAddress: string | null
  deliveryMethod: 'domicile' | 'boutique'
  notes: string | null
  subtotalHT: number
  totalTVA: number
  timbreFiscal: number
  deliveryFee: number
  /** Discount TTC already taken off totalTTC (from a devis or promo code). */
  discountTTC: number
  /** The promo code typed at checkout, if any. */
  promoCode: string | null
  /** Who installed it (always an advisor), and what it pays them. */
  installation: { installerId: string; installerName: string; fee: number; installedOn: string } | null
  // Storage path of the admin-uploaded invoice PDF, null until one is
  // uploaded. See INVOICE_BUCKET and uploadOrderInvoice() below.
  invoicePath: string | null
  items: AdminOrderItem[]
  history: AdminOrderHistoryEntry[]
}

const LIST_SELECT =
  'reference, created_at, prenom, nom, telephone, ville, total_ttc, delivery_fee, timbre_fiscal, payment_method, status, delivery_status, estimated_delivery, source, invoiced_at, advisor_id, attribution_source, advisor:advisors!orders_advisor_id_fkey ( prenom, nom )'

function mapListRow(row: any): AdminOrderListItem {
  return {
    reference: row.reference,
    createdAt: row.created_at,
    prenom: row.prenom,
    nom: row.nom,
    telephone: row.telephone,
    ville: row.ville,
    totalTTC: Number(row.total_ttc),
    amountDue: amountDue(row),
    paymentMethod: row.payment_method,
    status: row.status,
    deliveryStatus: row.delivery_status,
    estimatedDelivery: row.estimated_delivery ?? null,
    source: row.source === 'conseiller' ? 'conseiller' : 'web',
    invoicedAt: row.invoiced_at ?? null,
    advisorId: row.advisor_id ?? null,
    advisorName: row.advisor ? `${row.advisor.prenom} ${row.advisor.nom}` : null,
    attributionSource: row.attribution_source ?? null,
  }
}

/**
 * NOTE: deliberately unbounded, and that is a scaling limit to fix before
 * order volume gets real.
 *
 * A .limit() cannot just be added here: the dashboard feeds this list to
 * getDashboardStats(), which derives the status counts and this month's
 * revenue from it, so a cap would silently make those figures wrong rather
 * than merely truncating the table. Fixing this properly means moving the
 * stats to their own aggregate queries (count/sum in the database) and
 * only then paginating the table with .range(). Until that happens, every
 * status change re-runs this over the whole orders table.
 */
export async function listOrders(): Promise<AdminOrderListItem[]> {
  const supabase = createAdminClient()
  // Paged: the API returns at most 1000 rows per request and says nothing
  // when it cuts — past 1000 orders the table and the stat cards derived
  // from it would silently stop counting.
  const data = await fetchAll((from, to) =>
    supabase
      .from('orders')
      .select(`id, ${LIST_SELECT}`)
      // Advisor order forms join the delivery flow once invoiced. Before
      // that they are drafts or awaiting validation, and live on the
      // "Bons de commande" page instead (lib/conseiller/sales.ts).
      .or('source.eq.web,invoiced_at.not.is.null')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  ).catch((error: Error) => {
    throw new Error(`Impossible de charger les commandes : ${error.message}`)
  })

  return data.map(mapListRow)
}

export async function getOrderDetail(reference: string): Promise<AdminOrderDetail | undefined> {
  const supabase = createAdminClient()

  const { data: order, error } = await supabase
    .from('orders')
    .select(
      `${LIST_SELECT}, id, user_id, email, adresse, gouvernorat, delivery_method, notes, subtotal_ht, total_tva, discount_ttc, promo_code, invoice_path,
       installer_id, installation_fee, installed_on, client_adresse, client_ville, client_gouvernorat, client_code_postal, installer:advisors!orders_installer_id_fkey ( prenom, nom ),
       order_items ( sku, name, quantity, price_ht, price_ttc )`,
    )
    .eq('reference', reference)
    .maybeSingle()

  if (error) {
    throw new Error(`Impossible de charger la commande ${reference} : ${error.message}`)
  }
  if (!order) return undefined

  const { data: historyRows, error: historyError } = await supabase
    .from('order_status_history')
    .select('id, from_status, to_status, changed_by, changed_at')
    .eq('order_id', order.id)
    .order('changed_at', { ascending: false })

  if (historyError) {
    throw new Error(`Impossible de charger l'historique : ${historyError.message}`)
  }

  const changedByIds = [...new Set((historyRows ?? []).map((h) => h.changed_by).filter(Boolean))]
  let emailByUserId: Record<string, string> = {}

  if (changedByIds.length > 0) {
    const { data: admins } = await supabase
      .from('admin_users')
      .select('user_id, email')
      .in('user_id', changedByIds)
    emailByUserId = Object.fromEntries((admins ?? []).map((a) => [a.user_id, a.email]))
  }

  return {
    ...mapListRow(order),
    id: order.id,
    userId: order.user_id ?? null,
    email: order.email,
    adresse: order.adresse,
    gouvernorat: order.gouvernorat,
    clientAddress:
      [
        order.client_adresse,
        [order.client_code_postal, order.client_ville].filter(Boolean).join(' '),
        order.client_gouvernorat,
      ]
        .filter(Boolean)
        .join(', ') || null,
    deliveryMethod: order.delivery_method === 'boutique' ? 'boutique' : 'domicile',
    notes: order.notes,
    subtotalHT: Number(order.subtotal_ht),
    totalTVA: Number(order.total_tva),
    timbreFiscal: Number(order.timbre_fiscal),
    deliveryFee: Number(order.delivery_fee ?? 0),
    discountTTC: Number(order.discount_ttc ?? 0),
    promoCode: order.promo_code ?? null,
    installation: order.installer_id
      ? {
          installerId: order.installer_id,
          installerName: order.installer ? `${(order.installer as any).prenom} ${(order.installer as any).nom}` : '—',
          fee: Number(order.installation_fee),
          installedOn: order.installed_on,
        }
      : null,
    invoicePath: order.invoice_path ?? null,
    items: (order.order_items ?? []).map((item: any) => ({
      sku: item.sku,
      name: item.name,
      quantity: item.quantity,
      priceHT: Number(item.price_ht),
      priceTTC: Number(item.price_ttc),
    })),
    history: (historyRows ?? []).map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      changedAt: h.changed_at,
      changedByEmail: h.changed_by ? (emailByUserId[h.changed_by] ?? null) : null,
    })),
  }
}

export async function updateDeliveryStatus(
  reference: string,
  newStatus: DeliveryStatus,
  adminUserId: string,
): Promise<void> {
  const supabase = createAdminClient()

  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('id, delivery_status, status, source, invoiced_at, advisor_id, sale_status, payment_method')
    .eq('reference', reference)
    .maybeSingle()

  if (fetchError || !order) {
    throw new Error('Commande introuvable.')
  }

  if (order.delivery_status === newStatus) {
    return
  }

  const isAdvisorSale = order.source === 'conseiller'

  // An advisor sale is cancelled as a sale, not as a delivery: that path
  // also records the reason and, from phase 3, claws back commissions.
  if (isAdvisorSale && newStatus === 'annulee') {
    throw new Error('Annulez cette vente depuis son bon de commande.')
  }
  if (isAdvisorSale && !order.invoiced_at) {
    throw new Error("Ce bon de commande n'est pas encore facturé.")
  }
  // A cancelled sale is over: delivering it would take stock for a sale
  // that no longer exists.
  if (isAdvisorSale && order.sale_status === 'annule') {
    throw new Error('Cette vente est annulée : sa livraison ne peut plus être modifiée.')
  }

  // A précommande leaves only once it is fully paid.
  if (
    order.payment_method === 'precommande' &&
    order.status !== 'payee' &&
    (newStatus === 'en_cours_de_livraison' || newStatus === 'livree')
  ) {
    throw new Error('Précommande pas encore payée en totalité : elle ne peut pas encore être livrée.')
  }

  // A machine tracked by serial can't leave without its serial: that is
  // what the invoice prints and what the warranty follows.
  if (newStatus === 'livree') {
    const missing = await missingSerials(order.id)
    if (missing.length > 0) {
      throw new Error(`Attribuez d'abord les numéros de série : ${missing.join(', ')}.`)
    }
  }

  // No invoice requirement here on purpose. The admin uploads the PDF
  // whenever it suits them — before or after delivery — and marking an
  // order delivered is never blocked by its absence.
  //
  // What the customer sees is gated separately, and still is: the download
  // button and the facture route both require delivery_status = 'livree'
  // AND an invoice_path (see app/compte/commandes/[reference]/). So an
  // invoice uploaded early stays invisible until the order is delivered,
  // and one uploaded late appears the moment it lands.

  // Delivery no longer implies payment: a delivered web order stays
  // unpaid until the admin confirms the money came in (updatePaymentStatus
  // below), and that is what releases an advisor's commission. The only
  // link left is cancellation — a cancelled order will never be paid, and
  // un-cancelling it puts it back to unpaid.
  //
  // Advisor sales are paid by instalments recorded one by one
  // (lib/conseiller/sales.ts), the only writer of their payment status.
  // Delivery leaves it alone.
  const paymentUpdate =
    newStatus === 'annulee'
      ? { status: 'annulee', paid_at: null }
      : order.delivery_status === 'annulee'
        ? { status: 'en_attente', paid_at: null }
        : {}

  const { error: updateError } = await supabase
    .from('orders')
    .update(
      isAdvisorSale
        ? { delivery_status: newStatus }
        : { delivery_status: newStatus, ...paymentUpdate },
    )
    .eq('id', order.id)

  if (updateError) {
    throw new Error(`Impossible de mettre à jour le statut : ${updateError.message}`)
  }

  const { error: historyError } = await supabase.from('order_status_history').insert({
    order_id: order.id,
    from_status: order.delivery_status,
    to_status: newStatus,
    changed_by: adminUserId,
  })

  if (historyError) {
    throw new Error(`Impossible d'enregistrer l'historique : ${historyError.message}`)
  }

  // Stock leaves the shop when the order is handed over, so the deduction
  // happens on the transition INTO 'livree' and only from a status that
  // was not already 'livree'. The early return above guarantees that:
  // re-selecting the same status never reaches here, so an admin toggling
  // the dropdown cannot deduct twice for one order.
  // Products tracked by serial are recounted by the database from their
  // units, so this decrement leaves them as they are.
  if (newStatus === 'livree') {
    await decrementStockForOrder(order.id)
  }
  if (newStatus === 'annulee') {
    await releaseOrderUnits(order.id)
  }

  // Cancelling a paid web order takes back the advisor's commission, and
  // cancelling (or restoring) any order its installer's pay.
  const cancellationChanged = newStatus === 'annulee' || order.delivery_status === 'annulee'
  if (!isAdvisorSale && (order.advisor_id || cancellationChanged)) {
    await reconcileSaleCommission(order.id, adminUserId)
  }
}

/**
 * Marks a web order paid or unpaid, by hand. Paid is what earns the
 * advisor behind an affiliated order their commission (dated by paid_at);
 * going back to unpaid takes it back.
 *
 * Advisor sales are refused: their payment status is derived from the
 * instalment schedule on the order form.
 */
export async function updatePaymentStatus(
  reference: string,
  paid: boolean,
  adminUserId: string,
): Promise<void> {
  const supabase = createAdminClient()

  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('id, status, delivery_status, source, advisor_id, payment_method')
    .eq('reference', reference)
    .maybeSingle()

  if (fetchError || !order) {
    throw new Error('Commande introuvable.')
  }
  if (order.source === 'conseiller') {
    throw new Error("Le paiement d'une vente conseiller se gère depuis l'échéancier du bon de commande.")
  }
  if (order.delivery_status === 'annulee') {
    throw new Error('Cette commande est annulée.')
  }
  if (order.payment_method === 'precommande' || order.payment_method === 'facilite') {
    throw new Error('Le paiement de cette commande suit les versements enregistrés.')
  }

  const newStatus: PaymentStatus = paid ? 'payee' : 'en_attente'
  if (order.status === newStatus) {
    return
  }

  const { error: updateError } = await supabase
    .from('orders')
    .update({ status: newStatus, paid_at: paid ? new Date().toISOString() : null })
    .eq('id', order.id)

  if (updateError) {
    throw new Error(`Impossible de mettre à jour le paiement : ${updateError.message}`)
  }

  const { error: historyError } = await supabase.from('order_status_history').insert({
    order_id: order.id,
    from_status: `${PAYMENT_EVENT}:${order.status}`,
    to_status: `${PAYMENT_EVENT}:${newStatus}`,
    changed_by: adminUserId,
  })

  if (historyError) {
    throw new Error(`Impossible d'enregistrer l'historique : ${historyError.message}`)
  }

  if (order.advisor_id) {
    await reconcileSaleCommission(order.id, adminUserId)
  }
}

/**
 * Takes each line's quantity off the corresponding product's stock.
 *
 * Deliberately does NOT throw on failure. The order has already been
 * marked delivered and that is the fact of record; refusing the whole
 * operation because a stock row would go negative would leave the admin
 * unable to close out a real delivery. A shortfall is clamped at zero and
 * the discrepancy is visible in the admin, which is the right place to
 * resolve it.
 */
async function decrementStockForOrder(orderId: string): Promise<void> {
  const supabase = createAdminClient()

  const { data: items, error: itemsError } = await supabase
    .from('order_items')
    .select('sku, quantity')
    .eq('order_id', orderId)

  if (itemsError || !items?.length) return

  // One query for every SKU on the order instead of one per line, then the
  // updates issued together. This was two serial round-trips per item, so
  // marking a multi-line order delivered stalled the admin for as long as
  // the order was big.
  const { data: products } = await supabase
    .from('products')
    .select('id, sku, stock_quantity')
    .in(
      'sku',
      items.map((item) => item.sku),
    )

  const productBySku = new Map((products ?? []).map((product) => [product.sku, product]))

  const updates = items.flatMap((item) => {
    // The SKU may no longer exist — order_items snapshot the sku at
    // purchase time precisely so history survives a product being removed.
    const product = productBySku.get(item.sku)
    if (!product) return []

    const next = Math.max(0, (product.stock_quantity ?? 0) - item.quantity)
    return [supabase.from('products').update({ stock_quantity: next }).eq('id', product.id)]
  })

  await Promise.all(updates)
}

/**
 * Sets (or clears) the free-text delivery estimate on an order.
 *
 * Mirrors updateDeliveryStatus above: service-role client only — `orders`
 * has no anon policies by design — and takes the acting admin's id so the
 * change is attributable, recorded in order_status_history with the
 * ESTIMATED_DELIVERY_EVENT marker rather than a delivery_status value, so
 * the timeline can tell the two kinds of entry apart.
 *
 * An empty or whitespace-only value clears the column back to null rather
 * than storing '', so "unset" has exactly one representation in the DB.
 */
export async function updateEstimatedDelivery(
  reference: string,
  estimatedDelivery: string,
  adminUserId: string,
): Promise<void> {
  const supabase = createAdminClient()

  const trimmed = estimatedDelivery.trim()
  const value = trimmed === '' ? null : trimmed

  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('id, estimated_delivery')
    .eq('reference', reference)
    .maybeSingle()

  if (fetchError || !order) {
    throw new Error('Commande introuvable.')
  }

  if ((order.estimated_delivery ?? null) === value) {
    return
  }

  const { error: updateError } = await supabase
    .from('orders')
    .update({ estimated_delivery: value })
    .eq('id', order.id)

  if (updateError) {
    throw new Error(`Impossible de mettre à jour le délai estimé : ${updateError.message}`)
  }

  const { error: historyError } = await supabase.from('order_status_history').insert({
    order_id: order.id,
    from_status: order.estimated_delivery
      ? `${ESTIMATED_DELIVERY_EVENT}:${order.estimated_delivery}`
      : null,
    to_status: value ? `${ESTIMATED_DELIVERY_EVENT}:${value}` : ESTIMATED_DELIVERY_EVENT,
    changed_by: adminUserId,
  })

  if (historyError) {
    throw new Error(`Impossible d'enregistrer l'historique : ${historyError.message}`)
  }
}

/**
 * Uploads (or replaces) the invoice PDF for one order into the private
 * order-invoices bucket, and records its path on the order row. One file
 * per order — reusing the reference as the object path means a re-upload
 * naturally overwrites the previous file (upsert: true) instead of
 * leaving orphaned objects behind.
 */
export async function uploadOrderInvoice(reference: string, file: File): Promise<void> {
  const supabase = createAdminClient()

  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('id')
    .eq('reference', reference)
    .maybeSingle()

  if (fetchError || !order) {
    throw new Error('Commande introuvable.')
  }

  const path = `${reference}.pdf`

  const { error: uploadError } = await supabase.storage.from(INVOICE_BUCKET).upload(path, file, {
    contentType: 'application/pdf',
    upsert: true,
  })

  if (uploadError) {
    throw new Error(`Échec de l'envoi de la facture : ${uploadError.message}`)
  }

  const { error: updateError } = await supabase
    .from('orders')
    .update({ invoice_path: path })
    .eq('id', order.id)

  if (updateError) {
    throw new Error(`Impossible d'enregistrer la facture : ${updateError.message}`)
  }
}
