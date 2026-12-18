import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, FileText } from 'lucide-react'
import { requireCustomer } from '@/lib/compte/guard'
import { getCustomerOrder } from '@/lib/compte/orders'
import { paymentSummaryForReference } from '@/lib/admin/payments'
import { PAYMENT_KIND_LABELS } from '@/lib/admin/payment-format'
import { effectsForReference } from '@/lib/admin/effects'
import { warrantiesForReference } from '@/lib/admin/warranty'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { EffectStatusBadge, formatDay } from '@/components/admin/effect-badge'
import { DeliveryStatusBadge, PaymentStatusBadge, paymentMethodLabel } from '@/components/admin/badges'
import { formatPrice, formatPriceHT } from '@/lib/product-format'
import { formatEstimatedDelivery } from '@/lib/admin/order-format'
import { invoiceForReference } from '@/lib/invoice/store'

export async function generateMetadata({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params
  return { title: `Commande ${reference} — INOCASA`, robots: { index: false, follow: false } }
}

const dateTimeFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export default async function CompteCommandePage({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  const { reference } = await params

  // Both start together rather than the read waiting on the guard: they
  // are two network calls, and serialising them doubled this page's
  // time-to-first-byte. Safe because getCustomerOrder reads through the
  // customer's own session, so RLS scopes it — a sessionless request gets
  // nothing back — and requireCustomer still redirects before any render.
  const customerPromise = requireCustomer(`/compte/commandes/${reference}`)
  const orderPromise = getCustomerOrder(reference)
  orderPromise.catch(() => {})

  await customerPromise

  // RLS filters out orders belonging to anyone else, so "not yours" and
  // "doesn't exist" arrive here identically — and both render a 404, which
  // is what stops this page from confirming that a stranger's reference is
  // real.
  const order = await orderPromise

  if (!order) {
    notFound()
  }

  // Only now, with the order known to be theirs: the generated invoice
  // is read with the service role.
  // Précommande: the payments made so far, each with its receipt. Read
  // with the service role, which is safe once getCustomerOrder() above has
  // proved the order is theirs.
  const paidOverTime = order.paymentMethod === 'precommande' || order.paymentMethod === 'facilite'
  const payments = paidOverTime ? await paymentSummaryForReference(order.reference) : null
  const effects = order.paymentMethod === 'facilite' ? await effectsForReference(order.reference) : []
  const warranties = await warrantiesForReference(order.reference)
  const hasInvoice = order.invoicePath !== null || (await invoiceForReference(order.reference)) !== null

  return (
    <div className="compte-page">
      <Link href="/compte" className="back-link">
        <ArrowLeft size={16} /> Retour à mon compte
      </Link>

      <div className="compte-detail-heading">
        <div>
          <h1>{order.reference}</h1>
          <p className="compte-email">
            Passée le {dateTimeFormatter.format(new Date(order.createdAt))}
          </p>
        </div>
        <div className="compte-detail-actions">
          <DeliveryStatusBadge status={order.deliveryStatus} />
          <Link href={`/compte/reclamations/nouvelle?commande=${order.reference}`} className="outline-button">
            Signaler un problème
          </Link>
        </div>
      </div>

      <div className="compte-detail-grid">
        <section className="compte-card">
          <h2>Articles</h2>
          <table className="compte-table">
            <thead>
              <tr>
                <th>Produit</th>
                <th>Qté</th>
                <th>Prix HT</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.sku}>
                  <td>
                    <strong>{item.name}</strong>
                    <small>Réf. {item.sku}</small>
                  </td>
                  <td>{item.quantity}</td>
                  <td>{formatPriceHT(item.priceHT)}</td>
                  <td>{formatPriceHT(item.priceHT * item.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="compte-totals">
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
              <span>TVA 19%</span>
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
            <div className="compte-totals-final">
              <span>Total TTC à payer</span>
              <strong>{formatPrice(order.totalTTC + order.timbreFiscal + order.deliveryFee)}</strong>
            </div>
          </div>
        </section>

        <aside className="compte-card">
          <h2>Livraison</h2>
          <dl className="compte-def-list">
            <div>
              <dt>Statut</dt>
              <dd>
                <DeliveryStatusBadge status={order.deliveryStatus} />
                {/* Sits with the status it depends on: the invoice only
                    exists once the admin has generated or uploaded one
                    for a delivered order. The route re-checks that server-side — hiding
                    the button is a courtesy, not the rule. */}
                {order.deliveryStatus === 'livree' && hasInvoice ? (
                  <a
                    className="primary-button full center compte-invoice-button"
                    href={`/compte/commandes/${order.reference}/facture`}
                  >
                    <FileText size={16} /> Télécharger la facture
                  </a>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>
                {order.deliveryMethod === 'boutique'
                  ? 'Récupération en boutique'
                  : 'Livraison à domicile'}
              </dd>
            </div>
            <div>
              <dt>Délai estimé</dt>
              <dd>{formatEstimatedDelivery(order.estimatedDelivery) ?? 'À confirmer'}</dd>
            </div>
            <div>
              <dt>{order.deliveryMethod === 'boutique' ? 'Adresse de retrait' : 'Adresse'}</dt>
              <dd>
                {order.prenom} {order.nom}
                <br />
                {order.adresse}
                <br />
                {order.ville}, {order.gouvernorat}
                <br />
                {order.telephone}
              </dd>
            </div>
          </dl>


          {warranties.length > 0 ? (
            <>
              <h2 className="compte-card-subheading">Garantie</h2>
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

          <h2 className="compte-card-subheading">Paiement</h2>
          <dl className="compte-def-list">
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
          {payments ? (
            <div className="compte-payments">
              <dl className="compte-def-list">
                <div>
                  <dt>Versé</dt>
                  <dd>{formatPrice(payments.paid)}</dd>
                </div>
                <div>
                  <dt>Reste à payer</dt>
                  <dd>
                    <strong>{formatPrice(payments.remaining)}</strong>
                  </dd>
                </div>
              </dl>
              {payments.payments.filter((payment) => !payment.cancelledAt).length > 0 ? (
                <ul>
                  {payments.payments
                    .filter((payment) => !payment.cancelledAt)
                    .map((payment) => (
                      <li key={payment.id}>
                        <span>
                          {new Intl.DateTimeFormat('fr-TN', { timeZone: 'UTC' }).format(new Date(`${payment.paidOn}T00:00:00Z`))}
                          {' · '}
                          {PAYMENT_KIND_LABELS[payment.method]} · {formatPrice(payment.amount)}
                        </span>
                        <a href={`/compte/commandes/${order.reference}/paiements/${payment.id}`}>Reçu {payment.receiptNumber}</a>
                      </li>
                    ))}
                </ul>
              ) : null}
              {effects.length > 0 ? (
                <>
                  <h3 className="compte-effects-title">Vos effets</h3>
                  <ul className="compte-effects">
                    {effects.map((effect) => (
                      <li key={effect.id}>
                        <span>
                          {formatDay(effect.dueDate)} · N° {effect.effectNumber} · {formatPrice(effect.amount)}
                        </span>
                        <EffectStatusBadge effect={effect} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              <p className="compte-muted">
                {payments.remaining <= 0
                  ? 'Commande réglée en totalité.'
                  : order.paymentMethod === 'facilite'
                    ? 'Chaque effet est encaissé à son échéance ; un reçu est établi pour chacun.'
                    : 'Votre commande vous sera remise, avec sa facture, une fois le montant réglé en totalité.'}
              </p>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
