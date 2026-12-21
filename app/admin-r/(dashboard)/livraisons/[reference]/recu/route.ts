import { NextResponse } from 'next/server'
import { requireStaff } from '@/lib/admin/guard'
import { getOrderDetail } from '@/lib/admin/orders'
import { buildReceiptPdf } from '@/lib/admin/receipt-pdf'

/**
 * Downloads a sales receipt PDF for one order, generated on the fly, for
 * the admin to hand or send to the client. Same access rule as the rest
 * of the orders section: admin only.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ reference: string }> },
) {
  const { reference } = await params

  try {
    await requireStaff('commandes', 'read')
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Non authentifié.' },
      { status: 401 },
    )
  }

  const order = await getOrderDetail(reference)
  if (!order) {
    return NextResponse.json({ error: 'Commande introuvable.' }, { status: 404 })
  }

  const pdf = await buildReceiptPdf(order)

  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="recu-${order.reference}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
