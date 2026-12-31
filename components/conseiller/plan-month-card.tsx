import { COMMISSION_KIND_LABELS, formatAmount, formatMonth } from '@/lib/conseiller/format'
import type { PlanMonth } from '@/lib/conseiller/success-plan-format'

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`

/** The month under way under the plan, shared by the advisor and the admin. */
export function PlanMonthCard({ month }: { month: PlanMonth }) {
  const { amounts } = month
  const active = month.toActive === 0
  const total = month.earned.reduce((sum, line) => sum + line.amount, 0)
  const stepsWaiting = month.stepsReached - month.stepsPaid

  const rates = [
    amounts.saleBonus > 0 ? `${formatAmount(amounts.saleBonus)} par vente` : null,
    amounts.stepBonus > 0
      ? `${formatAmount(amounts.stepBonus)} toutes les ${amounts.stepSales} ventes`
      : null,
    amounts.recruitmentBonus > 0
      ? `${formatAmount(amounts.recruitmentBonus)} par recrue active`
      : null,
    amounts.teamSaleBonus > 0 ? `${formatAmount(amounts.teamSaleBonus)} par vente d'équipe` : null,
  ].filter(Boolean)

  return (
    <section className="admin-card">
      <div className="admin-section-heading">
        <h2>Bonus du mois : {formatMonth(month.month)}</h2>
        <span className={`admin-badge ${active ? 'badge-green' : 'badge-amber'}`}>
          {active ? 'Actif' : 'Pas encore actif'}
        </span>
      </div>
      <p className="admin-muted advisor-help">
        {active
          ? 'Les bonus de ce mois sont versés dès que les ventes sont entièrement payées.'
          : `Encore ${plural(month.toActive, 'vente')} à facturer ce mois pour être actif. Sans cela, les bonus du mois attendent.`}
      </p>

      <dl className="admin-def-list advisor-facts">
        <div>
          <dt>Thermomix vendus</dt>
          <dd>
            {month.sold}
            {month.unpaid > 0 ? (
              <span className="admin-muted"> dont {month.unpaid} à finir d&apos;encaisser</span>
            ) : null}
          </dd>
        </div>
        {amounts.stepBonus > 0 ? (
          <div>
            <dt>Prochain palier</dt>
            <dd>
              Encore {plural(month.toNextStep, 'vente')} pour {formatAmount(amounts.stepBonus)}
              {stepsWaiting > 0 ? (
                <div className="admin-muted advisor-table-sub">
                  {plural(stepsWaiting, 'palier')} en attente de paiement des ventes
                </div>
              ) : null}
            </dd>
          </div>
        ) : null}
        {month.earned.map((line) => (
          <div key={line.kind}>
            <dt>{COMMISSION_KIND_LABELS[line.kind]}</dt>
            <dd>{formatAmount(line.amount)}</dd>
          </div>
        ))}
        <div>
          <dt>Bonus gagnés</dt>
          <dd>
            <strong>{formatAmount(total)}</strong>
          </dd>
        </div>
      </dl>
      <p className="admin-muted advisor-help advisor-section-gap">
        Ce grade rapporte : {rates.join(', ')}.
      </p>
    </section>
  )
}
