import {
  currentPrice,
  daysLeft,
  earningProgramStage,
  type EarningProgram,
} from '@/lib/conseiller/earning-program'
import { formatAmount } from '@/lib/conseiller/format'
import { formatDay } from '@/components/conseiller/sale-summary'

/** A newcomer's own view of their Earning Program. */
export function EarningProgramCard({ program, today }: { program: EarningProgram; today: string }) {
  const { sold, paid, goal, fullPrice, lastDay } = program
  const stage = earningProgramStage(program, today)
  const price = currentPrice(fullPrice, goal, sold)
  const left = lastDay ? daysLeft(lastDay, today) : 0

  return (
    <section className="admin-card">
      <h2>Mon Earning Program</h2>
      <p className="admin-muted advisor-help">
        {stage === 'attente'
          ? `Vendez ${goal} Thermomix et le vôtre est offert. Le compte à rebours commence à votre premier atelier effectué.`
          : stage === 'objectif'
            ? 'Objectif atteint, bravo ! Votre Thermomix est offert.'
            : stage === 'termine'
              ? `Votre programme s'est terminé le ${formatDay(lastDay!)}. L'administration va vous contacter.`
              : `Vendez ${goal} Thermomix avant le ${formatDay(lastDay!)} inclus et le vôtre est offert.`}
      </p>

      <ul className="advisor-progress-list">
        <li>
          <div className="advisor-progress-head">
            <span>Thermomix vendus</span>
            <strong>
              {sold} / {goal}
            </strong>
          </div>
          <div className="advisor-progress-bar" aria-hidden="true">
            <span style={{ width: `${Math.round((sold / goal) * 100)}%` }} />
          </div>
        </li>
      </ul>

      <dl className="admin-def-list">
        {stage === 'en_cours' ? (
          <div>
            <dt>Temps restant</dt>
            <dd>
              {left} jour{left > 1 ? 's' : ''}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Prix de votre Thermomix aujourd&apos;hui</dt>
          <dd>{price === 0 ? 'Offert' : formatAmount(price)}</dd>
        </div>
      </dl>

      {sold > paid ? (
        <p className="admin-muted advisor-help advisor-section-gap">
          {sold - paid} vente{sold - paid > 1 ? 's' : ''} à finir d&apos;encaisser avant de recevoir
          votre Thermomix.
        </p>
      ) : null}
      {program.hasLegalStatus ? null : (
        <p className="admin-muted advisor-help">
          Pensez à votre statut juridique : le matricule fiscal ou le R.N.E est nécessaire pour
          devenir Conseiller.
        </p>
      )}
    </section>
  )
}
