'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z, ZodError } from 'zod'
import { requireStaff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { createShopSale, type ShopSaleInput } from '@/lib/admin/shop-sales'
import { clientIdForOrder, getShopClient } from '@/lib/admin/clients'
import { reassignClient } from '@/lib/conseiller/clients'
import { reassignCustomerAttribution } from '@/lib/conseiller/affiliation'

export type ShopSaleState = { error?: string }

/**
 * Records a sale entered by the admin, then opens the client's page with
 * the receipt ready to download. Returns only on error: success redirects.
 */
export async function createShopSaleAction(input: ShopSaleInput): Promise<ShopSaleState> {
  let reference: string
  try {
    // A shop sale is an order: it needs write on Commandes, not Clients.
    const admin = await requireStaff('commandes')
    const isNew = await isNewClient(input)
    reference = await createShopSale(input, admin.id)

    const name = `${input.prenom} ${input.nom}`.trim()
    if (isNew) {
      const id = clientIdForOrder({ userId: null, telephone: input.telephone, reference })
      await logShopAction(admin, 'boutique.client_cree', { type: 'client', id }, { objet: name })
    }
    await logShopAction(admin, 'boutique.commande_creee', { type: 'commande', id: reference }, { info: name })
  } catch (error) {
    if (error instanceof ZodError) {
      return { error: error.issues[0]?.message ?? 'Données invalides.' }
    }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r')
  revalidatePath('/admin-r/clientele')
  revalidatePath('/admin-r/produits')
  revalidatePath('/admin-r/devis', 'layout')

  // A précommande or a vente par facilité goes straight to its order, where
  // its payments (and effects) are followed.
  if (input.paymentMethod === 'precommande' || input.paymentMethod === 'facilite') redirect(`/admin-r/livraisons/${reference}`)

  const clientId = clientIdForOrder({
    userId: input.clientId ? input.clientId.slice(2) : null,
    telephone: input.telephone,
    reference,
  })
  redirect(`/admin-r/clientele/${clientId}?vente=${reference}`)
}

/**
 * Whether this sale brings in someone the shop didn't know. Only for the
 * history, so a failed lookup never stops the sale.
 */
async function isNewClient(input: ShopSaleInput): Promise<boolean> {
  if (input.clientId) return false
  try {
    const id = clientIdForOrder({ userId: null, telephone: input.telephone, reference: '' })
    return id.startsWith('t-') && !(await getShopClient(id))
  } catch {
    return false
  }
}

export type ReassignState = { error?: string; success?: boolean }

/**
 * Hands a client over to another advisor. Whatever ties them to their
 * current one moves: the advisor's client record (C7) and, for an
 * account, its web attribution — so their next orders, from an advisor or
 * from the site, go to the new advisor. Past sales keep the advisor who
 * made them, and so do the commissions already earned.
 */
export async function reassignClientAdvisorAction(
  clientId: string,
  advisorId: string,
): Promise<ReassignState> {
  if (!z.uuid().safeParse(advisorId).success) return { error: 'Conseiller invalide.' }

  try {
    const admin = await requireStaff('clients')
    const actor ={ id: admin.id, role: 'admin' as const }

    const client = await getShopClient(clientId)
    if (!client || 'redirectTo' in client) return { error: 'Client introuvable.' }
    if (!client.advisorRecord && !client.attribution) {
      return { error: "Ce client n'est suivi par aucun conseiller." }
    }

    if (client.advisorRecord) await reassignClient(client.advisorRecord.id, advisorId, actor)
    if (client.attribution && client.attribution.advisorId !== advisorId) {
      await reassignCustomerAttribution(client.id.slice(2), advisorId, actor)
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/clientele', 'layout')
  revalidatePath('/conseiller/clients')
  // The advisor's own affiliate page counts attributed customers.
  revalidatePath('/conseiller/parrainage')
  return { success: true }
}
