import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireAdvisorPage } from '@/lib/conseiller/guard'
import { getComplaint } from '@/lib/reclamations/store'
import { COMPLAINT_CATEGORY_LABELS } from '@/lib/reclamations/format'
import { ComplaintStatusBadge, formatDateTime } from '@/components/reclamations/status-badge'
import { ComplaintThread } from '@/components/reclamations/complaint-thread'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { replyAdvisorComplaintAction } from '../actions'

export const metadata = { title: 'Réclamation' }

export default async function AdvisorReclamationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const advisor = await requireAdvisorPage()
  const complaint = await getComplaint(id, { kind: 'conseiller', advisorId: advisor.id, name: '' })
  if (!complaint) notFound()

  async function reply(body: string) {
    'use server'
    return replyAdvisorComplaintAction(id, body)
  }

  return (
    <div className="admin-page">
      <Link href="/conseiller/reclamations" className="back-link">
        <ArrowLeft size={16} /> Réclamations
      </Link>
      <div className="admin-section-heading">
        <h1>
          {complaint.number} · {complaint.subject}
        </h1>
        <ComplaintStatusBadge status={complaint.status} />
      </div>
      <div className="admin-detail-grid">
        <div className="admin-detail-main">
          <section className="admin-card">
            <h2>Échanges</h2>
            <ComplaintThread messages={complaint.messages} viewerKind="conseiller" reply={reply} />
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
              <dt>Client</dt>
              <dd>{complaint.clientName}</dd>
            </div>
            <div>
              <dt>Vente</dt>
              <dd>
                {complaint.orderReference ? (
                  <Link href={`/conseiller/ventes/${complaint.orderReference}`} className="admin-table-link">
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
                <dd>N° {complaint.serialNumber}</dd>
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
    </div>
  )
}
