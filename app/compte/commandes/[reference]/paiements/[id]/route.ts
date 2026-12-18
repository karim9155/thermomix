import { NextResponse } from 'next/server'
import { getCustomer } from '@/lib/compte/guard'
import { getCustomerOrder } from '@/lib/compte/orders'
import { paymentReceipt } from '@/lib/admin/payments'
import { buildPaymentReceiptPdf } from '@/lib/invoice/receipt-pdf'

/**
 * A payment receipt, for the client who owns the order. As for the
 * invoice route, nothing in the URL is trusted: getCustomerOrder() reads
 * through the customer's own session (RLS), so someone else's order 404s,
 * and the payment must belong to that very order.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ reference: string; id: string }> },
) {
  const { reference, id } = await params

  const customer = await getCustomer()
  if (!customer) return NextResponse.json({ error: 'Non authentifié.' }, { status: 401 })

  const order = await getCustomerOrder(reference)
  if (!order) return NextResponse.json({ error: 'Commande introuvable.' }, { status: 404 })

  const receipt = /^[0-9a-f-]{36}$/i.test(id) ? await paymentReceipt(id) : null
  if (!receipt || receipt.order.reference !== order.reference) {
    return NextResponse.json({ error: 'Reçu introuvable.' }, { status: 404 })
  }

  const pdf = await buildPaymentReceiptPdf(receipt)
  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="recu-${receipt.payment.receiptNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
