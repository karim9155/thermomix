import { COMMISSION_KIND_LABELS, formatAmount, formatMonth } from '@/lib/conseiller/format'
import type { PendingBonus } from '@/lib/conseiller/success-plan-format'
import { PagedBody } from '@/components/console/paged'

/** Bonuses earned but not payable yet, shared by the admin and the advisor. */
export function PendingBonuses({
  bonuses,
  showAdvisor = false,
}: {
  bonuses: PendingBonus[]
  showAdvisor?: boolean
}) {
  if (bonuses.length === 0) return <p className="admin-empty">Aucun bonus en attente.</p>

  return (
    <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Mois</th>
            {showAdvisor ? <th>Conseiller</th> : null}
            <th>Type</th>
            <th>Détail</th>
            <th className="advisor-num">Montant</th>
          </tr>
        </thead>
        <PagedBody>
          {bonuses.map((bonus) => (
            <tr key={bonus.id}>
              <td className="advisor-capitalize">{formatMonth(bonus.month)}</td>
              {showAdvisor ? <td>{bonus.advisorName}</td> : null}
              <td>{COMMISSION_KIND_LABELS[bonus.kind]}</td>
              <td>{bonus.label}</td>
              <td className="advisor-num">{formatAmount(bonus.amount)}</td>
            </tr>
          ))}
        </PagedBody>
      </table>
    </div>
  )
}
