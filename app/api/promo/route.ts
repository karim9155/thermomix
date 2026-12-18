import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getCustomer } from '@/lib/compte/guard'
import { getProductsBySkus } from '@/lib/products'
import { orderLineSchema } from '@/lib/checkout-schema'
import { checkPromoCode } from '@/lib/promo/codes'
import { promoLabel } from '@/lib/promo/rules'

const bodySchema = z.object({
  code: z.string().trim().min(1).max(40),
  items: z.array(orderLineSchema).min(1).max(100),
})

/**
 * Checks a promo code against the customer's cart for the checkout to
 * show the discount. A preview only: /api/commande checks it again, and
 * only that takes a use.
 */
export async function POST(request: NextRequest) {
  const customer = await getCustomer()
  if (!customer) {
    return NextResponse.json({ error: 'Connectez-vous pour utiliser un code promo.' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 })
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: 'Code promo invalide.' }, { status: 400 })

  const products = await getProductsBySkus(parsed.data.items.map((item) => item.sku))
  const lines = parsed.data.items.flatMap((item) => {
    const product = products.get(item.sku)
    return product ? [{ category: product.category, priceTTC: product.priceTTC, quantity: item.quantity }] : []
  })
  if (lines.length === 0) return NextResponse.json({ error: 'Panier vide.' }, { status: 400 })

  const checked = await checkPromoCode(parsed.data.code, customer.id, lines)
  if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 })

  return NextResponse.json({
    code: checked.promo.code,
    label: promoLabel(checked.promo),
    discount: checked.discount,
  })
}
