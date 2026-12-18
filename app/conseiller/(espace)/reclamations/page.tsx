import Link from 'next/link'
import { Plus } from 'lucide-react'
import { requireAdvisorPage } from '@/lib/conseiller/guard'
import { listComplaints } from '@/lib/reclamations/store'
import { ComplaintsTable } from '@/components/reclamations/complaints-table'

export const metadata = { title: 'Réclamations' }

export default async function AdvisorReclamationsPage() {
  const advisor = await requireAdvisorPage()
  const complaints = await listComplaints({ kind: 'conseiller', advisorId: advisor.id, name: '' })

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Réclamations</h1>
        <Link href="/conseiller/reclamations/nouvelle" className="primary-button">
          <Plus size={17} /> Nouvelle réclamation
        </Link>
      </div>
      <p className="admin-muted advisor-help">
        Signalez ici le problème d’un de vos clients (panne, produit, livraison…). L’administration
        vous répond dans la réclamation.
      </p>
      {complaints.length === 0 ? (
        <p className="admin-empty">Aucune réclamation déposée.</p>
      ) : (
        <ComplaintsTable complaints={complaints} hrefBase="/conseiller/reclamations" />
      )}
    </div>
  )
}
