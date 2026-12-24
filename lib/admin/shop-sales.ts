import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getProductsBySkus } from '@/lib/products'
import { nextReference } from '@/lib/orders'
import { phoneRegex } from '@/lib/checkout-schema'
import { cinMfField, codePostalField } from '@/lib/conseiller/format'
import {
  BOUTIQUE_ADDRESS,
  formatPrice,
  TIMBRE_FISCAL,
  calculateDeliveryFee,
  governorates,
} from '@/lib/product-format'
import { updateDeliveryStatus, updatePaymentStatus } from '@/lib/admin/orders'
import { assignUnit, trackedSkus } from '@/lib/admin/units'
import { devisIsValid, getDevis, markDevisConverted } from '@/lib/invoice/devis'
import { computeInvoice } from '@/lib/invoice/compute'
import { effectLineSchema, insertEffects } from '@/lib/admin/effects'
import { recordPayment } from '@/lib/admin/payments'
import { todayInTunis } from '@/lib/conseiller/sales'
import { DIRECT_PAYMENT_METHODS } from '@/lib/admin/order-format'
import { PAYMENT_KINDS, roundMillimes } from '@/lib/admin/payment-format'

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
    cinMf: cinMfField.default(''),
    adresse: z.string().trim().max(200).default(''),
    ville: z.string().trim().max(80).default(''),
    gouvernorat: z.string().trim().default(''),
    codePostal: z.union([z.literal(''), codePostalField]).default(''),
    /** The advisor credited with the sale, '' for the shop's own. */
    advisorId: z.union([z.literal(''), z.uuid('Conseiller invalide.')]).default(''),
    deliveryMethod: z.enum(['boutique', 'domicile']),
    /** 'precommande': paid by transfers over time, goods and invoice once fully paid. */
    paymentMethod: z.enum(['comptant', ...DIRECT_PAYMENT_METHODS, 'livraison', 'precommande', 'facilite']),
    /** Vente par facilité: optional down payment, then the bills of exchange. */
    facilite: z
      .object({
        downPayment: z.number().min(0).max(1_000_000).default(0),
        downPaymentMethod: z.enum(PAYMENT_KINDS).default('especes'),
        downPaymentReference: z.string().trim().max(80).default(''),
        effects: z.array(effectLineSchema).min(1, 'Ajoutez au moins un effet.').max(60),
      })
      .optional(),
    paid: z.boolean(),
    delivered: z.boolean(),
    notes: z.string().trim().max(500).default(''),
    items: z
      .array(z.object({ sku: z.string().min(1), quantity: z.number().int().min(1).max(99) }))
      .min(1, 'Ajoutez au moins un produit.'),
    /** Serial picked for each machine of a product stocked by serial. */
    unitIds: z.array(z.uuid('Numéro de série invalide.')).max(200).default([]),
    /** The devis this sale comes from, if any. */
    devisId: z.union([z.literal(''), z.uuid('Devis invalide.')]).default(''),
  })
  .superRefine((value, ctx) => {
    if (value.paymentMethod === 'facilite') {
      // Showroom only: the client leaves with the goods.
      if (value.deliveryMethod !== 'boutique') ctx.addIssue({ code: 'custom', path: ['deliveryMethod'], message: 'La vente par facilité se fait uniquement au showroom.' })
      if (!value.delivered) ctx.addIssue({ code: 'custom', path: ['delivered'], message: 'En vente par facilité, la marchandise est remise tout de suite.' })
      if (value.paid) ctx.addIssue({ code: 'custom', path: ['paid'], message: 'Une vente par facilité est payée par ses effets.' })
      if (!value.facilite) ctx.addIssue({ code: 'custom', path: ['facilite'], message: 'Indiquez les effets.' })
      const numbers = (value.facilite?.effects ?? []).map((effect) => effect.effectNumber.trim().toLowerCase())
      if (new Set(numbers).size !== numbers.length) ctx.addIssue({ code: 'custom', path: ['facilite'], message: 'Deux effets ont le même numéro.' })
    } else if (value.facilite) {
      ctx.addIssue({ code: 'custom', path: ['facilite'], message: 'Les effets ne concernent que la vente par facilité.' })
    }
    if (value.paymentMethod === 'precommande') {
      if (value.paid) ctx.addIssue({ code: 'custom', path: ['paid'], message: 'Une précommande se paie par versements, enregistrés sur la commande.' })
      if (value.delivered) ctx.addIssue({ code: 'custom', path: ['delivered'], message: 'Une précommande n’est remise qu’une fois payée en totalité.' })
      if (value.unitIds.length) ctx.addIssue({ code: 'custom', path: ['unitIds'], message: 'Les numéros de série se choisissent à la remise.' })
    }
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
    // A précommande is paid before the goods leave, often before they are
    // in: it does not need them on the shelf today.
    if (sale.paymentMethod !== 'precommande' && quantity > product.stockQuantity) {
      throw new Error(
        product.stockQuantity === 0
          ? `${product.name} est en rupture de stock.`
          : `Il ne reste que ${product.stockQuantity} unité${product.stockQuantity > 1 ? 's' : ''} de ${product.name}.`,
      )
    }
    return { product, quantity }
  })

  await checkSerials(sale.unitIds, quantities, sale.delivered)
  if (sale.advisorId) await checkAdvisor(sale.advisorId, sale.clientId.slice(2))

  // From a devis still valid, its prices and discount hold, as promised to
  // the client; from an expired one, today's catalogue applies.
  const devis = sale.devisId ? await getDevis(sale.devisId) : undefined
  if (sale.devisId && !devis) throw new Error('Devis introuvable.')
  if (devis?.orderReference) throw new Error(`Ce devis est déjà converti en vente (${devis.orderReference}).`)
  const honoured = devis && devisIsValid(devis) ? devis.document : null
  const quoted = new Map((honoured?.lines ?? []).map((line) => [line.sku, line]))
  const priced = lines.map(({ product, quantity }) => {
    const quote = quoted.get(product.sku)
    return {
      product,
      quantity,
      priceTTC: quote ? quote.priceTTC : product.priceTTC,
      priceHT: quote ? quote.priceHT : product.priceHT,
    }
  })
  const discountTTC = honoured?.discountTTC ?? 0

  const productsTTC = priced.reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)
  if (discountTTC >= productsTTC) throw new Error('La remise du devis dépasse le montant des articles.')
  // Stored net of the discount, HT and TVA derived as on the invoice.
  const { totals } = computeInvoice({
    lines: priced.map((line) => ({
      sku: line.product.sku,
      designation: line.product.name,
      quantity: line.quantity,
      priceTTC: line.priceTTC,
      priceHT: line.priceHT,
    })),
    discountTTC,
    deliveryTTC: 0,
  })
  const subtotalHT = totals.htAfterDiscount
  const totalTTC = Math.round((productsTTC - discountTTC) * 1000) / 1000
  // Every shop sale carries the stamp, as its invoice does (unlike web
  // checkout, where only cash-on-delivery does); the delivery fee goes
  // with home delivery.
  const timbreFiscal = TIMBRE_FISCAL
  const deliveryFee = calculateDeliveryFee(
    lines.map((line) => ({ category: line.product.category })),
    sale.deliveryMethod,
  )

  // A vente par facilité must be covered exactly: down payment + effects.
  if (sale.facilite) {
    const due = roundMillimes(totalTTC + timbreFiscal + deliveryFee)
    const planned = roundMillimes(sale.facilite.downPayment + sale.facilite.effects.reduce((sum, effect) => sum + effect.amount, 0))
    if (planned !== due) {
      throw new Error(`L’acompte et les effets font ${formatPrice(planned)} pour ${formatPrice(due)} dus.`)
    }
  }

  const supabase = createAdminClient()
  const userId = sale.clientId ? sale.clientId.slice(2) : null

  let created: { id: string; reference: string } | null = null
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    const { data, error } = await supabase
      .from('orders')
      .insert({
        reference: await nextReference(),
        prenom: sale.prenom,
        nom: sale.nom,
        telephone: sale.telephone,
        email: sale.email || null,
        cin_mf: sale.cinMf || null,
        // Same convention as checkout: an in-store order carries the
        // shop's address, which the order page shows as the pickup point.
        ...(sale.deliveryMethod === 'boutique'
          ? {
              adresse: BOUTIQUE_ADDRESS.adresse,
              ville: BOUTIQUE_ADDRESS.ville,
              gouvernorat: BOUTIQUE_ADDRESS.gouvernorat,
            }
          : { adresse: sale.adresse, ville: sale.ville, gouvernorat: sale.gouvernorat }),
        // The client's own address, wherever the goods are handed over.
        client_adresse: sale.adresse || null,
        client_ville: sale.ville || null,
        client_gouvernorat: sale.gouvernorat || null,
        client_code_postal: sale.codePostal || null,
        // Set from the start, so paying the sale below earns the commission.
        advisor_id: sale.advisorId || null,
        attribution_source: sale.advisorId ? 'admin' : null,
        notes: sale.notes || null,
        payment_method: sale.paymentMethod,
        delivery_method: sale.deliveryMethod,
        status: 'en_attente',
        subtotal_ht: subtotalHT,
        total_tva: Math.round((totalTTC - subtotalHT) * 1000) / 1000,
        total_ttc: totalTTC,
        discount_ttc: discountTTC,
        timbre_fiscal: timbreFiscal,
        delivery_fee: deliveryFee,
        user_id: userId,
      })
      .select('id, reference')
      .single()

    if (error) {
      if (error.code === '23505') continue // reference already taken: take the next one
      throw new Error(`Impossible de créer la vente : ${error.message}`)
    }
    created = data
  }
  if (!created) throw new Error('Impossible de générer une référence de commande unique.')

  const { error: itemsError } = await supabase.from('order_items').insert(
    priced.map(({ product, quantity, priceHT, priceTTC }) => ({
      order_id: created.id,
      sku: product.sku,
      name: product.name,
      price_ht: priceHT,
      price_ttc: priceTTC,
      quantity,
    })),
  )
  if (itemsError) {
    await supabase.from('orders').delete().eq('id', created.id)
    throw new Error(`Impossible d'enregistrer les articles : ${itemsError.message}`)
  }

  // Claimed after the order exists, since it records the order's id; the
  // loser of two conversions at once takes its order back out.
  if (devis && !(await markDevisConverted(devis.id, created.id))) {
    await supabase.from('orders').delete().eq('id', created.id)
    throw new Error('Ce devis vient d’être converti en vente.')
  }

  if (sale.facilite) {
    try {
      await insertEffects(created.id, sale.facilite.effects)
    } catch (error) {
      await supabase.from('orders').delete().eq('id', created.id)
      throw error
    }
  }

  // Before delivery, which refuses a tracked machine without its serial.
  for (const unitId of sale.unitIds) await assignUnit(created.id, unitId)

  if (sale.facilite && sale.facilite.downPayment > 0) {
    await recordPayment(
      created.reference,
      {
        amount: sale.facilite.downPayment,
        paidOn: todayInTunis(),
        method: sale.facilite.downPaymentMethod,
        bankReference: sale.facilite.downPaymentReference,
        note: 'Acompte',
      },
      adminUserId,
    )
  }

  if (sale.paid) await updatePaymentStatus(created.reference, true, adminUserId)
  if (sale.delivered) await updateDeliveryStatus(created.reference, 'livree', adminUserId)

  return created.reference
}

/** Same rules as attributing an existing order by hand (reassignWebOrder). */
async function checkAdvisor(advisorId: string, clientUserId: string): Promise<void> {
  if (advisorId === clientUserId) {
    throw new Error('Un conseiller ne peut pas se voir attribuer ses propres achats.')
  }
  const { data, error } = await createAdminClient().from('advisors').select('status').eq('user_id', advisorId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('Conseiller introuvable.')
  if (data.status === 'suspendu') throw new Error('Ce conseiller est suspendu.')
}

/**
 * The serials picked on the form, checked before anything is written:
 * each one on the shelf, of a product in the sale, no more than its
 * quantity — and, for a sale handed over now, one per machine.
 */
async function checkSerials(
  unitIds: string[],
  quantities: Map<string, number>,
  delivered: boolean,
): Promise<void> {
  if (new Set(unitIds).size !== unitIds.length) {
    throw new Error('Le même numéro de série est choisi deux fois.')
  }

  const tracked = await trackedSkus([...quantities.keys()])
  if (tracked.size === 0 && unitIds.length === 0) return

  const { data: units, error } = unitIds.length
    ? await createAdminClient().from('product_units').select('id, sku, status, serial_number').in('id', unitIds)
    : { data: [] as { id: string; sku: string; status: string; serial_number: string }[], error: null }
  if (error) throw new Error(error.message)
  if ((units ?? []).length !== unitIds.length) throw new Error('Numéro de série introuvable.')

  const picked = new Map<string, number>()
  for (const unit of units ?? []) {
    if (unit.status !== 'en_stock') throw new Error(`Le numéro ${unit.serial_number} n'est plus en stock.`)
    if (!quantities.has(unit.sku)) throw new Error(`Le numéro ${unit.serial_number} n'est pas celui d'un produit de la vente.`)
    picked.set(unit.sku, (picked.get(unit.sku) ?? 0) + 1)
  }

  for (const sku of tracked) {
    const quantity = quantities.get(sku) ?? 0
    const count = picked.get(sku) ?? 0
    if (count > quantity) throw new Error(`Trop de numéros de série pour la Réf. ${sku}.`)
    if (delivered && count < quantity) {
      throw new Error('Choisissez le numéro de série de chaque appareil remis au client.')
    }
  }
}
