import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Download, FileText, Phone, UserRound } from 'lucide-react'
import { getOrderDetail } from '@/lib/admin/orders'
import { clientIdForOrder } from '@/lib/admin/clients'
import { PaymentStatusBadge, paymentMethodLabel } from '@/components/admin/badges'
import { DeliveryStatusControl } from '@/components/admin/delivery-status-control'
import { PaymentStatusControl } from '@/components/admin/payment-status-control'
import { EstimatedDeliveryControl } from '@/components/admin/estimated-delivery-control'
import { InvoiceUploadControl } from '@/components/admin/invoice-upload-control'
import { OrderAdvisorControl } from '@/components/admin/order-advisor-control'
import { listAdvisors } from '@/lib/conseiller/network'
import { availableUnits, orderSerialLines } from '@/lib/admin/units'
import { OrderSerials, type OrderSerialsLine } from '@/components/admin/order-serials'
import { InvoiceGenerator } from '@/components/admin/invoice-generator'
import { InstallationControl } from '@/components/admin/installation-control'
import { OrderPayments } from '@/components/admin/order-payments'
import { paymentSummary } from '@/lib/admin/payments'
import { listOrderEffects } from '@/lib/admin/effects'
import { OrderEffects } from '@/components/admin/order-effects'
import { openCasesByUnit } from '@/lib/sav/store'
import { orderWarranties } from '@/lib/admin/warranty'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { todayInTunis } from '@/lib/conseiller/sales'
import { invoiceDraft, orderInvoice } from '@/lib/invoice/store'
import {
  parseEstimatedDeliveryEvent,
  parsePaymentEvent,
  formatEstimatedDelivery,
} from '@/lib/admin/order-format'
import { formatPrice, formatPriceHT } from '@/lib/product-format'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'

export async function generateMetadata({ params }: { params: Promise<{ reference: string }> }) {
  await requireStaffPage('commandes')
  const { reference } = await params
  return { title: reference }
}

const dateTimeFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const HISTORY_LABELS: Record<string, string> = {
  en_preparation: 'En préparation',
  en_cours_de_livraison: 'En cours de livraison',
  livree: 'Livrée',
  annulee: 'Annulée',
}

/**
 * The history table carries two kinds of row: delivery_status transitions
 * and delivery-estimate changes (tagged with ESTIMATED_DELIVERY_EVENT).
 * Estimates are free text, so they never match HISTORY_LABELS — read them
 * back through the parser instead of showing the raw stored string.
 */
function historyLabel(fromStatus: string | null, toStatus: string): string {
  const toEstimate = parseEstimatedDeliveryEvent(toStatus)
  if (toEstimate !== null) {
    return toEstimate === ''
      ? 'Délai estimé retiré'
      : `Délai estimé : ${toEstimate}`
  }

  const toPayment = parsePaymentEvent(toStatus)
  if (toPayment !== null) {
    return toPayment === 'payee' ? 'Paiement : Payée' : 'Paiement : Non payée'
  }

  const to = HISTORY_LABELS[toStatus] ?? toStatus
  if (!fromStatus) return to
  return `${HISTORY_LABELS[fromStatus] ?? fromStatus} → ${to}`
}

export default async function LivraisonDetailPage({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  const staff = await requireStaffPage('commandes')
  const canWrite = can(staff, 'commandes', 'write')
  const { reference } = await params
  const order = await getOrderDetail(reference)

  if (!order) {
    notFound()
  }

  // Any advisor can install any order; only web orders can be
  // (re)attributed, as an order form belongs to the advisor who wrote it.
  const advisors = (await listAdvisors()).map((advisor) => ({
    id: advisor.id,
    name: `${advisor.prenom} ${advisor.nom}`,
    suspended: advisor.status === 'suspendu',
  }))

  // Machines tracked by serial on this order, with what's left on the shelf.
  const serialLines = await orderSerialLines(order.id)
  const shelf = await availableUnits(serialLines.map((line) => line.sku))
  const inRepair = await openCasesByUnit(serialLines.flatMap((line) => line.units.map((unit) => unit.id)))
  const serials: OrderSerialsLine[] = serialLines.map((line) => ({
    sku: line.sku,
    name: line.name,
    quantity: line.quantity,
    units: line.units.map((unit) => ({
      id: unit.id,
      serialNumber: unit.serialNumber,
      sav: inRepair.get(unit.id) ?? null,
    })),
    available: (shelf.get(line.sku) ?? []).map((unit) => ({ id: unit.id, serialNumber: unit.serialNumber })),
  }))

  const [issuedInvoice, draft, payments] = await Promise.all([
    orderInvoice(order.id),
    invoiceDraft(order.reference),
    paymentSummary(order.id),
  ])
  // A précommande is paid by recorded payments, never switched by hand.
  const isPrecommande = order.paymentMethod === 'precommande'
  const isFacilite = order.paymentMethod === 'facilite'
  const effects = isFacilite ? await listOrderEffects(order.id) : []
  // Machines sold on this order, each under warranty from the sale date.
  const warranties = await orderWarranties(order.id)

  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <Link href="/admin-r" className="back-link">
        <ArrowLeft size={16} /> Retour aux commandes
      </Link>

      {order.source === 'conseiller' ? (
        <Link href={`/admin-r/bons-de-commande/${order.reference}`} className="back-link">
          <FileText size={16} /> Vente conseiller : voir le bon de commande et l&apos;échéancier
        </Link>
      ) : null}

      <div className="admin-detail-heading">
        <h1>{order.reference}</h1>
        <div className="admin-detail-controls">
          <DeliveryStatusControl reference={order.reference} currentStatus={order.deliveryStatus} />
          {order.source === 'web' && !isPrecommande && !isFacilite ? (
            <PaymentStatusControl reference={order.reference} currentStatus={order.status} />
          ) : null}
          <EstimatedDeliveryControl
            reference={order.reference}
            currentValue={order.estimatedDelivery}
          />
        </div>
      </div>

      <div className="admin-detail-grid">
        <div className="admin-detail-main">
          <section className="admin-card">
            <h2>Client</h2>
            <dl className="admin-def-list">
              <div>
                <dt>Nom</dt>
                <dd>
                  {order.prenom} {order.nom}
                </dd>
              </div>
              <div>
                <dt>Téléphone</dt>
                <dd>
                  <a href={`tel:${order.telephone}`}>{order.telephone}</a>
                </dd>
              </div>
              {order.email ? (
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${order.email}`}>{order.email}</a>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Mode de livraison</dt>
                <dd>
                  {order.deliveryMethod === 'boutique'
                    ? 'Récupération en boutique'
                    : 'Livraison à domicile'}
                </dd>
              </div>
              <div>
                <dt>{order.deliveryMethod === 'boutique' ? 'Adresse de retrait' : 'Adresse'}</dt>
                <dd>
                  {[order.adresse, order.ville, order.gouvernorat].filter(Boolean).join(', ')}
                </dd>
              </div>
              {order.clientAddress ? (
                <div>
                  <dt>Adresse du client</dt>
                  <dd>{order.clientAddress}</dd>
                </div>
              ) : null}
              {order.notes ? (
                <div>
                  <dt>Notes</dt>
                  <dd>{order.notes}</dd>
                </div>
              ) : null}
              <div>
                <dt>Passée le</dt>
                <dd>{dateTimeFormatter.format(new Date(order.createdAt))}</dd>
              </div>
              <div>
                <dt>Délai estimé</dt>
                <dd>{formatEstimatedDelivery(order.estimatedDelivery) ?? '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="admin-card">
            <h2>Articles</h2>
            <div className="admin-table-scroll">
              <table className="admin-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Réf.</th>
                  <th>Qté</th>
                  <th>Prix HT</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.sku}>
                    <td>{item.name}</td>
                    <td>{item.sku}</td>
                    <td>{item.quantity}</td>
                    <td>{formatPriceHT(item.priceHT)}</td>
                    <td>{formatPriceHT(item.priceHT * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>

            <div className="admin-totals">
              {order.discountTTC > 0 ? (
                <div>
                  <span>{order.promoCode ? `Code promo ${order.promoCode}` : 'Remise TTC'}</span>
                  <strong>- {formatPrice(order.discountTTC)}</strong>
                </div>
              ) : null}
              <div>
                <span>Sous-total HT</span>
                <strong>{formatPriceHT(order.subtotalHT)}</strong>
              </div>
              <div>
                <span>TVA</span>
                <strong>{formatPrice(order.totalTVA)}</strong>
              </div>
              <div>
                <span>Total</span>
                <strong>{formatPrice(order.totalTTC)}</strong>
              </div>
              {order.deliveryFee > 0 ? (
              <div>
                <span>Frais de livraison</span>
                <strong>{formatPrice(order.deliveryFee)}</strong>
              </div>
            ) : null}
            {order.timbreFiscal > 0 ? (
                <div>
                  <span>Timbre fiscal</span>
                  <strong>{formatPrice(order.timbreFiscal)}</strong>
                </div>
              ) : null}
              <div className="admin-totals-final">
                <span>Total TTC à payer</span>
                <strong>{formatPrice(order.totalTTC + order.timbreFiscal + order.deliveryFee)}</strong>
              </div>
            </div>
          </section>

          {serials.length > 0 ? (
            <OrderSerials
              reference={order.reference}
              lines={serials}
              canOpenSav={can(staff, 'reclamations', 'write')}
              locked={order.deliveryStatus === 'annulee'}
            />
          ) : null}

          <section className="admin-card">
            <h2>Historique des statuts</h2>
            {order.history.length === 0 ? (
              <p className="admin-empty">Aucun changement de statut enregistré.</p>
            ) : (
              <ul className="admin-timeline">
                {order.history.map((entry) => (
                  <li key={entry.id}>
                    <div className="admin-timeline-dot" />
                    <div>
                      <strong>{historyLabel(entry.fromStatus, entry.toStatus)}</strong>
                      <span>
                        {dateTimeFormatter.format(new Date(entry.changedAt))}
                        {entry.changedByEmail ? ` · ${entry.changedByEmail}` : ''}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="admin-card admin-detail-side">
          <h2>Facture</h2>
          <InvoiceGenerator
            reference={order.reference}
            issued={
              issuedInvoice
                ? {
                    number: issuedInvoice.number,
                    issuedAt: issuedInvoice.issuedAt,
                    totalTTC: issuedInvoice.document.totals.totalTTC,
                  }
                : null
            }
            lines={draft.lines}
            deliveryTTC={draft.deliveryTTC}
            defaultDiscountTTC={draft.discountTTC}
            orderTotal={draft.orderTotal}
            blocked={draft.blocked}
          />

          <h3 className="invoice-upload-heading">Ou uploader un PDF</h3>
          <InvoiceUploadControl
            reference={order.reference}
            hasInvoice={order.invoicePath !== null}
            isDelivered={order.deliveryStatus === 'livree'}
          />

          {warranties.length > 0 ? (
            <>
              <h2>Garantie</h2>
              <ul className="warranty-list">
                {warranties.map((warranty) => (
                  <li key={warranty.unitId}>
                    <span>
                      <strong>{warranty.serialNumber}</strong> · {warrantyLine(warranty)}
                    </span>
                    <WarrantyBadge warranty={warranty} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <h2>Installation</h2>
          <InstallationControl
            reference={order.reference}
            installation={order.installation}
            advisors={advisors}
            today={todayInTunis()}
            locked={order.deliveryStatus === 'annulee'}
          />

          {isFacilite ? (
            <>
              <h2>Effets (kimbiala)</h2>
              <OrderEffects
                reference={order.reference}
                effects={effects}
                today={todayInTunis()}
                locked={order.deliveryStatus === 'annulee'}
              />
            </>
          ) : null}

          {isPrecommande || isFacilite || payments.payments.length > 0 ? (
            <>
              <h2>Versements</h2>
              <OrderPayments
                reference={order.reference}
                summary={payments}
                today={todayInTunis()}
                locked={order.deliveryStatus === 'annulee'}
                invoiced={issuedInvoice !== null && !isFacilite}
                manual={!isFacilite}
              />
            </>
          ) : null}

          <h2>Paiement</h2>
          <dl className="admin-def-list">
            <div>
              <dt>Mode</dt>
              <dd>{paymentMethodLabel(order.paymentMethod)}</dd>
            </div>
            <div>
              <dt>Statut</dt>
              <dd>
                <PaymentStatusBadge status={order.status} />
              </dd>
            </div>
          </dl>
          {order.source === 'web' ? (
            <>
              <h2>Parrainage</h2>
              <OrderAdvisorControl
                reference={order.reference}
                advisorId={order.advisorId}
                source={order.attributionSource}
                advisors={advisors}
              />
            </>
          ) : null}
          <Link
            href={`/admin-r/clientele/${clientIdForOrder(order)}`}
            className="outline-button full center client-link-button"
          >
            <UserRound size={16} /> Client
          </Link>
          <a
            href={`/admin-r/livraisons/${order.reference}/recu`}
            className="outline-button full center client-receipt-button"
            download
          >
            <Download size={16} /> Télécharger le reçu
          </a>
          <a href={`tel:${order.telephone}`} className="outline-button full center">
            <Phone size={16} /> Appeler le client
          </a>
        </aside>
      </div>
      </WriteArea>
    </div>
  )
}
