import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Download, Printer, ShoppingBag } from 'lucide-react'
import { getDevis } from '@/lib/invoice/devis'
import { formatAmount } from '@/lib/invoice/compute'
import { DevisStatusBadge } from '@/components/admin/devis-status-badge'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage('devis')
  const devis = await getDevis((await params).id)
  return { title: devis ? `Devis ${devis.number}` : 'Devis' }
}

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Africa/Tunis',
})

export default async function DevisDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage('devis')
  const devis = await getDevis((await params).id)
  if (!devis) notFound()

  const doc = devis.document
  const t = doc.totals
  const pdfHref = `/admin-r/devis/${devis.id}/pdf`

  return (
    <div className="admin-page">
      <Link href="/admin-r/devis" className="back-link">
        <ArrowLeft size={16} /> Retour aux devis
      </Link>
      <div className="admin-section-heading">
        <h1>Devis N° {devis.number}</h1>
        <DevisStatusBadge status={devis.status} />
      </div>
      <p className="admin-muted">
        Émis le {dateFormatter.format(new Date(devis.issuedAt))} · valable jusqu’au{' '}
        {dateFormatter.format(new Date(`${devis.validUntil}T12:00:00Z`))}
      </p>

      <div className="admin-detail-grid">
        <div className="admin-detail-main">
          <section className="admin-card">
            <h2>Client</h2>
            <dl className="admin-def-list">
              <div>
                <dt>Nom</dt>
                <dd>{doc.client.name}</dd>
              </div>
              <div>
                <dt>Téléphone</dt>
                <dd>{doc.client.phone}</dd>
              </div>
              {doc.client.email ? (
                <div>
                  <dt>Email</dt>
                  <dd>{doc.client.email}</dd>
                </div>
              ) : null}
              <div>
                <dt>CIN / MF</dt>
                <dd>{doc.client.cinMf ?? '—'}</dd>
              </div>
              <div>
                <dt>Livraison</dt>
                <dd>
                  {doc.deliveryMethod === 'domicile' ? doc.client.address.join(', ') : 'Retrait en boutique'}
                </dd>
              </div>
            </dl>
          </section>

          <section className="admin-card">
            <h2>Articles</h2>
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Réf.</th>
                    <th>Désignation</th>
                    <th>Qté</th>
                    <th>P.U. TTC</th>
                    <th>Total HT</th>
                  </tr>
                </thead>
                <tbody>
                  {doc.lines.map((line) => (
                    <tr key={line.sku}>
                      <td>{line.sku}</td>
                      <td>{line.designation}</td>
                      <td>{line.quantity}</td>
                      <td>{formatAmount(line.priceTTC)}</td>
                      <td>{formatAmount(line.totalHT)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="invoice-preview devis-totals">
              <div>
                <dt>Total HT</dt>
                <dd>{formatAmount(t.totalHT)}</dd>
              </div>
              {t.discountHT > 0 ? (
                <>
                  <div>
                    <dt>Remise HT</dt>
                    <dd>- {formatAmount(t.discountHT)}</dd>
                  </div>
                  <div>
                    <dt>HT après remise</dt>
                    <dd>{formatAmount(t.htAfterDiscount)}</dd>
                  </div>
                </>
              ) : null}
              {t.tva.map((tva) => (
                <div key={tva.rate}>
                  <dt>TVA {Math.round(tva.rate * 100)} %</dt>
                  <dd>{formatAmount(tva.amount)}</dd>
                </div>
              ))}
              {doc.deliveryTTC > 0 ? (
                <div>
                  <dt>Livraison (HT + TVA 7 %)</dt>
                  <dd>
                    {formatAmount(t.deliveryHT)} + {formatAmount(t.deliveryTVA)}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Timbre fiscal</dt>
                <dd>{formatAmount(t.timbre)}</dd>
              </div>
              <div className="invoice-preview-total">
                <dt>Total TTC</dt>
                <dd>{formatAmount(t.totalTTC)} TND</dd>
              </div>
            </dl>
            <p className="admin-muted devis-words">{doc.amountInWords}</p>
          </section>

          {doc.notes ? (
            <section className="admin-card">
              <h2>Notes</h2>
              <p className="client-notes">{doc.notes}</p>
            </section>
          ) : null}
        </div>

        <aside className="admin-card admin-detail-side">
          <h2>Devis</h2>
          <div className="invoice-generator">
            <a className="outline-button full center" href={pdfHref} target="_blank" rel="noreferrer">
              <Printer size={16} /> Voir / imprimer
            </a>
            <a className="outline-button full center" href={`${pdfHref}?download=1`} download>
              <Download size={16} /> Télécharger le PDF
            </a>
          </div>

          <h2>Vente</h2>
          {devis.orderReference ? (
            <p className="admin-muted">
              Converti en vente :{' '}
              <Link href={`/admin-r/livraisons/${devis.orderReference}`} className="admin-table-link">
                {devis.orderReference}
              </Link>
            </p>
          ) : can(staff, 'commandes', 'write') ? (
            <div className="invoice-generator">
              <Link
                href={`/admin-r/clientele/nouvelle-vente?devis=${devis.id}`}
                className="primary-button full center"
              >
                <ShoppingBag size={16} /> Convertir en vente
              </Link>
              <p className="admin-invoice-visibility">
                {devis.status === 'expire'
                  ? 'Devis expiré : la vente reprendra les prix actuels du catalogue, sans la remise.'
                  : 'La vente reprend les articles, les prix et la remise du devis.'}
              </p>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
