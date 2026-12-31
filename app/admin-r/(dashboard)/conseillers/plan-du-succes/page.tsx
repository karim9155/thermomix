import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { getSuccessPlan, listPendingBonuses } from '@/lib/conseiller/success-plan'
import { earningProgramPrices } from '@/lib/conseiller/earning-program'
import { formatAmount, formatMonth } from '@/lib/conseiller/format'
import {
  PlanAmountsForm,
  PlanLaunchForm,
  PlanSettingsForm,
} from '@/components/admin/success-plan-forms'
import { PendingBonuses } from '@/components/conseiller/pending-bonuses'
import { todayInTunis } from '@/lib/conseiller/sales'
import { WriteArea } from '@/components/admin/write-area'

export const metadata = { title: 'Plan du succès' }

export default async function PlanDuSuccesPage() {
  const staff = await requireStaffPage('plan')
  const [plan, pending] = await Promise.all([getSuccessPlan(), listPendingBonuses()])

  return (
    <div className="admin-page">
      <Link href="/admin-r/conseillers/grades" className="back-link">
        <ArrowLeft size={16} /> Retour aux grades
      </Link>
      <h1>Plan du succès</h1>

      {plan ? (
        <WriteArea allowed={can(staff, 'plan', 'write')}>
          <p className="admin-muted advisor-help">
            {plan.started ? (
              <>
                <span className="admin-badge badge-green">En cours</span> Depuis{' '}
                {formatMonth(plan.startsOn!)}.
              </>
            ) : (
              <>
                <span className="admin-badge badge-amber">
                  {plan.startsOn ? `Démarre en ${formatMonth(plan.startsOn)}` : 'Pas encore lancé'}
                </span>{' '}
                Ces montants ne s&apos;appliquent à personne pour le moment. Les primes actuelles
                restent celles de{' '}
                <Link href="/admin-r/remuneration" className="admin-table-link">
                  Rémunération
                </Link>
                .
              </>
            )}
          </p>

          {plan.started ? (
            <section className="admin-card plan-block">
              <h2>Bonus en attente</h2>
              <p className="admin-muted advisor-help">
                Gagnés pendant un mois sans vente personnelle. Ils sont versés avec le prochain mois
                où le conseiller vend.
              </p>
              <PendingBonuses bonuses={pending} showAdvisor />
            </section>
          ) : (
            <section className="admin-card plan-block">
              <h2>Lancement</h2>
              <p className="admin-muted advisor-help">
                Les ventes facturées à partir de ce mois suivront le plan ; les précédentes gardent
                les primes actuelles. Fixer la date rend les quatre grades disponibles, pour les
                attribuer avant le démarrage.
              </p>
              <PlanLaunchForm startsOn={plan.startsOn} today={todayInTunis()} />
            </section>
          )}

          <section className="admin-card">
            <h2>Bonus par grade</h2>
            <p className="admin-muted advisor-help">
              0 = pas de bonus. Un Newcomer ne touche pas de bonus : il gagne son Thermomix avec
              l&apos;Earning Program.
              {plan.started ? ' Un changement s’applique à partir du mois prochain.' : null}
            </p>
            <PlanAmountsForm grades={plan.grades} />
          </section>

          <div className="advisor-two-columns advisor-section-gap">
            <section className="admin-card">
              <h2>Activité, Earning Program et promotions</h2>
              <PlanSettingsForm settings={plan.settings} locked={plan.started} />
            </section>

            <section className="admin-card">
              <h2>Prix restant pour le Newcomer</h2>
              <p className="admin-muted advisor-help">
                Ce qu&apos;il paie pour son Thermomix s&apos;il s&apos;arrête après chaque vente.
              </p>
              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Ventes</th>
                      <th className="advisor-num">Nouveau prix</th>
                    </tr>
                  </thead>
                  <tbody>
                    {earningProgramPrices(plan.settings.epPrice, plan.settings.epSales).map(
                      (price, index) => (
                        <tr key={index}>
                          <td>{index + 1}</td>
                          <td className="advisor-num">{formatAmount(price)}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </WriteArea>
      ) : (
        <p className="admin-empty">
          La base de données n&apos;est pas encore prête : lancez la migration
          0043_success_plan.sql.
        </p>
      )}
    </div>
  )
}
