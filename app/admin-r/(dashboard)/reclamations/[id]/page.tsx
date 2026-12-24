import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'
import { getComplaint } from '@/lib/reclamations/store'
import { COMPLAINT_CATEGORY_LABELS, COMPLAINT_FILER_LABELS, type ComplaintStatus } from '@/lib/reclamations/format'
import { formatDateTime } from '@/components/reclamations/status-badge'
import { ComplaintThread } from '@/components/reclamations/complaint-thread'
import { ComplaintStatusControl } from '@/components/reclamations/complaint-status-control'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { openCasesByUnit } from '@/lib/sav/store'
import { adminReplyComplaintAction, setComplaintStatusAction } from '../actions'

export const metadata = { title: 'Réclamation' }

export default async function AdminReclamationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await requireStaffPage('reclamations')
  const canWrite = can(admin, 'reclamations', 'write')
  const complaint = await getComplaint(id, { kind: 'admin', userId: admin.id })
  if (!complaint) notFound()
  const sav = complaint.unitId ? (await openCasesByUnit([complaint.unitId])).get(complaint.unitId) : undefined

  async function reply(body: string, internal: boolean) {
    'use server'
    return adminReplyComplaintAction(id, body, internal)
  }
  async function update(status: ComplaintStatus) {
    'use server'
    return setComplaintStatusAction(id, status)
  }

  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <Link href="/admin-r/reclamations" className="back-link">
        <ArrowLeft size={16} /> Réclamations
      </Link>
      <div className="admin-section-heading">
        <h1>
          {complaint.number} · {complaint.subject}
        </h1>
      </div>
      <div className="admin-detail-controls">
        <ComplaintStatusControl status={complaint.status} update={update} />
      </div>
      <div className="admin-detail-grid">
        <div className="admin-detail-main">
          <section className="admin-card">
            <h2>Échanges</h2>
            <p className="admin-muted advisor-help">
              Vos réponses sont visibles par {complaint.filedBy === 'conseiller' ? 'le conseiller' : 'le client'} ;
              cochez « Note interne » pour une note réservée à l’équipe.
            </p>
            <ComplaintThread messages={complaint.messages} viewerKind="admin" reply={reply} canNote />
          </section>
        </div>
        <aside className="admin-card admin-detail-side">
          <h2>Détails</h2>
          <dl className="admin-def-list">
            <div>
              <dt>Type</dt>
              <dd>{COMPLAINT_CATEGORY_LABELS[complaint.category]}</dd>
            </div>
            <div>
              <dt>Déposée par</dt>
              <dd>
                {COMPLAINT_FILER_LABELS[complaint.filedBy]}
                {complaint.advisorName ? ` · ${complaint.advisorName}` : ''}
              </dd>
            </div>
            <div>
              <dt>Client</dt>
              <dd>{complaint.clientName}</dd>
            </div>
            {complaint.telephone ? (
              <div>
                <dt>Téléphone</dt>
                <dd>
                  <a href={`tel:${complaint.telephone}`}>{complaint.telephone}</a>
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Commande</dt>
              <dd>
                {complaint.orderReference ? (
                  <Link href={`/admin-r/livraisons/${complaint.orderReference}`} className="admin-table-link">
                    {complaint.orderReference}
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            {complaint.serialNumber ? (
              <div>
                <dt>Appareil</dt>
                <dd>
                  <Link href={`/admin-r/garanties?q=${encodeURIComponent(complaint.serialNumber)}`} className="admin-table-link">
                    N° {complaint.serialNumber}
                  </Link>
                </dd>
              </div>
            ) : null}
            {complaint.unitId && (sav || canWrite) ? (
              <div>
                <dt>SAV</dt>
                <dd>
                  <Link
                    href={sav ? `/admin-r/reclamations/sav/${sav.id}` : `/admin-r/reclamations/sav/nouveau?appareil=${complaint.unitId}&reclamation=${complaint.id}`}
                    className="admin-table-link"
                  >
                    {sav ? `Dossier ${sav.number}` : 'Ouvrir un dossier SAV'}
                  </Link>
                </dd>
              </div>
            ) : null}
            {complaint.warranty ? (
              <div>
                <dt>Garantie</dt>
                <dd>
                  {warrantyLine(complaint.warranty)} <WarrantyBadge warranty={complaint.warranty} />
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Déposée le</dt>
              <dd>{formatDateTime(complaint.createdAt)}</dd>
            </div>
          </dl>
        </aside>
      </div>
      </WriteArea>
    </div>
  )
}
