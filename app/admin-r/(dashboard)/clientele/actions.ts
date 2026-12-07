'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { ZodError } from 'zod'
import { requireAdmin } from '@/lib/admin/guard'
import { createShopSale, type ShopSaleInput } from '@/lib/admin/shop-sales'
import { clientIdForOrder } from '@/lib/admin/clients'

export type ShopSaleState = { error?: string }

/**
 * Records a sale entered by the admin, then opens the client's page with
 * the receipt ready to download. Returns only on error: success redirects.
 */
export async function createShopSaleAction(input: ShopSaleInput): Promise<ShopSaleState> {
  let reference: string
  try {
    const admin = await requireAdmin()
    reference = await createShopSale(input, admin.id)
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0]?.message ?? 'Données invalides.' }
    }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r')
  revalidatePath('/admin-r/clientele')
  revalidatePath('/admin-r/produits')

  const clientId = clientIdForOrder({
    userId: input.clientId ? input.clientId.slice(2) : null,
    telephone: input.telephone,
    reference,
  })
  redirect(`/admin-r/clientele/${clientId}?vente=${reference}`)
}
