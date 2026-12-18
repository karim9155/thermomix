import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireCustomer } from '@/lib/compte/guard'
import { getComplaint } from '@/lib/reclamations/store'
import { COMPLAINT_CATEGORY_LABELS } from '@/lib/reclamations/format'
import { ComplaintStatusBadge, formatDateTime } from '@/components/reclamations/status-badge'
import { ComplaintThread } from '@/components/reclamations/complaint-thread'
import { WarrantyBadge, warrantyLine } from '@/components/admin/warranty-badge'
import { replyComplaintAction } from '../actions'

export const metadata = { title: 'Réclamation' }

export default async function ReclamationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ envoyee?: string }>
}) {
  const { id } = await params
  const { envoyee } = await searchParams
  const customer = await requireCustomer(`/compte/reclamations/${id}`)
  const complaint = await getComplaint(id, { kind: 'client', userId: customer.id, name: '' })
  if (!complaint) notFound()

  async function reply(body: string) {
    'use server'
    return replyComplaintAction(id, body)
  }

  return (
    <div className="compte-page">
      <Link href="/compte/reclamations" className="back-link">
        <ArrowLeft size={16} /> Mes réclamations
      </Link>
      <div className="compte-heading">
        <div>
          <p className="eyebrow">{complaint.number}</p>
          <h1>{complaint.subject}</h1>
          <p className="compte-email">
            {COMPLAINT_CATEGORY_LABELS[complaint.category]} · déposée le {formatDateTime(complaint.createdAt)}
          </p>
        </div>
        <ComplaintStatusBadge status={complaint.status} />
      </div>

      {envoyee ? (
        <p className="complaint-sent">Réclamation envoyée. Notre équipe vous répondra ici.</p>
      ) : null}

      <section className="compte-section">
        {complaint.orderReference || complaint.serialNumber ? (
          <dl className="compte-def-list complaint-facts">
            {complaint.orderReference ? (
              <div>
                <dt>Commande</dt>
                <dd>
                  <Link href={`/compte/commandes/${complaint.orderReference}`}>{complaint.orderReference}</Link>
                </dd>
              </div>
            ) : null}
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
          </dl>
        ) : null}
        <ComplaintThread messages={complaint.messages} viewerKind="client" reply={reply} />
      </section>
    </div>
  )
}
