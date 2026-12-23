import Link from 'next/link'
import { Plus } from 'lucide-react'
import { listDevis } from '@/lib/invoice/devis'
import { formatAmount } from '@/lib/invoice/compute'
import { DevisStatusBadge } from '@/components/admin/devis-status-badge'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Devis' }

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Africa/Tunis',
})

const DAY = /^\d{4}-\d{2}-\d{2}$/
const dayParam = (value?: string) => (value && DAY.test(value) ? value : '')

const tunisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' })

export default async function DevisListPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; statut?: string; du?: string; au?: string }>
}) {
  const staff = await requireStaffPage('devis')
  const { q = '', statut = '', du, au } = await searchParams
  const from = dayParam(du)
  const to = dayParam(au)
  const needle = q.trim().toLowerCase()
  const all = await listDevis()
  const devis = all.filter((item) => {
    const day = tunisDay.format(new Date(item.issuedAt))
    return (
      (!statut || item.status === statut) &&
      (!from || day >= from) &&
      (!to || day <= to) &&
      (!needle ||
        [item.number, item.clientName, item.telephone, item.orderReference].join('|').toLowerCase().includes(needle))
    )
  })
  const filtered = Boolean(needle || statut || from || to)

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Devis</h1>
        {can(staff, 'devis', 'write') ? (
          <Link href="/admin-r/devis/nouveau" className="primary-button">
            <Plus size={17} /> Nouveau devis
          </Link>
        ) : null}
      </div>

      <form key={[q, statut, from, to].join('|')} method="get" action="/admin-r/devis" className="period-picker-range list-form">
          <label>
            Recherche
            <input name="q" defaultValue={q} placeholder="N°, client, téléphone ou commande" size={32} />
          </label>
          <label>
            Statut
            <select name="statut" defaultValue={statut}>
              <option value="">Tous</option>
              <option value="en_attente">En attente</option>
              <option value="converti">Convertis en vente</option>
              <option value="expire">Expirés</option>
            </select>
          </label>
          <label>
            Du
            <input type="date" name="du" defaultValue={from} />
          </label>
          <label>
            Au
            <input type="date" name="au" defaultValue={to} />
          </label>
          <button type="submit" className="outline-button advisor-small-button">Filtrer</button>
          {filtered ? <Link href="/admin-r/devis" className="list-reset">Effacer les filtres</Link> : null}
      </form>

      {devis.length === 0 ? (
        <p className="admin-empty">{filtered ? 'Aucun devis ne correspond.' : 'Aucun devis pour le moment.'}</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>N°</th>
                <th>Date</th>
                <th>Client</th>
                <th>Total TTC</th>
                <th>Valable jusqu’au</th>
                <th>Statut</th>
              </tr>
            </thead>
            <PagedBody resetKey={[q, statut, from, to].join('|')}>
              {devis.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/admin-r/devis/${item.id}`} className="admin-table-link">
                      {item.number}
                    </Link>
                  </td>
                  <td>{dateFormatter.format(new Date(item.issuedAt))}</td>
                  <td>
                    {item.clientName}
                    <span className="admin-muted devis-phone">{item.telephone}</span>
                  </td>
                  <td>{formatAmount(item.totalTTC)} TND</td>
                  <td>{dateFormatter.format(new Date(`${item.validUntil}T12:00:00Z`))}</td>
                  <td>
                    <DevisStatusBadge status={item.status} />
                    {item.orderReference ? (
                      <Link href={`/admin-r/livraisons/${item.orderReference}`} className="admin-table-link devis-order-link">
                        {item.orderReference}
                      </Link>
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
