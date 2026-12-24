import Link from 'next/link'
import { listComplaints } from '@/lib/reclamations/store'
import { COMPLAINT_STATUSES, COMPLAINT_STATUS_LABELS, type ComplaintStatus } from '@/lib/reclamations/format'
import { ComplaintsTable } from '@/components/reclamations/complaints-table'
import { ReclamationsNav } from '@/components/sav/reclamations-nav'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Réclamations' }

const OPEN: ComplaintStatus[] = ['nouvelle', 'en_cours']

/** Opens on what needs handling (new and in progress); each status a tab away. */
export default async function AdminReclamationsPage({
  searchParams,
}: {
  searchParams: Promise<{ statut?: string }>
}) {
  const admin = await requireStaffPage('reclamations')
  const { statut } = await searchParams
  const complaints = await listComplaints({ kind: 'admin', userId: admin.id })
  const tabs: { key: string; label: string; statuses: ComplaintStatus[] }[] = [
    { key: 'ouvertes', label: 'À traiter', statuses: OPEN },
    ...COMPLAINT_STATUSES.map((status) => ({ key: status, label: COMPLAINT_STATUS_LABELS[status], statuses: [status] })),
    { key: 'toutes', label: 'Toutes', statuses: [...COMPLAINT_STATUSES] },
  ]
  const tab = tabs.find((item) => item.key === statut) ?? tabs[0]
  const shown = complaints.filter((complaint) => tab.statuses.includes(complaint.status))

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Réclamations</h1>
      </div>
      <ReclamationsNav current="reclamations" />
      <div className="admin-filter-row">
        <div className="admin-tabs">
          {tabs.map((item) => (
            <Link
              key={item.key}
              href={`/admin-r/reclamations?statut=${item.key}`}
              className={item.key === tab.key ? 'admin-tab active' : 'admin-tab'}
            >
              {item.label}{' '}
              <span className="admin-tab-count">{complaints.filter((c) => item.statuses.includes(c.status)).length}</span>
            </Link>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="admin-empty">Aucune réclamation ici.</p>
      ) : (
        <ComplaintsTable complaints={shown} hrefBase="/admin-r/reclamations" showFiler />
      )}
    </div>
  )
}
