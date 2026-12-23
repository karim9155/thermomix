import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Download, FileSignature, Mail, Phone, ShoppingBag } from 'lucide-react'
import { getShopClient } from '@/lib/admin/clients'
import { listAdvisors } from '@/lib/conseiller/network'
import { SEXE_LABELS } from '@/lib/conseiller/format'
import { DeliveryStatusBadge, PaymentStatusBadge } from '@/components/admin/badges'
import { ClientAdvisorControl } from '@/components/admin/client-advisor-control'
import { formatPrice } from '@/lib/product-format'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Client' }

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ vente?: string }>
}) {
  const staff = await requireStaffPage('clients')
  const canWrite = can(staff, 'clients', 'write')
  const [{ id }, { vente }] = await Promise.all([params, searchParams])
  const [client, advisors] = await Promise.all([getShopClient(decodeURIComponent(id)), listAdvisors()])

  if (!client) notFound()
  if ('redirectTo' in client) {
    redirect(`/admin-r/clientele/${client.redirectTo}${vente ? `?vente=${encodeURIComponent(vente)}` : ''}`)
  }

  const { stats, advisorRecord, attribution } = client
  const advisorChoices = advisors.map((advisor) => ({
    id: advisor.id,
    name: `${advisor.prenom} ${advisor.nom}`,
    suspended: advisor.status === 'suspendu',
  }))
  // Where the advisor link comes from, in words.
  const advisorOrigin = advisorRecord
    ? `Client enregistré par son conseiller le ${dateFormatter.format(new Date(advisorRecord.createdAt))}`
    : attribution
      ? attribution.source === 'lien'
        ? `Arrivé par le lien ou le code du conseiller le ${dateFormatter.format(new Date(attribution.since))}`
        : `Attribué par l'administration le ${dateFormatter.format(new Date(attribution.since))}`
      : 'D’après sa dernière commande'
  // Only announce a sale that really is this client's.
  const newSale = vente ? client.orders.find((order) => order.reference === vente) : undefined

  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <Link href="/admin-r/clientele" className="back-link">
        <ArrowLeft size={16} /> Retour aux clients
      </Link>

      {newSale ? (
        <div className="client-sale-banner" role="status">
          <span>
            <CheckCircle2 size={16} aria-hidden /> Vente <strong>{newSale.reference}</strong> enregistrée
            ({formatPrice(newSale.amount)}).
          </span>
          <a href={`/admin-r/livraisons/${newSale.reference}/recu`} className="primary-button" download>
            <Download size={16} /> Télécharger le reçu
          </a>
        </div>
      ) : null}

      <div className="admin-detail-heading">
        <h1>
          {client.name}
          {client.hasAccount ? (
            <span className="admin-badge badge-green order-source-tag">Compte client</span>
          ) : null}
          {client.isProspect ? (
            <span className="admin-badge badge-gray order-source-tag">Prospect</span>
          ) : null}
        </h1>
        <div className="client-heading-actions">
          {can(staff, 'devis', 'write') ? (
            <Link href={`/admin-r/devis/nouveau?client=${client.id}`} className="outline-button">
              <FileSignature size={16} /> Nouveau devis
            </Link>
          ) : null}
          {can(staff, 'commandes', 'write') ? (
            <Link
              href={`/admin-r/clientele/nouvelle-vente?client=${client.id}`}
              className="primary-button"
            >
              <ShoppingBag size={16} /> Nouvelle vente
            </Link>
          ) : null}
        </div>
      </div>

      <div className="admin-stat-grid client-stat-grid">
        <div className="admin-stat-card">
          <span>Commandes</span>
          <strong>{stats.orderCount}</strong>
        </div>
        <div className="admin-stat-card">
          <span>Total dépensé</span>
          <strong>{formatPrice(stats.totalSpent)}</strong>
        </div>
        <div className="admin-stat-card">
          <span>Montant payé</span>
          <strong>{formatPrice(stats.amountPaid)}</strong>
        </div>
        <div className="admin-stat-card">
          <span>Panier moyen</span>
          <strong>{formatPrice(stats.averageOrder)}</strong>
        </div>
      </div>

      <div className="admin-detail-grid">
        <div className="admin-detail-main">
          <section className="admin-card">
            <h2>Historique d&apos;achats</h2>
            {client.orders.length === 0 ? (
              <p className="admin-empty">Aucune commande pour ce client.</p>
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Référence</th>
                      <th>Date</th>
                      <th>Articles</th>
                      <th>Montant</th>
                      <th>Paiement</th>
                      <th>Livraison</th>
                      <th>Reçu</th>
                    </tr>
                  </thead>
                  <PagedBody>
                    {client.orders.map((order) => (
                      <tr key={order.id} className={order.cancelled ? 'admin-row-muted' : undefined}>
                        <td>
                          <Link
                            href={`/admin-r/livraisons/${order.reference}`}
                            className="admin-table-link"
                          >
                            {order.reference}
                          </Link>
                        </td>
                        <td>{dateFormatter.format(new Date(order.createdAt))}</td>
                        <td>
                          <ul className="client-order-items">
                            {order.items.map((item) => (
                              <li key={item.sku}>
                                {item.quantity} × {item.name}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td>{formatPrice(order.amount)}</td>
                        <td>
                          <PaymentStatusBadge status={order.status} />
                        </td>
                        <td>
                          <DeliveryStatusBadge status={order.deliveryStatus} />
                        </td>
                        <td>
                          <a
                            href={`/admin-r/livraisons/${order.reference}/recu`}
                            className="admin-table-link"
                            download
                            aria-label={`Télécharger le reçu ${order.reference}`}
                          >
                            <Download size={15} /> PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </PagedBody>
                </table>
              </div>
            )}
          </section>

          <section className="admin-card">
            <h2>Produits achetés</h2>
            {client.products.length === 0 ? (
              <p className="admin-empty">Aucun produit acheté.</p>
            ) : (
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Réf.</th>
                      <th>Quantité</th>
                      <th>Montant</th>
                    </tr>
                  </thead>
                  <PagedBody>
                    {client.products.map((product) => (
                      <tr key={product.sku}>
                        <td>{product.name}</td>
                        <td>{product.sku}</td>
                        <td>{product.quantity}</td>
                        <td>{formatPrice(product.amount)}</td>
                      </tr>
                    ))}
                  </PagedBody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="admin-detail-side">
          <section className="admin-card">
            <h2>Conseiller</h2>
            {client.advisor ? (
              <>
                <p className="client-advisor-name">{client.advisor.name}</p>
                {advisorOrigin ? <p className="admin-muted advisor-help">{advisorOrigin}</p> : null}
                {/* Nothing to hand over when the advisor is only known from an
                    order: that one is changed on the order itself. */}
                {advisorRecord || attribution ? (
                  <ClientAdvisorControl
                    clientId={client.id}
                    clientName={client.name}
                    currentAdvisorId={client.advisor.id}
                    advisors={advisorChoices}
                  />
                ) : null}
              </>
            ) : (
              <p className="admin-muted">Client d&apos;InoCasa — aucun conseiller.</p>
            )}
          </section>

          <section className="admin-card">
          <h2>Coordonnées</h2>
          <dl className="admin-def-list">
            <div>
              <dt>Téléphone{client.telephones.length > 1 ? 's' : ''}</dt>
              <dd>
                {client.telephones.length === 0
                  ? '—'
                  : client.telephones.map((phone) => (
                      <div key={phone}>
                        <a href={`tel:${phone}`}>{phone}</a>
                      </div>
                    ))}
              </dd>
            </div>
            <div>
              <dt>Email{client.emails.length > 1 ? 's' : ''}</dt>
              <dd>
                {client.emails.length === 0
                  ? '—'
                  : client.emails.map((email) => (
                      <div key={email}>
                        <a href={`mailto:${email}`}>{email}</a>
                      </div>
                    ))}
              </dd>
            </div>
            <div>
              <dt>Adresse</dt>
              <dd>{client.adresse || '—'}</dd>
            </div>
            <div>
              <dt>CIN / MF</dt>
              <dd>{client.cinMf || '—'}</dd>
            </div>
            {advisorRecord && (advisorRecord.age || advisorRecord.sexe) ? (
              <div>
                <dt>Profil</dt>
                <dd>
                  {[
                    advisorRecord.age ? `${advisorRecord.age} ans` : null,
                    advisorRecord.sexe ? SEXE_LABELS[advisorRecord.sexe] : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </dd>
              </div>
            ) : null}
            {advisorRecord?.notes ? (
              <div>
                <dt>Notes du conseiller</dt>
                <dd className="client-notes">{advisorRecord.notes}</dd>
              </div>
            ) : null}
            <div>
              <dt>Première commande</dt>
              <dd>{client.firstOrderAt ? dateFormatter.format(new Date(client.firstOrderAt)) : '—'}</dd>
            </div>
            <div>
              <dt>Dernière commande</dt>
              <dd>{client.lastOrderAt ? dateFormatter.format(new Date(client.lastOrderAt)) : '—'}</dd>
            </div>
          </dl>
          <div className="client-contact-actions">
            {client.telephone ? (
              <a href={`tel:${client.telephone}`} className="outline-button full center">
                <Phone size={16} /> Appeler
              </a>
            ) : null}
            {client.email ? (
              <a href={`mailto:${client.email}`} className="outline-button full center">
                <Mail size={16} /> Envoyer un email
              </a>
            ) : null}
          </div>
          </section>
        </aside>
      </div>
      </WriteArea>
    </div>
  )
}
