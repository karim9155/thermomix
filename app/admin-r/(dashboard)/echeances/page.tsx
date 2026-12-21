import Link from 'next/link'
import { EFFECT_FILTERS, listAllEffects } from '@/lib/admin/effects'
import { EffectStatusBadge, formatDay } from '@/components/admin/effect-badge'
import { formatPrice } from '@/lib/product-format'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Échéances' }

/**
 * Every bill of exchange (kimbiala) of the ventes par facilité, by due
 * date. Opens on the ones due or bounced — what needs chasing — with the
 * other views a tab away. Cashing is done from the sale's own page.
 */
export default async function EcheancesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtre?: string }>
}) {
  await requireStaffPage('echeances')
  const { filtre } = await searchParams
  const filter = EFFECT_FILTERS.find((item) => item.key === filtre) ?? EFFECT_FILTERS[0]
  const effects = await listAllEffects()
  const shown = effects.filter((effect) => filter.statuses.includes(effect.status))
  const total = shown.reduce((sum, effect) => sum + effect.amount, 0)

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Échéances</h1>
      </div>

      <div className="admin-filter-row">
        <div className="admin-tabs">
          {EFFECT_FILTERS.map((item) => (
            <Link
              key={item.key}
              href={`/admin-r/echeances?filtre=${item.key}`}
              className={item.key === filter.key ? 'admin-tab active' : 'admin-tab'}
            >
              {item.label}{' '}
              <span className="admin-tab-count">
                {effects.filter((effect) => item.statuses.includes(effect.status)).length}
              </span>
            </Link>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="admin-empty">Aucun effet ici.</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Échéance</th>
                <th>N° effet</th>
                <th>Client</th>
                <th>Vente</th>
                <th>Montant</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((effect) => (
                <tr key={effect.id}>
                  <td>{formatDay(effect.dueDate)}</td>
                  <td>{effect.effectNumber}</td>
                  <td>
                    {effect.clientName}
                    <span className="admin-muted devis-phone">{effect.telephone}</span>
                  </td>
                  <td>
                    <Link href={`/admin-r/livraisons/${effect.orderReference}`} className="admin-table-link">
                      {effect.orderReference}
                    </Link>
                  </td>
                  <td>{formatPrice(effect.amount)}</td>
                  <td>
                    <EffectStatusBadge effect={effect} />
                    {effect.status === 'impaye' && effect.rejectNote ? (
                      <span className="admin-muted devis-phone">{effect.rejectNote}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total</td>
                <td colSpan={2}>
                  <strong>{formatPrice(total)}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
