import Link from 'next/link'
import { COMPLAINT_CATEGORY_LABELS, COMPLAINT_FILER_LABELS, type ComplaintSummary } from '@/lib/reclamations/format'
import { ComplaintStatusBadge, formatDateTime } from '@/components/reclamations/status-badge'

/** The console list of complaints (admin and advisor). */
export function ComplaintsTable({
  complaints,
  hrefBase,
  showFiler = false,
}: {
  complaints: ComplaintSummary[]
  hrefBase: string
  showFiler?: boolean
}) {
  return (
    <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th>N°</th>
            <th>Objet</th>
            <th>Client</th>
            <th>Commande</th>
            {showFiler ? <th>Déposée par</th> : null}
            <th>Mise à jour</th>
            <th>Statut</th>
          </tr>
        </thead>
        <tbody>
          {complaints.map((complaint) => (
            <tr key={complaint.id}>
              <td>
                <Link href={`${hrefBase}/${complaint.id}`} className="admin-table-link">
                  {complaint.number}
                </Link>
              </td>
              <td>
                {complaint.subject}
                <span className="admin-muted devis-phone">{COMPLAINT_CATEGORY_LABELS[complaint.category]}</span>
              </td>
              <td>
                {complaint.clientName}
                {complaint.telephone ? <span className="admin-muted devis-phone">{complaint.telephone}</span> : null}
              </td>
              <td>
                {complaint.orderReference ?? '—'}
                {complaint.serialNumber ? (
                  <span className="admin-muted devis-phone">N° {complaint.serialNumber}</span>
                ) : null}
              </td>
              {showFiler ? (
                <td>
                  {COMPLAINT_FILER_LABELS[complaint.filedBy]}
                  {complaint.advisorName ? <span className="admin-muted devis-phone">{complaint.advisorName}</span> : null}
                </td>
              ) : null}
              <td>{formatDateTime(complaint.updatedAt)}</td>
              <td>
                <ComplaintStatusBadge status={complaint.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
