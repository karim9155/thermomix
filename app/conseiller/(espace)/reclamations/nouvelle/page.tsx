import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireAdvisorPage } from '@/lib/conseiller/guard'
import { complaintOptions } from '@/lib/reclamations/store'
import { ComplaintForm } from '@/components/reclamations/complaint-form'
import { fileAdvisorComplaintAction } from '../actions'

export const metadata = { title: 'Nouvelle réclamation' }

/** ?vente=<reference> preselects that sale. */
export default async function AdvisorNouvelleReclamationPage({
  searchParams,
}: {
  searchParams: Promise<{ vente?: string }>
}) {
  const advisor = await requireAdvisorPage()
  const { vente = '' } = await searchParams
  const options = await complaintOptions({ kind: 'conseiller', advisorId: advisor.id, name: '' })

  return (
    <div className="admin-page">
      <Link href="/conseiller/reclamations" className="back-link">
        <ArrowLeft size={16} /> Réclamations
      </Link>
      <div className="admin-section-heading">
        <h1>Nouvelle réclamation</h1>
      </div>
      <section className="admin-card">
        {options.length === 0 ? (
          <p className="admin-empty">Une réclamation porte sur une de vos ventes : vous n’en avez pas encore.</p>
        ) : (
          <ComplaintForm options={options} orderRequired defaultOrder={vente} submit={fileAdvisorComplaintAction} />
        )}
      </section>
    </div>
  )
}
