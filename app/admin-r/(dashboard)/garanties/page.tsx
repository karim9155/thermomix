import Link from 'next/link'
import { listWarranties } from '@/lib/admin/warranty'
import type { WarrantyStatus } from '@/lib/admin/warranty-format'
import { WarrantyBadge } from '@/components/admin/warranty-badge'
import { formatDay } from '@/components/admin/effect-badge'
import { requireStaffPage } from '@/lib/admin/guard'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Garanties' }

const FILTERS: { key: string; label: string; statuses: WarrantyStatus[] }[] = [
  { key: 'tous', label: 'Toutes', statuses: ['active', 'bientot', 'expiree'] },
  { key: 'active', label: 'Sous garantie', statuses: ['active', 'bientot'] },
  { key: 'bientot', label: 'Expirent bientôt', statuses: ['bientot'] },
  { key: 'expiree', label: 'Expirées', statuses: ['expiree'] },
]

const DAY = /^\d{4}-\d{2}-\d{2}$/
const dayParam = (value?: string) => (value && DAY.test(value) ? value : '')

function normalize(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '')
}

/**
 * Every machine sold, by serial number: the product, the client, the
 * sale it came from and its warranty from the sale date. Search by
 * serial, client, phone or order reference — what a client calling about
 * a fault will give.
 */
export default async function GarantiesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filtre?: string; du?: string; au?: string }>
}) {
  await requireStaffPage('garanties')
  const { q = '', filtre, du, au } = await searchParams
  const from = dayParam(du)
  const to = dayParam(au)
  const filter = FILTERS.find((item) => item.key === filtre) ?? FILTERS[0]
  const warranties = await listWarranties()
  const needle = normalize(q)
  const matching = warranties.filter(
    (w) =>
      (!from || w.startsOn >= from) &&
      (!to || w.startsOn <= to) &&
      (!needle ||
        [w.serialNumber, w.clientName, w.telephone, w.orderReference].some((value) => normalize(value).includes(needle))),
  )
  const kept = new URLSearchParams(Object.entries({ q, du: from, au: to }).filter(([, value]) => value))
  const shown = matching.filter((w) => filter.statuses.includes(w.status))

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Garanties</h1>
      </div>

      <div className="admin-filter-row">
        <div className="admin-tabs">
          {FILTERS.map((item) => (
            <Link
              key={item.key}
              href={`/admin-r/garanties?${new URLSearchParams([['filtre', item.key], ...kept])}`}
              className={item.key === filter.key ? 'admin-tab active' : 'admin-tab'}
            >
              {item.label}{' '}
              <span className="admin-tab-count">{matching.filter((w) => item.statuses.includes(w.status)).length}</span>
            </Link>
          ))}
        </div>
      </div>

      <form key={`${filter.key}|${kept}`} method="get" action="/admin-r/garanties" className="period-picker-range list-form">
          <input type="hidden" name="filtre" value={filter.key} />
          <label>
            Recherche
            <input name="q" defaultValue={q} placeholder="N° de série, client, téléphone ou commande" size={38} />
          </label>
          <label>
            Vendu du
            <input type="date" name="du" defaultValue={from} />
          </label>
          <label>
            Au
            <input type="date" name="au" defaultValue={to} />
          </label>
          <button type="submit" className="outline-button advisor-small-button">Filtrer</button>
          {kept.size > 0 ? <Link href={`/admin-r/garanties?filtre=${filter.key}`} className="list-reset">Effacer les filtres</Link> : null}
      </form>

      {shown.length === 0 ? (
        <p className="admin-empty">{kept.size > 0 ? 'Aucun appareil ne correspond.' : 'Aucun appareil vendu ici.'}</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>N° de série</th>
                <th>Produit</th>
                <th>Client</th>
                <th>Vente</th>
                <th>Vendu le</th>
                <th>Garantie jusqu’au</th>
                <th>Statut</th>
              </tr>
            </thead>
            <PagedBody resetKey={`${filter.key}|${kept}`}>
              {shown.map((w) => (
                <tr key={w.unitId}>
                  <td>
                    <strong>{w.serialNumber}</strong>
                  </td>
                  <td>{w.productName}</td>
                  <td>
                    {w.clientName}
                    <span className="admin-muted devis-phone">{w.telephone}</span>
                  </td>
                  <td>
                    <Link href={`/admin-r/livraisons/${w.orderReference}`} className="admin-table-link">
                      {w.orderReference}
                    </Link>
                  </td>
                  <td>{formatDay(w.startsOn)}</td>
                  <td>
                    {formatDay(w.endsOn)}
                    <span className="admin-muted devis-phone">{w.months} mois</span>
                  </td>
                  <td>
                    <WarrantyBadge warranty={w} />
                    {w.status !== 'expiree' ? (
                      <span className="admin-muted devis-phone">{w.daysLeft} j restants</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </PagedBody>
          </table>
        </div>
      )}
    </div>
  )
}
