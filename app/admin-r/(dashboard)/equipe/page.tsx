import Link from 'next/link'
import { UserPlus } from 'lucide-react'
import { requireSuperAdminPage, signedInRecently } from '@/lib/admin/guard'
import { listStaff } from '@/lib/admin/staff'
import { RecentSignInNotice, StaffRoleBadge, StaffStatusBadge } from '@/components/admin/staff-badges'
import { formatDay } from '@/components/admin/effect-badge'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Équipe' }

export default async function EquipePage() {
  const me = await requireSuperAdminPage()
  const [members, recent] = await Promise.all([listStaff(), signedInRecently()])

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Équipe</h1>
        <Link href="/admin-r/equipe/nouveau" className="primary-button">
          <UserPlus size={16} /> Ajouter un membre
        </Link>
      </div>

      {recent ? null : <RecentSignInNotice />}

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Email</th>
              <th>Rôle</th>
              <th>Statut</th>
              <th>Ajouté le</th>
            </tr>
          </thead>
          <PagedBody>
            {members.map((member) => (
              <tr key={member.id}>
                <td>
                  <Link href={`/admin-r/equipe/${member.id}`} className="admin-table-link">
                    {member.fullName || member.email}
                  </Link>
                  {member.id === me.id ? <span className="admin-muted"> (vous)</span> : null}
                </td>
                <td>{member.email}</td>
                <td>
                  <StaffRoleBadge role={member.role} />
                </td>
                <td>
                  <StaffStatusBadge status={member.status} />
                </td>
                <td>{formatDay(member.createdAt.slice(0, 10))}</td>
              </tr>
            ))}
          </PagedBody>
        </table>
      </div>
    </div>
  )
}
