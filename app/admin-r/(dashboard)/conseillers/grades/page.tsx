import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { listGradesDetailed } from '@/lib/conseiller/grades'
import { getSuccessPlan } from '@/lib/conseiller/success-plan'
import { promotionRule } from '@/lib/conseiller/success-plan-format'
import { formatAmount } from '@/lib/conseiller/format'
import { GradeArchiveButton, GradeForm } from '@/components/admin/grade-forms'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'

export const metadata = { title: 'Grades' }

export default async function GradesPage() {
  const staff = await requireStaffPage('plan')
  const canWrite = can(staff, 'plan', 'write')
  const [grades, plan] = await Promise.all([listGradesDetailed(), getSuccessPlan()])
  const nextRank = Math.max(0, ...grades.map((grade) => grade.rank)) + 1
  const startingRank = grades.find((grade) => !grade.isArchived)?.rank

  function criteriaText(grade: (typeof grades)[number]): string {
    const planned = plan ? promotionRule(grade.planKey, plan.settings) : null
    if (planned) return planned
    const { minRevenue, minSales, minRecruits, periodMonths } = grade.criteria
    const parts = [
      minRevenue > 0 ? `CA ≥ ${formatAmount(minRevenue)}` : null,
      minSales > 0 ? `${minSales} vente(s)` : null,
      minRecruits > 0 ? `${minRecruits} recrue(s)` : null,
    ].filter(Boolean)
    if (parts.length > 0) return `${parts.join(', ')} sur ${periodMonths} mois`
    return grade.rank === startingRank || grade.planKey === 'newcomer'
      ? 'aucun (grade de départ)'
      : 'à définir — aucune promotion ne sera proposée vers ce grade'
  }

  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <Link href="/admin-r/conseillers" className="back-link">
        <ArrowLeft size={16} /> Retour aux conseillers
      </Link>
      <h1>Grades</h1>
      <p className="admin-muted advisor-help">
        Les critères disent ce qu&apos;il faut atteindre pour accéder à un grade. Un conseiller qui
        les remplit apparaît dans les{' '}
        <Link href="/admin-r/conseillers/promotions" className="admin-table-link">
          promotions proposées
        </Link>{' '}
        ; c&apos;est vous qui validez. Les montants de prime se règlent dans{' '}
        <Link href="/admin-r/remuneration" className="admin-table-link">
          Rémunération
        </Link>
        . Les nouveaux grades et leurs bonus se préparent dans le{' '}
        <Link href="/admin-r/conseillers/plan-du-succes" className="admin-table-link">
          Plan du succès
        </Link>
        .
      </p>

      <div className="grade-list">
        {grades.map((grade) => (
          <section key={grade.id} className={`admin-card ${grade.isArchived ? 'admin-row-muted' : ''}`}>
            <div className="admin-section-heading">
              <h2>
                {grade.rank}. {grade.name}
                {grade.isArchived ? (
                  <span className={`admin-badge ${grade.planKey ? 'badge-amber' : 'badge-gray'} grade-archived`}>
                    {grade.planKey ? 'Prévu au lancement du plan' : 'Archivé'}
                  </span>
                ) : null}
              </h2>
              {grade.isArchived && grade.planKey ? null : (
                <GradeArchiveButton gradeId={grade.id} archived={grade.isArchived} />
              )}
            </div>
            <p className="admin-muted advisor-help">
              {grade.advisorCount} conseiller{grade.advisorCount > 1 ? 's' : ''} · Critères :{' '}
              {criteriaText(grade)}
            </p>
            <details className="grade-edit">
              <summary>Modifier</summary>
              <GradeForm grade={grade} />
            </details>
          </section>
        ))}
      </div>

      <section className="admin-card advisor-section-gap">
        <h2>Nouveau grade</h2>
        <GradeForm nextRank={nextRank} />
      </section>
      </WriteArea>
    </div>
  )
}
