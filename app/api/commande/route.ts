import { NextRequest, NextResponse } from 'next/server'
import { createOrderSchema } from '@/lib/checkout-schema'
import { getProductsBySkus } from '@/lib/products'
import { createOrder, type OrderLine } from '@/lib/orders'
import { sendOrderEmails } from '@/lib/email'
import { getCustomer } from '@/lib/compte/guard'
import { TIMBRE_FISCAL, calculateDeliveryFee } from '@/lib/product-format'
import {
  advisorForNewOrder,
  attributeCustomer,
  checkAdvisorCode,
} from '@/lib/conseiller/affiliation'
import {
  checkPromoCode,
  claimPromoCode,
  releasePromoCode,
  type CheckedPromo,
} from '@/lib/promo/codes'
import { computeInvoice } from '@/lib/invoice/compute'

export async function POST(request: NextRequest) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 })
  }

  // An account is required to order. This is the enforcement point, not
  // the checkout page's redirect — the page can be bypassed by posting
  // here directly, so ownership is established from the session cookie
  // and never from anything the client sends.
  const customerUser = await getCustomer()
  if (!customerUser) {
    return NextResponse.json(
      { error: 'Vous devez être connecté pour passer commande.', requiresAuth: true },
      { status: 401 },
    )
  }

  const parsed = createOrderSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Données de commande invalides.', issues: parsed.error.issues },
      { status: 400 },
    )
  }

  const { customer, items, advisorCode, promoCode } = parsed.data

  // A code typed at checkout is checked before anything else is done, so
  // a typo is reported instead of silently ordering without an advisor.
  let codeAdvisorId: string | null = null
  if (advisorCode) {
    const checked = await checkAdvisorCode(advisorCode, customerUser.id)
    if ('error' in checked) {
      return NextResponse.json({ error: checked.error }, { status: 400 })
    }
    codeAdvisorId = checked.id
  }

  // Fetched in one query rather than one per line. The loop below still
  // validates in cart order and returns on the first bad line, so the
  // error the customer sees is unchanged — only the round-trips are gone.
  const productsBySku = await getProductsBySkus(items.map((line) => line.sku))

  const lines: OrderLine[] = []
  for (const line of items) {
    const product = productsBySku.get(line.sku)
    if (!product || product.slug !== line.slug) {
      return NextResponse.json({ error: `Produit inconnu : ${line.sku}.` }, { status: 400 })
    }
    if (!product.inStock) {
      return NextResponse.json({ error: `${product.name} n'est plus en stock.` }, { status: 400 })
    }
    // Blocking only on inStock would let someone order 50 units when 3
    // remain. Stock is checked here, server-side, against the live row
    // rather than anything the client sent.
    if (line.quantity > product.stockQuantity) {
      return NextResponse.json(
        {
          error:
            product.stockQuantity === 1
              ? `Il ne reste qu'une unité de ${product.name}.`
              : `Il ne reste que ${product.stockQuantity} unités de ${product.name}.`,
        },
        { status: 400 },
      )
    }
    lines.push({
      sku: product.sku,
      name: product.name,
      quantity: line.quantity,
      priceHT: product.priceHT,
      priceTTC: product.priceTTC,
    })
  }

  // A promo code is checked against the lines just priced from the
  // catalogue; its discount comes off the products only.
  let promo: CheckedPromo | null = null
  if (promoCode) {
    const checked = await checkPromoCode(
      promoCode,
      customerUser.id,
      lines.map((line) => ({
        category: productsBySku.get(line.sku)!.category,
        priceTTC: line.priceTTC,
        quantity: line.quantity,
      })),
    )
    if ('error' in checked) {
      return NextResponse.json({ error: checked.error, field: 'promoCode' }, { status: 400 })
    }
    promo = checked
  }
  const discountTTC = promo?.discount ?? 0

  const grossTTC = lines.reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)
  // Stored net of the discount, HT and TVA derived as on the invoice.
  const { totals } = computeInvoice({
    lines: lines.map((line) => ({ ...line, designation: line.name })),
    discountTTC,
    deliveryTTC: 0,
  })
  const subtotalHT = totals.htAfterDiscount
  const totalTTC = Math.round((grossTTC - discountTTC) * 1000) / 1000
  const totalTVA = Math.round((totalTTC - subtotalHT) * 1000) / 1000
  // The fiscal stamp only applies to cash-on-delivery: it's the postal/COD
  // stamp duty, not a fee on the online card payment.
  const timbreFiscal = customer.paymentMethod === 'cash' ? TIMBRE_FISCAL : 0

  // Recomputed here from the catalog rows we just validated, never taken
  // from the request: the browser sends only sku/slug/quantity, so a
  // client cannot talk its way into a cheaper shipping rate. Store pickup
  // resolves to 0.
  // Every sku is present: the loop above returned 400 for any that was
  // not, so flatMap here is belt-and-braces rather than a real branch.
  const deliveryFee = calculateDeliveryFee(
    items.flatMap((line) => {
      const product = productsBySku.get(line.sku)
      return product ? [{ category: product.category }] : []
    }),
    customer.deliveryMethod,
  )

  // Affiliate attribution (I6). A code typed at checkout counts as
  // opening that advisor's link right now — the latest click, so it wins
  // and follows the account from here on. Recorded only now, once the
  // order is otherwise valid. Stored as 'lien' like any link attribution.
  if (codeAdvisorId) {
    await attributeCustomer(customerUser.id, codeAdvisorId, new Date())
  }
  const advisorId = await advisorForNewOrder(customerUser.id)

  // The use is taken last, once the order is otherwise valid, and given
  // back if the order can't be written.
  if (promo && !(await claimPromoCode(promo.promo.id))) {
    return NextResponse.json(
      { error: 'Ce code promo vient d’être épuisé.', field: 'promoCode' },
      { status: 409 },
    )
  }

  let order: Awaited<ReturnType<typeof createOrder>>
  try {
    order = await createOrder({
      customer,
      items: lines,
      subtotalHT,
      totalTVA,
      totalTTC,
      timbreFiscal,
      deliveryFee,
      paymentMethod: customer.paymentMethod,
      userId: customerUser.id,
      advisorId,
      discountTTC,
      promoCodeId: promo?.promo.id ?? null,
      promoCode: promo?.promo.code ?? null,
    })
  } catch (error) {
    if (promo) await releasePromoCode(promo.promo.id)
    throw error
  }

  sendOrderEmails(order).catch((error) => {
    console.error('[commande] Échec inattendu de sendOrderEmails:', error)
  })

  // Cash on delivery is the only payment method that ships today, so every
  // order lands straight on the confirmation page. The online-payment
  // branch that used to live here is gone along with lib/payment.ts and the
  // provider webhook — it was unreachable anyway, because checkoutFormSchema
  // rejects paymentMethod: 'online' before this point. When card payment is
  // built, this is where the redirect to the provider goes.
  return NextResponse.json({
    reference: order.reference,
    redirectTo: `/commande/confirmation?ref=${order.reference}`,
  })
}
