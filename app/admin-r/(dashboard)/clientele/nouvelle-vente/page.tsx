import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getShopClient } from '@/lib/admin/clients'
import { listProductsAdmin } from '@/lib/admin/products'
import { availableUnits, trackedSkus } from '@/lib/admin/units'
import { ShopSaleForm, type ShopSaleClient, type ShopSaleDevis } from '@/components/admin/shop-sale-form'
import { devisIsValid, getDevis } from '@/lib/invoice/devis'
import { listAdvisors } from '@/lib/conseiller/network'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Nouvelle vente' }

/**
 * A sale entered by the admin. With ?client=<id> it is for that client
 * and their details are prefilled; without, it is for a new client, who
 * appears in the client list as soon as it is saved. With ?devis=<id> it
 * is that devis turned into a sale: client, articles and, while the devis
 * is valid, its prices and discount.
 */
export default async function NouvelleVentePage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; devis?: string }>
}) {
  await requireStaffPage('commandes', 'write')
  const { client: clientParam, devis: devisParam } = await searchParams
  const devis = devisParam ? await getDevis(devisParam) : undefined

  const [products, found, allAdvisors] = await Promise.all([
    listProductsAdmin(),
    clientParam ? getShopClient(clientParam) : Promise.resolve(undefined),
    listAdvisors(),
  ])
  const client = found && !('redirectTo' in found) ? found : undefined

  // Listed by code, as on paper. A suspended advisor can't take a sale.
  const advisors = allAdvisors
    .filter((advisor) => advisor.status !== 'suspendu')
    .map((advisor) => ({ id: advisor.id, code: advisor.matricule, name: `${advisor.prenom} ${advisor.nom}`.trim() }))
    .sort((a, b) => a.code.localeCompare(b.code))
  // The client's own advisor is proposed; the admin can change it.
  const advisorId = advisors.find((advisor) => advisor.id === client?.advisor?.id)?.id ?? ''

  if (devis?.orderReference) {
    return (
      <div className="admin-page">
        <Link href={`/admin-r/devis/${devis.id}`} className="back-link">
          <ArrowLeft size={16} /> Retour au devis
        </Link>
        <h1>Devis N° {devis.number}</h1>
        <p className="admin-empty">
          Ce devis est déjà converti en vente :{' '}
          <Link href={`/admin-r/livraisons/${devis.orderReference}`} className="admin-table-link">
            {devis.orderReference}
          </Link>
          .
        </p>
      </div>
    )
  }

  // Serials on the shelf for the products stocked by serial number.
  const tracked = await trackedSkus()
  const shelf = await availableUnits([...tracked])

  const request = devis?.document.request
  const initialClient: ShopSaleClient | null = request
    ? {
        clientId: request.clientId,
        name: `${request.prenom} ${request.nom}`.trim(),
        prenom: request.prenom,
        nom: request.nom,
        telephone: request.telephone,
        email: request.email,
        cinMf: request.cinMf,
        adresse: request.adresse,
        ville: request.ville,
        gouvernorat: request.gouvernorat,
        codePostal: '',
        advisorId,
      }
    : client
    ? {
        // Only an account is linked by id; a guest client is matched again
        // by phone number when the sale is read back.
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
        codePostal: client.contact.codePostal,
        advisorId,
      }
    : null

  const fromDevis: ShopSaleDevis | null = devis
    ? (() => {
        const valid = devisIsValid(devis)
        return {
          id: devis.id,
          number: devis.number,
          valid,
          deliveryMethod: devis.document.deliveryMethod,
          items: devis.document.request.items,
          discountTTC: valid ? devis.document.discountTTC : 0,
          prices: valid
            ? Object.fromEntries(devis.document.lines.map((line) => [line.sku, line.priceTTC]))
            : {},
        }
      })()
    : null

  const backHref = devis
    ? `/admin-r/devis/${devis.id}`
    : client
      ? `/admin-r/clientele/${client.id}`
      : '/admin-r/clientele'

  return (
    <div className="admin-page">
      <Link href={backHref} className="back-link">
        <ArrowLeft size={16} />{' '}
        {devis ? 'Retour au devis' : client ? `Retour à ${client.name}` : 'Retour aux clients'}
      </Link>
      <h1>
        {devis
          ? `Nouvelle vente · devis N° ${devis.number}`
          : client
            ? `Nouvelle vente · ${client.name}`
            : 'Nouvelle vente · nouveau client'}
      </h1>
      <ShopSaleForm
        client={initialClient}
        devis={fromDevis}
        advisors={advisors}
        products={products
          .filter((product) => !product.isArchived)
          .map((product) => ({
            sku: product.sku,
            name: product.name,
            priceTTC: product.priceTTC,
            stockQuantity: product.stockQuantity,
            ...(tracked.has(product.sku)
              ? {
                  serials: (shelf.get(product.sku) ?? []).map((unit) => ({
                    id: unit.id,
                    serialNumber: unit.serialNumber,
                  })),
                }
              : {}),
          }))}
      />
    </div>
  )
}
