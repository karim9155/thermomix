import Link from 'next/link'
import { Plus } from 'lucide-react'
import { listDevis } from '@/lib/invoice/devis'
import { formatAmount } from '@/lib/invoice/compute'
import { DevisStatusBadge } from '@/components/admin/devis-status-badge'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'

export const metadata = { title: 'Devis' }

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Africa/Tunis',
})

export default async function DevisListPage() {
  const staff = await requireStaffPage('devis')
  const devis = await listDevis()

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

      {devis.length === 0 ? (
        <p className="admin-empty">Aucun devis pour le moment.</p>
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
            <tbody>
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
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
