import Link from 'next/link'
import { Plus } from 'lucide-react'
import { listShopClients } from '@/lib/admin/clients'
import { ShopClientsTable } from '@/components/admin/shop-clients-table'

export const metadata = { title: 'Clients' }

export default async function ClientelePage() {
  const clients = await listShopClients()

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Clients</h1>
        <Link href="/admin-r/clientele/nouvelle-vente" className="primary-button">
          <Plus size={17} /> Nouveau client
        </Link>
      </div>
      <ShopClientsTable clients={clients} />
    </div>
  )
}
