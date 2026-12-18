import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireCustomer } from '@/lib/compte/guard'
import { complaintOptions } from '@/lib/reclamations/store'
import { ComplaintForm } from '@/components/reclamations/complaint-form'
import { fileComplaintAction } from '../actions'

export const metadata = { title: 'Nouvelle réclamation' }

/** ?commande=<reference> preselects that order (from the order's page). */
export default async function NouvelleReclamationPage({
  searchParams,
}: {
  searchParams: Promise<{ commande?: string }>
}) {
  const customer = await requireCustomer('/compte/reclamations/nouvelle')
  const { commande = '' } = await searchParams
  const options = await complaintOptions({ kind: 'client', userId: customer.id, name: '' })

  return (
    <div className="compte-page">
      <Link href="/compte/reclamations" className="back-link">
        <ArrowLeft size={16} /> Mes réclamations
      </Link>
      <div className="compte-heading">
        <div>
          <p className="eyebrow">INOCASA</p>
          <h1>Nouvelle réclamation</h1>
        </div>
      </div>
      <section className="compte-section">
        <p className="compte-profile-intro">
          Décrivez le problème : notre équipe vous répond ici, et vous suivez le traitement de votre
          réclamation depuis votre compte.
        </p>
        <ComplaintForm options={options} orderRequired={false} defaultOrder={commande} submit={fileComplaintAction} />
      </section>
    </div>
  )
}
