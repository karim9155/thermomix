import Link from 'next/link'
import { Activity, ArrowUpCircle, Award, Gift, Inbox, Network, Target, UserPlus } from 'lucide-react'
import { countPendingApplications, listAdvisors } from '@/lib/conseiller/network'
import { AdvisorsTable } from '@/components/admin/advisors-table'
import { requireStaffPage } from '@/lib/admin/guard'
import { can, hasFlag } from '@/lib/admin/permissions'

export const metadata = { title: 'Conseillers' }

export default async function ConseillersPage() {
  const staff = await requireStaffPage('conseillers')
  const [advisors, pending] = await Promise.all([listAdvisors(), countPendingApplications()])

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Conseillers</h1>
        {hasFlag(staff, 'access_links', 'conseillers', 'write') ? (
          <Link href="/admin-r/conseillers/nouveau" className="primary-button">
            <UserPlus size={17} /> Nouveau conseiller
          </Link>
        ) : null}
      </div>

      <nav className="advisor-subnav">
        <Link href="/admin-r/conseillers/candidatures" className="admin-tab">
          <Inbox size={14} /> Candidatures
          {pending > 0 ? <span className="admin-tab-count advisor-pending-count">{pending}</span> : null}
        </Link>
        <Link href="/admin-r/conseillers/reseau" className="admin-tab">
          <Network size={14} /> Organigramme
        </Link>
        <Link href="/admin-r/conseillers/activite" className="admin-tab">
          <Activity size={14} /> Activité
        </Link>
        <Link href="/admin-r/conseillers/grades" className="admin-tab">
          <Award size={14} /> Grades
        </Link>
        {can(staff, 'plan', 'read') ? (
          <Link href="/admin-r/conseillers/plan-du-succes" className="admin-tab">
            <Target size={14} /> Plan du succès
          </Link>
        ) : null}
        <Link href="/admin-r/conseillers/earning-program" className="admin-tab">
          <Gift size={14} /> Earning Program
        </Link>
        <Link href="/admin-r/conseillers/promotions" className="admin-tab">
          <ArrowUpCircle size={14} /> Promotions proposées
        </Link>
      </nav>

      <AdvisorsTable advisors={advisors} />
    </div>
  )
}
