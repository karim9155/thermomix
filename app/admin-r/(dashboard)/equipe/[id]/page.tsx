import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { z } from 'zod'
import { requireSuperAdminPage, signedInRecently } from '@/lib/admin/guard'
import { getStaffMember } from '@/lib/admin/staff'
import { StaffForm } from '@/components/admin/staff-form'
import { StaffAccountControls } from '@/components/admin/staff-account-controls'
import { RecentSignInNotice, StaffRoleBadge, StaffStatusBadge } from '@/components/admin/staff-badges'

export const metadata = { title: 'Membre de l’équipe' }

export default async function MembrePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireSuperAdminPage()
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()

  const [member, recent] = await Promise.all([getStaffMember(id), signedInRecently()])
  if (!member) notFound()

  const isSelf = member.id === me.id

  return (
    <div className="admin-page advisor-narrow-page">
      <Link href="/admin-r/equipe" className="back-link">
        <ArrowLeft size={16} /> Retour à l&apos;équipe
      </Link>
      <h1>{member.fullName || member.email}</h1>
      <p className="staff-member-meta">
        <StaffRoleBadge role={member.role} /> <StaffStatusBadge status={member.status} />{' '}
        <span className="admin-muted">{member.email}</span>
      </p>
      <p>
        <Link href={`/admin-r/historique?membre=${member.id}`} className="admin-table-link">
          Voir son historique
        </Link>
      </p>

      {recent ? null : <RecentSignInNotice />}

      {isSelf ? null : (
        <section className="admin-card">
          <h2>Compte</h2>
          <StaffAccountControls memberId={member.id} status={member.status} />
        </section>
      )}

      <StaffForm
        mode="edit"
        memberId={member.id}
        isSelf={isSelf}
        initial={{
          fullName: member.fullName ?? '',
          email: member.email,
          role: member.role,
          permissions: member.permissions,
        }}
      />
    </div>
  )
}
