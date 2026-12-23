import Link from 'next/link'
import { EFFECT_FILTERS, listAllEffects } from '@/lib/admin/effects'
import { EffectStatusBadge, formatDay } from '@/components/admin/effect-badge'
import { formatPrice } from '@/lib/product-format'
import { requireStaffPage } from '@/lib/admin/guard'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Échéances' }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const dayParam = (value?: string) => (value && DAY.test(value) ? value : '')

/**
 * Every bill of exchange (kimbiala) of the ventes par facilité, by due
 * date. Opens on the ones due or bounced — what needs chasing — with the
 * other views a tab away. Cashing is done from the sale's own page.
 */
export default async function EcheancesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtre?: string; q?: string; du?: string; au?: string }>
}) {
  await requireStaffPage('echeances')
  const { filtre, q = '', du, au } = await searchParams
  const from = dayParam(du)
  const to = dayParam(au)
  const needle = q.trim().toLowerCase()
  const filter = EFFECT_FILTERS.find((item) => item.key === filtre) ?? EFFECT_FILTERS[0]
  const effects = (await listAllEffects()).filter(
    (effect) =>
      (!from || effect.dueDate >= from) &&
      (!to || effect.dueDate <= to) &&
      (!needle ||
        [effect.clientName, effect.telephone, effect.orderReference, effect.effectNumber]
          .join('|')
          .toLowerCase()
          .includes(needle)),
  )
  const kept = new URLSearchParams(Object.entries({ q, du: from, au: to }).filter(([, value]) => value))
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
              href={`/admin-r/echeances?${new URLSearchParams([['filtre', item.key], ...kept])}`}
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

      <form key={`${filter.key}|${kept}`} method="get" action="/admin-r/echeances" className="period-picker-range list-form">
          <input type="hidden" name="filtre" value={filter.key} />
          <label>
            Recherche
            <input name="q" defaultValue={q} placeholder="Client, téléphone, commande ou N° effet" size={34} />
          </label>
          <label>
            Échéance du
            <input type="date" name="du" defaultValue={from} />
          </label>
          <label>
            Au
            <input type="date" name="au" defaultValue={to} />
          </label>
          <button type="submit" className="outline-button advisor-small-button">Filtrer</button>
          {kept.size > 0 ? <Link href={`/admin-r/echeances?filtre=${filter.key}`} className="list-reset">Effacer les filtres</Link> : null}
      </form>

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
            <PagedBody resetKey={`${filter.key}|${kept}`}>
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
            </PagedBody>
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
