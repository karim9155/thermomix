import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import {
  currentPrice,
  daysLeft,
  earningProgramStage,
  type EarningProgram,
} from '@/lib/conseiller/earning-program'
import { listClosedEarningPrograms, listEarningPrograms } from '@/lib/conseiller/earning-programs'
import { getSuccessPlan } from '@/lib/conseiller/success-plan'
import { todayInTunis } from '@/lib/conseiller/sales'
import { dateFormatter, formatAmount } from '@/lib/conseiller/format'
import { formatDay } from '@/components/conseiller/sale-summary'
import { EarningProgramForm } from '@/components/admin/earning-program-form'
import { WriteArea } from '@/components/admin/write-area'
import { PagedBody } from '@/components/console/paged'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'

export const metadata = { title: 'Earning Program' }

function StageBadge({ program, today }: { program: EarningProgram; today: string }) {
  if (program.abandoned) return <span className="admin-badge badge-red">Abandonné</span>
  switch (earningProgramStage(program, today)) {
    case 'attente':
      return <span className="admin-badge badge-amber">Premier atelier attendu</span>
    case 'objectif':
      return <span className="admin-badge badge-green">Objectif atteint</span>
    case 'termine':
      return <span className="admin-badge badge-red">Délai dépassé</span>
    case 'en_cours': {
      const left = daysLeft(program.lastDay!, today)
      return (
        <span className="admin-badge badge-green">
          {left} jour{left > 1 ? 's' : ''} restant{left > 1 ? 's' : ''}
        </span>
      )
    }
  }
}

export default async function EarningProgramPage() {
  const staff = await requireStaffPage('conseillers')
  const [plan, programs, closed] = await Promise.all([
    getSuccessPlan(),
    listEarningPrograms(),
    listClosedEarningPrograms(),
  ])
  const today = todayInTunis()

  return (
    <div className="admin-page">
      <WriteArea allowed={can(staff, 'conseillers', 'write')}>
        <Link href="/admin-r/conseillers" className="back-link">
          <ArrowLeft size={16} /> Retour aux conseillers
        </Link>
        <h1>Earning Program</h1>
        {plan ? (
          <p className="admin-muted advisor-help">
            Un Newcomer a {plan.settings.epDays} jours après son premier atelier effectué pour
            vendre {plan.settings.epSales} Thermomix et recevoir le sien. S&apos;il s&apos;arrête
            avant, il l&apos;achète au prix réduit. Les ventes comptent à la date de facture ; elles
            doivent être entièrement payées pour terminer le programme.
          </p>
        ) : null}
        {plan && !plan.started ? (
          <p className="admin-muted advisor-help">
            Le Plan du succès n&apos;a pas démarré : aucun programme ne court pour le moment.
          </p>
        ) : null}

        {programs.length === 0 ? (
          <p className="admin-empty">Aucun Newcomer pour le moment.</p>
        ) : (
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Newcomer</th>
                  <th>État</th>
                  <th>Dernier jour</th>
                  <th className="advisor-num">Ventes</th>
                  <th className="advisor-num">Prix actuel</th>
                  <th />
                </tr>
              </thead>
              <PagedBody>
                {programs.map((program) => (
                  <tr key={program.advisorId}>
                    <td>
                      <Link
                        href={`/admin-r/conseillers/${program.advisorId}`}
                        className="admin-table-link"
                      >
                        {program.advisorName}
                      </Link>
                      {program.hasLegalStatus ? null : (
                        <div className="admin-muted advisor-table-sub">
                          Statut juridique manquant
                        </div>
                      )}
                    </td>
                    <td>
                      <StageBadge program={program} today={today} />
                    </td>
                    <td>{program.lastDay ? formatDay(program.lastDay) : '—'}</td>
                    <td className="advisor-num">
                      {program.sold} / {program.goal}
                      {program.sold > program.paid ? (
                        <div className="admin-muted advisor-table-sub">
                          dont {program.sold - program.paid} à encaisser
                        </div>
                      ) : null}
                    </td>
                    <td className="advisor-num">
                      {formatAmount(currentPrice(program.fullPrice, program.goal, program.sold))}
                    </td>
                    <td>
                      {plan?.started ? (
                        <details>
                          <summary className="admin-table-link">Terminer</summary>
                          <EarningProgramForm program={program} />
                        </details>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </PagedBody>
            </table>
          </div>
        )}

        {closed.length > 0 ? (
          <section className="admin-section">
            <h2>Programmes terminés</h2>
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Conseiller</th>
                    <th>Issue</th>
                    <th className="advisor-num">Ventes</th>
                    <th className="advisor-num">Prix fixé</th>
                    <th>Commande</th>
                    <th>Terminé le</th>
                  </tr>
                </thead>
                <PagedBody>
                  {closed.map((entry) => (
                    <tr key={entry.advisorId}>
                      <td>
                        <Link
                          href={`/admin-r/conseillers/${entry.advisorId}`}
                          className="admin-table-link"
                        >
                          {entry.advisorName}
                        </Link>
                      </td>
                      <td>{entry.outcome === 'gagne' ? 'Thermomix offert' : 'Thermomix acheté'}</td>
                      <td className="advisor-num">{entry.sales}</td>
                      <td className="advisor-num">{formatAmount(entry.price ?? 0)}</td>
                      <td>{entry.orderReference ?? '—'}</td>
                      <td>{dateFormatter.format(new Date(entry.closedAt))}</td>
                    </tr>
                  ))}
                </PagedBody>
              </table>
            </div>
          </section>
        ) : null}
      </WriteArea>
    </div>
  )
}
