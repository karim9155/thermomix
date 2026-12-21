import { NextResponse } from 'next/server'
import { requireStaff } from '@/lib/admin/guard'
import { paymentReceipt } from '@/lib/admin/payments'
import { buildPaymentReceiptPdf } from '@/lib/invoice/receipt-pdf'

/** One payment's receipt (reçu de paiement), inline; ?download=1 saves it. Admin only. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ reference: string; id: string }> },
) {
  const { reference, id } = await params

  try {
    await requireStaff('commandes', 'read')
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Non authentifié.' }, { status: 401 })
  }

  const receipt = /^[0-9a-f-]{36}$/i.test(id) ? await paymentReceipt(id) : null
  if (!receipt || receipt.order.reference !== reference) {
    return NextResponse.json({ error: 'Reçu introuvable.' }, { status: 404 })
  }

  const pdf = await buildPaymentReceiptPdf(receipt)
  const download = new URL(request.url).searchParams.get('download') === '1'
  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="recu-${receipt.payment.receiptNumber}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
