import {
  promotionRule,
  type PlanSettings,
  type PromotionStatus,
} from '@/lib/conseiller/success-plan-format'
import { formatDay } from '@/components/conseiller/sale-summary'
import { PromotionMonths } from '@/components/conseiller/promotion-months'

/** An advisor's own way to the next grade, or to keeping Team Leader. */
export function PromotionCard({
  status,
  settings,
  today,
}: {
  status: PromotionStatus
  settings: PlanSettings
  today: string
}) {
  if (status.grade === 'conseiller') {
    const rows = [
      { label: 'Ventes', value: status.sales, goal: settings.jtlSales },
      { label: 'Recrues actives', value: status.recruits, goal: settings.jtlRecruits },
    ].filter((row) => row.goal > 0)

    return (
      <section className="admin-card">
        <h2>Devenir Junior Team Leader</h2>
        <p className="admin-muted advisor-help">
          {status.qualified
            ? "Objectifs atteints, bravo ! L'administration va valider votre promotion."
            : `Il faut ${promotionRule('jtl', settings)}. Voici vos ${settings.jtlMonths} derniers mois.`}
        </p>
        <ul className="advisor-progress-list">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="advisor-progress-head">
                <span>{row.label}</span>
                <strong>
                  {row.value} / {row.goal}
                </strong>
              </div>
              <div className="advisor-progress-bar" aria-hidden="true">
                <span
                  style={{ width: `${Math.min(100, Math.round((row.value / row.goal) * 100))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  if (status.grade === 'jtl') {
    return (
      <section className="admin-card">
        <h2>Devenir Team Leader</h2>
        <p className="admin-muted advisor-help">
          {status.qualified
            ? "Objectifs atteints, bravo ! L'administration va valider votre promotion."
            : `Il faut ${promotionRule('tl', settings)}. Vous en êtes à ${status.monthsMet} sur ${settings.tlMonths}.`}
        </p>
        <PromotionMonths months={status.months} settings={settings} />
      </section>
    )
  }

  return (
    <section className="admin-card">
      <h2>Rester Team Leader</h2>
      <p className="admin-muted advisor-help">
        Il faut {settings.tlSales} ventes et {settings.tlRecruits} recrues dans le mois, au moins{' '}
        {settings.tlMonths} fois sur les {settings.tlWindow} derniers mois complets. Vous en êtes à{' '}
        {status.monthsMet}.
        {status.judgedOn && status.judgedOn > today
          ? ` Premier bilan le ${formatDay(status.judgedOn)}.`
          : null}
      </p>
      <PromotionMonths months={status.months} settings={settings} />
    </section>
  )
}
