import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireSuperAdminPage, signedInRecently } from '@/lib/admin/guard'
import { StaffForm } from '@/components/admin/staff-form'
import { RecentSignInNotice } from '@/components/admin/staff-badges'

export const metadata = { title: 'Nouveau membre' }

export default async function NouveauMembrePage() {
  await requireSuperAdminPage()
  const recent = await signedInRecently()

  return (
    <div className="admin-page advisor-narrow-page">
      <Link href="/admin-r/equipe" className="back-link">
        <ArrowLeft size={16} /> Retour à l&apos;équipe
      </Link>
      <h1>Ajouter un membre</h1>
      {recent ? null : <RecentSignInNotice />}
      <StaffForm mode="create" />
    </div>
  )
}
