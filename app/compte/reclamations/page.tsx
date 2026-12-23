import Link from 'next/link'
import { ArrowLeft, MessageSquareWarning, Plus } from 'lucide-react'
import { requireCustomer } from '@/lib/compte/guard'
import { listComplaints } from '@/lib/reclamations/store'
import { COMPLAINT_CATEGORY_LABELS } from '@/lib/reclamations/format'
import { ComplaintStatusBadge, formatDateTime } from '@/components/reclamations/status-badge'
import { PagedList } from '@/components/console/paged'

export const metadata = { title: 'Mes réclamations' }

export default async function MesReclamationsPage() {
  const customer = await requireCustomer('/compte/reclamations')
  const complaints = await listComplaints({ kind: 'client', userId: customer.id, name: '' })

  return (
    <div className="compte-page">
      <Link href="/compte" className="back-link">
        <ArrowLeft size={16} /> Mon compte
      </Link>
      <div className="compte-heading">
        <div>
          <p className="eyebrow">INOCASA</p>
          <h1>Mes réclamations</h1>
        </div>
        <Link href="/compte/reclamations/nouvelle" className="primary-button">
          <Plus size={16} /> Nouvelle réclamation
        </Link>
      </div>

      <section className="compte-section">
        {complaints.length === 0 ? (
          <div className="compte-empty-state">
            <MessageSquareWarning size={26} />
            <p>Vous n’avez pas de réclamation en cours. Un souci avec un appareil ou une commande ? Dites-le-nous.</p>
          </div>
        ) : (
          <PagedList className="compte-order-list">
            {complaints.map((complaint) => (
              <li key={complaint.id}>
                <Link href={`/compte/reclamations/${complaint.id}`} className="compte-order-card">
                  <div className="compte-order-main">
                    <strong>
                      {complaint.number} · {complaint.subject}
                    </strong>
                    <span>
                      {COMPLAINT_CATEGORY_LABELS[complaint.category]}
                      {complaint.orderReference ? ` · ${complaint.orderReference}` : ''} · {formatDateTime(complaint.createdAt)}
                    </span>
                  </div>
                  <div className="compte-order-status">
                    <ComplaintStatusBadge status={complaint.status} />
                  </div>
                </Link>
              </li>
            ))}
          </PagedList>
        )}
      </section>
    </div>
  )
}
