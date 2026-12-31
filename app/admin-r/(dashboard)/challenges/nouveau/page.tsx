import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { todayInTunis } from '@/lib/conseiller/sales'
import { listGrades } from '@/lib/conseiller/network'
import { ChallengeForm } from '@/components/admin/challenge-form'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Nouveau challenge' }

export default async function NouveauChallengePage() {
  await requireStaffPage('challenges', 'write')
  const grades = await listGrades()
  return (
    <div className="admin-page advisor-narrow-page">
      <Link href="/admin-r/challenges" className="back-link">
        <ArrowLeft size={16} /> Retour aux challenges
      </Link>
      <h1>Nouveau challenge</h1>
      <p className="admin-muted advisor-help">
        Le challenge est créé en brouillon : les conseillers ne le voient qu&apos;une fois publié.
      </p>
      <section className="admin-card">
        <ChallengeForm grades={grades} today={todayInTunis()} />
      </section>
    </div>
  )
}
