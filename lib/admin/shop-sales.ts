import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getProductsBySkus } from '@/lib/products'
import { generateReference } from '@/lib/orders'
import { phoneRegex } from '@/lib/checkout-schema'
import {
  BOUTIQUE_ADDRESS,
  TIMBRE_FISCAL,
  calculateDeliveryFee,
  governorates,
} from '@/lib/product-format'
import { updateDeliveryStatus, updatePaymentStatus } from '@/lib/admin/orders'

// ---------- INPUT ----------
//
// A sale the admin types in, usually at the shop counter. It is stored as
// an ordinary web order (source = 'web'), so it shows up in Commandes,
// on the client page and in the stats like any other — only the way it
// was entered differs.

export const shopSaleSchema = z
  .object({
    /** a-<user id> when sold to an existing account, '' otherwise. */
    clientId: z.string().default(''),
    prenom: z.string().trim().min(1, 'Le prénom est obligatoire.').max(80),
    nom: z.string().trim().min(1, 'Le nom est obligatoire.').max(80),
    telephone: z
      .string()
      .trim()
      .min(1, 'Le téléphone est obligatoire.')
      .regex(phoneRegex, 'Numéro tunisien invalide (8 chiffres, préfixe +216 optionnel).'),
    email: z.union([z.literal(''), z.email('Email invalide.')]).default(''),
    adresse: z.string().trim().max(200).default(''),
    ville: z.string().trim().max(80).default(''),
    gouvernorat: z.string().trim().default(''),
    deliveryMethod: z.enum(['boutique', 'domicile']),
    paymentMethod: z.enum(['comptant', 'livraison']),
    paid: z.boolean(),
    delivered: z.boolean(),
    notes: z.string().trim().max(500).default(''),
    items: z
      .array(z.object({ sku: z.string().min(1), quantity: z.number().int().min(1).max(99) }))
      .min(1, 'Ajoutez au moins un produit.'),
  })
  .superRefine((value, ctx) => {
    if (value.deliveryMethod === 'domicile') {
      if (!value.adresse) ctx.addIssue({ code: 'custom', path: ['adresse'], message: "L'adresse est obligatoire pour une livraison." })
      if (!value.ville) ctx.addIssue({ code: 'custom', path: ['ville'], message: 'La ville est obligatoire pour une livraison.' })
      if (!value.gouvernorat) ctx.addIssue({ code: 'custom', path: ['gouvernorat'], message: 'Le gouvernorat est obligatoire pour une livraison.' })
    }
    if (value.gouvernorat && !(governorates as readonly string[]).includes(value.gouvernorat)) {
      ctx.addIssue({ code: 'custom', path: ['gouvernorat'], message: 'Gouvernorat invalide.' })
    }
    if (value.clientId && !/^a-[0-9a-f-]{36}$/i.test(value.clientId)) {
      ctx.addIssue({ code: 'custom', path: ['clientId'], message: 'Client invalide.' })
    }
  })

export type ShopSaleInput = z.input<typeof shopSaleSchema>

// ---------- CREATE ----------

/**
 * Records a sale entered by the admin and returns its reference.
 *
 * Prices, fees and stock are worked out here from the catalog, never
 * taken from the form, exactly as at checkout. Payment and hand-over go
 * through the same functions as the Commandes page, so they are recorded
 * in the order's history and stock leaves on delivery like any order.
 */
export async function createShopSale(input: ShopSaleInput, adminUserId: string): Promise<string> {
  const sale = shopSaleSchema.parse(input)

  // Same SKU twice in the payload counts once, with the quantities added.
  const quantities = new Map<string, number>()
  for (const item of sale.items) quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + item.quantity)

  const products = await getProductsBySkus([...quantities.keys()])
  const lines = [...quantities.entries()].map(([sku, quantity]) => {
    const product = products.get(sku)
    if (!product) throw new Error(`Produit inconnu : ${sku}.`)
    if (quantity > product.stockQuantity) {
      throw new Error(
        product.stockQuantity === 0
          ? `${product.name} est en rupture de stock.`
          : `Il ne reste que ${product.stockQuantity} unité${product.stockQuantity > 1 ? 's' : ''} de ${product.name}.`,
      )
    }
    return { product, quantity }
  })

  const subtotalHT = lines.reduce((sum, line) => sum + line.product.priceHT * line.quantity, 0)
  const totalTTC = lines.reduce((sum, line) => sum + line.product.priceTTC * line.quantity, 0)
  // Same rules as checkout: the stamp goes with cash-on-delivery, the
  // delivery fee with home delivery.
  const timbreFiscal = sale.paymentMethod === 'livraison' ? TIMBRE_FISCAL : 0
  const deliveryFee = calculateDeliveryFee(
    lines.map((line) => ({ category: line.product.category })),
    sale.deliveryMethod,
  )

  const supabase = createAdminClient()
  const userId = sale.clientId ? sale.clientId.slice(2) : null

  let created: { id: string; reference: string } | null = null
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    const { data, error } = await supabase
      .from('orders')
      .insert({
        reference: generateReference(),
        prenom: sale.prenom,
        nom: sale.nom,
        telephone: sale.telephone,
        email: sale.email || null,
        // Same convention as checkout: an in-store order carries the
        // shop's address, which the order page shows as the pickup point.
        ...(sale.deliveryMethod === 'boutique'
          ? {
              adresse: BOUTIQUE_ADDRESS.adresse,
              ville: BOUTIQUE_ADDRESS.ville,
              gouvernorat: BOUTIQUE_ADDRESS.gouvernorat,
            }
          : { adresse: sale.adresse, ville: sale.ville, gouvernorat: sale.gouvernorat }),
        notes: sale.notes || null,
        payment_method: sale.paymentMethod,
        delivery_method: sale.deliveryMethod,
        status: 'en_attente',
        subtotal_ht: subtotalHT,
        total_tva: totalTTC - subtotalHT,
        total_ttc: totalTTC,
        timbre_fiscal: timbreFiscal,
        delivery_fee: deliveryFee,
        user_id: userId,
      })
      .select('id, reference')
      .single()

    if (error) {
      if (error.code === '23505') continue // reference collision: draw again
      throw new Error(`Impossible de créer la vente : ${error.message}`)
    }
    created = data
  }
  if (!created) throw new Error('Impossible de générer une référence de commande unique.')

  const { error: itemsError } = await supabase.from('order_items').insert(
    lines.map(({ product, quantity }) => ({
      order_id: created.id,
      sku: product.sku,
      name: product.name,
      price_ht: product.priceHT,
      price_ttc: product.priceTTC,
      quantity,
    })),
  )
  if (itemsError) {
    await supabase.from('orders').delete().eq('id', created.id)
    throw new Error(`Impossible d'enregistrer les articles : ${itemsError.message}`)
  }

  if (sale.paid) await updatePaymentStatus(created.reference, true, adminUserId)
  if (sale.delivered) await updateDeliveryStatus(created.reference, 'livree', adminUserId)

  return created.reference
}
