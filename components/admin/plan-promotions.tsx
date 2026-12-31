import Link from 'next/link'
import {
  promotionProgress,
  promotionRule,
  type PlanSettings,
  type PromotionStatus,
} from '@/lib/conseiller/success-plan-format'
import { formatDay } from '@/components/conseiller/sale-summary'
import { PromotionMonths } from '@/components/conseiller/promotion-months'
import { DemotionForm, PromotionForm } from '@/components/admin/promotion-forms'
import { PagedBody } from '@/components/console/paged'

const GRADE_NAMES = {
  conseiller: 'Conseiller',
  jtl: 'Junior Team Leader',
  tl: 'Team Leader',
} as const

/** The plan's promotions: who is ready, who no longer is, and everyone else. */
export function PlanPromotions({
  statuses,
  settings,
  today,
}: {
  statuses: PromotionStatus[]
  settings: PlanSettings
  today: string
}) {
  const toConfirm = statuses.filter((status) => status.qualified || status.below)
  const others = statuses.filter((status) => !status.qualified && !status.below)

  return (
    <>
      <p className="admin-muted advisor-help">
        Junior Team Leader : {promotionRule('jtl', settings)}. Team Leader :{' '}
        {promotionRule('tl', settings)}. Les ventes comptent à la date de facture. Rien ne change
        tant que vous ne validez pas ; le nouveau grade commence le jour où vous validez.
      </p>

      <h2>À valider</h2>
      {toConfirm.length === 0 ? (
        <p className="admin-empty">Aucun changement de grade à valider.</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Conseiller</th>
                <th>Grade actuel</th>
                <th>Résultat</th>
                <th />
              </tr>
            </thead>
            <PagedBody>
              {toConfirm.map((status) => (
                <tr key={status.advisorId}>
                  <td>
                    <Link
                      href={`/admin-r/conseillers/${status.advisorId}`}
                      className="admin-table-link"
                    >
                      {status.advisorName}
                    </Link>
                  </td>
                  <td>{GRADE_NAMES[status.grade]}</td>
                  <td>{promotionProgress(status, settings)}</td>
                  <td>
                    {status.below ? (
                      <DemotionForm status={status} />
                    ) : (
                      <PromotionForm status={status} today={today} />
                    )}
                  </td>
                </tr>
              ))}
            </PagedBody>
          </table>
        </div>
      )}

      <section className="admin-section">
        <h2>En progression</h2>
        {others.length === 0 ? (
          <p className="admin-empty">Personne d&apos;autre pour le moment.</p>
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Conseiller</th>
                  <th>Grade actuel</th>
                  <th>Progression</th>
                  <th />
                </tr>
              </thead>
              <PagedBody>
                {others.map((status) => (
                  <tr key={status.advisorId}>
                    <td>
                      <Link
                        href={`/admin-r/conseillers/${status.advisorId}`}
                        className="admin-table-link"
                      >
                        {status.advisorName}
                      </Link>
                    </td>
                    <td>{GRADE_NAMES[status.grade]}</td>
                    <td>
                      {promotionProgress(status, settings)}
                      {status.judgedOn && status.judgedOn > today ? (
                        <div className="admin-muted advisor-table-sub">
                          Premier bilan le {formatDay(status.judgedOn)}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {status.grade === 'conseiller' ? null : (
                        <details>
                          <summary className="admin-table-link">Détail par mois</summary>
                          <PromotionMonths months={status.months} settings={settings} />
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </PagedBody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
