import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getShopClient } from '@/lib/admin/clients'
import { listProductsAdmin } from '@/lib/admin/products'
import { DEFAULT_VALIDITY_DAYS } from '@/lib/invoice/devis'
import { DevisForm } from '@/components/admin/devis-form'
import type { ShopSaleClient } from '@/components/admin/shop-sale-form'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Nouveau devis' }

/** A devis; with ?client=<id> for that client, their details prefilled. */
export default async function NouveauDevisPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>
}) {
  await requireStaffPage('devis', 'write')
  const { client: clientParam } = await searchParams

  const [products, found] = await Promise.all([
    listProductsAdmin(),
    clientParam ? getShopClient(clientParam) : Promise.resolve(undefined),
  ])
  const client = found && !('redirectTo' in found) ? found : undefined

  const initialClient: ShopSaleClient | null = client
    ? {
        clientId: client.id.startsWith('a-') ? client.id : '',
        name: client.name,
        prenom: client.contact.prenom,
        nom: client.contact.nom,
        telephone: client.telephone,
        email: client.email ?? '',
        cinMf: client.cinMf ?? '',
        adresse: client.contact.adresse,
        ville: client.contact.ville,
        gouvernorat: client.contact.gouvernorat,
        // Asked for on the sale, not on the devis.
        codePostal: '',
        advisorId: '',
      }
    : null

  const backHref = client ? `/admin-r/clientele/${client.id}` : '/admin-r/devis'

  return (
    <div className="admin-page">
      <Link href={backHref} className="back-link">
        <ArrowLeft size={16} /> {client ? `Retour à ${client.name}` : 'Retour aux devis'}
      </Link>
      <h1>{client ? `Nouveau devis · ${client.name}` : 'Nouveau devis'}</h1>
      <DevisForm
        client={initialClient}
        defaultValidityDays={DEFAULT_VALIDITY_DAYS}
        products={products
          .filter((product) => !product.isArchived)
          .map((product) => ({
            sku: product.sku,
            name: product.name,
            priceTTC: product.priceTTC,
            category: product.category,
          }))}
      />
    </div>
  )
}
