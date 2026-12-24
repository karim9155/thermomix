import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { availableUnits } from '@/lib/admin/units'
import { warrantiesForReference } from '@/lib/admin/warranty'
import { getSavCase } from '@/lib/sav/store'
import { SAV_OUTCOME_LABELS, SAV_STEP_LABELS, SAV_STEP_TONES } from '@/lib/sav/format'
import { SavExchangeForm, SavStepForm } from '@/components/sav/sav-controls'
import { WriteArea } from '@/components/admin/write-area'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { formatDay } from '@/components/admin/effect-badge'
import { formatDateTime } from '@/components/reclamations/status-badge'

export const metadata = { title: 'Dossier SAV' }

export default async function SavCasePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage('reclamations')
  const { id } = await params
  const sav = await getSavCase(id)
  if (!sav) notFound()

  const canExchange = sav.ownedByClient && sav.step !== 'termine' && can(staff, 'commandes', 'write')
  const [warranties, shelf] = await Promise.all([
    sav.orderReference ? warrantiesForReference(sav.orderReference) : [],
    canExchange ? availableUnits([sav.sku]) : new Map(),
  ])
  // After an exchange, the warranty shown is the one the replacement carries on.
  const warranty = warranties.find((item) => item.serialNumber === (sav.ownedByClient ? sav.serialNumber : sav.replacementSerial))

  return (
    <div className="admin-page">
      <WriteArea allowed={can(staff, 'reclamations', 'write')}>
        <Link href="/admin-r/reclamations/sav" className="back-link">
          <ArrowLeft size={16} /> Suivi SAV
        </Link>
        <div className="admin-section-heading">
          <h1>
            {sav.number} · {sav.serialNumber}
          </h1>
          <span className={`admin-badge ${SAV_STEP_TONES[sav.step]}`}>
            {SAV_STEP_LABELS[sav.step]}
            {sav.outcome ? ` · ${SAV_OUTCOME_LABELS[sav.outcome].toLowerCase()}` : ''}
          </span>
        </div>

        <div className="admin-detail-grid">
          <div className="admin-detail-main">
            <section className="admin-card">
              <h2>Panne constatée</h2>
              <p className="sav-text">{sav.problem}</p>
            </section>

            <section className="admin-card">
              <h2>{sav.step === 'termine' ? 'Ajouter une note' : 'Avancement'}</h2>
              <SavStepForm key={`${sav.step}|${sav.ownedByClient}`} id={sav.id} step={sav.step} ownedByClient={sav.ownedByClient} />
            </section>

            {canExchange ? (
              <section className="admin-card">
                <h2>Échanger l’appareil</h2>
                <p className="admin-muted advisor-help">
                  Le client garde sa garantie d’origine. L’appareil en panne passe à la boutique : une fois réparé, il
                  pourra être remis en stock.
                </p>
                <SavExchangeForm
                  id={sav.id}
                  serialNumber={sav.serialNumber}
                  available={(shelf.get(sav.sku) ?? []).map((unit: { id: string; serialNumber: string }) => ({
                    id: unit.id,
                    serialNumber: unit.serialNumber,
                  }))}
                />
              </section>
            ) : null}

            <section className="admin-card">
              <h2>Historique</h2>
              <ul className="admin-timeline">
                {sav.events.map((event) => (
                  <li key={event.id}>
                    <div className="admin-timeline-dot" />
                    <div>
                      <strong>{event.label}</strong>
                      {event.note ? <p className="sav-text">{event.note}</p> : null}
                      <span>
                        {formatDateTime(event.createdAt)} · {event.authorName}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <aside className="admin-card admin-detail-side">
            <h2>Détails</h2>
            <dl className="admin-def-list">
              <div>
                <dt>Appareil</dt>
                <dd>
                  {sav.productName}
                  <br />
                  N° {sav.serialNumber}
                </dd>
              </div>
              {sav.replacementSerial ? (
                <div>
                  <dt>Remplacé par</dt>
                  <dd>N° {sav.replacementSerial}</dd>
                </div>
              ) : null}
              <div>
                <dt>Client</dt>
                <dd>{sav.clientName ?? 'Aucun, appareil de la boutique'}</dd>
              </div>
              {sav.telephone ? (
                <div>
                  <dt>Téléphone</dt>
                  <dd>
                    <a href={`tel:${sav.telephone}`}>{sav.telephone}</a>
                  </dd>
                </div>
              ) : null}
              {sav.orderReference ? (
                <div>
                  <dt>Commande</dt>
                  <dd>
                    <Link href={`/admin-r/livraisons/${sav.orderReference}`} className="admin-table-link">
                      {sav.orderReference}
                    </Link>
                  </dd>
                </div>
              ) : null}
              {warranty ? (
                <div>
                  <dt>Garantie</dt>
                  <dd>
                    {warrantyLine(warranty)} <WarrantyBadge warranty={warranty} />
                  </dd>
                </div>
              ) : null}
              {sav.complaint ? (
                <div>
                  <dt>Réclamation</dt>
                  <dd>
                    <Link href={`/admin-r/reclamations/${sav.complaint.id}`} className="admin-table-link">
                      {sav.complaint.number}
                    </Link>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Reçu le</dt>
                <dd>{formatDay(sav.receivedOn)}</dd>
              </div>
              {sav.closedAt ? (
                <div>
                  <dt>Terminé le</dt>
                  <dd>{formatDateTime(sav.closedAt)}</dd>
                </div>
              ) : null}
              {sav.previous.length > 0 ? (
                <div>
                  <dt>Autres dossiers de cet appareil</dt>
                  <dd>
                    {sav.previous.map((other) => (
                      <div key={other.id}>
                        <Link href={`/admin-r/reclamations/sav/${other.id}`} className="admin-table-link">
                          {other.number}
                        </Link>{' '}
                        {formatDay(other.receivedOn)} · {other.problem}
                      </div>
                    ))}
                  </dd>
                </div>
              ) : null}
            </dl>
          </aside>
        </div>
      </WriteArea>
    </div>
  )
}
