import { formatMonth } from '@/lib/conseiller/format'
import type { PlanSettings, PromotionStatus } from '@/lib/conseiller/success-plan-format'

/** Month by month against the Team Leader figures (JTL and TL). */
export function PromotionMonths({
  months,
  settings,
}: {
  months: PromotionStatus['months']
  settings: PlanSettings
}) {
  return (
    <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Mois</th>
            <th className="advisor-num">Ventes</th>
            <th className="advisor-num">Recrues</th>
            <th>Objectif</th>
          </tr>
        </thead>
        <tbody>
          {months.map((month) => (
            <tr key={month.month}>
              <td className="advisor-capitalize">{formatMonth(month.month)}</td>
              <td className="advisor-num">
                {month.sales} / {settings.tlSales}
              </td>
              <td className="advisor-num">
                {month.recruits} / {settings.tlRecruits}
              </td>
              <td>{month.met ? <span className="admin-badge badge-green">Atteint</span> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
