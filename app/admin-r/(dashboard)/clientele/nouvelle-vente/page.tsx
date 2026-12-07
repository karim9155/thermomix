import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getShopClient } from '@/lib/admin/clients'
import { listProductsAdmin } from '@/lib/admin/products'
import { ShopSaleForm, type ShopSaleClient } from '@/components/admin/shop-sale-form'

export const metadata = { title: 'Nouvelle vente' }

/**
 * A sale entered by the admin. With ?client=<id> it is for that client
 * and their details are prefilled; without, it is for a new client, who
 * appears in the client list as soon as it is saved.
 */
export default async function NouvelleVentePage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>
}) {
  const { client: clientParam } = await searchParams

  const [products, found] = await Promise.all([
    listProductsAdmin(),
    clientParam ? getShopClient(clientParam) : Promise.resolve(undefined),
  ])
  const client = found && !('redirectTo' in found) ? found : undefined

  const initialClient: ShopSaleClient | null = client
    ? {
        // Only an account is linked by id; a guest client is matched again
        // by phone number when the sale is read back.
        clientId: client.id.startsWith('a-') ? client.id : '',
        name: client.name,
        prenom: client.contact.prenom,
        nom: client.contact.nom,
        telephone: client.telephone,
        email: client.email ?? '',
        adresse: client.contact.adresse,
        ville: client.contact.ville,
        gouvernorat: client.contact.gouvernorat,
      }
    : null

  const backHref = client ? `/admin-r/clientele/${client.id}` : '/admin-r/clientele'

  return (
    <div className="admin-page">
      <Link href={backHref} className="back-link">
        <ArrowLeft size={16} /> {client ? `Retour à ${client.name}` : 'Retour aux clients'}
      </Link>
      <h1>{client ? `Nouvelle vente · ${client.name}` : 'Nouvelle vente · nouveau client'}</h1>
      <ShopSaleForm
        client={initialClient}
        products={products
          .filter((product) => !product.isArchived)
          .map((product) => ({
            sku: product.sku,
            name: product.name,
            priceTTC: product.priceTTC,
            stockQuantity: product.stockQuantity,
          }))}
      />
    </div>
  )
}
