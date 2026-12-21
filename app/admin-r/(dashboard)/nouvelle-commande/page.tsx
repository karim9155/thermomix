import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { listShopClients } from '@/lib/admin/clients'
import { OrderClientPicker, type PickerClient } from '@/components/admin/order-client-picker'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Nouvelle commande' }

/** First step of an order entered by the admin: choosing the client. */
export default async function NouvelleCommandePage() {
  await requireStaffPage('commandes', 'write')
  const clients: PickerClient[] = (await listShopClients()).map((client) => ({
    id: client.id,
    name: client.name,
    telephone: client.telephone,
    ville: client.ville,
    advisorName: client.advisor?.name ?? null,
    orderCount: client.orderCount,
    search: [client.name, ...client.telephones, ...client.emails].join(' ').toLowerCase(),
  }))

  return (
    <div className="admin-page">
      <Link href="/admin-r" className="back-link">
        <ArrowLeft size={16} /> Commandes
      </Link>
      <h1>Nouvelle commande</h1>
      <OrderClientPicker clients={clients} />
    </div>
  )
}
