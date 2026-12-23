import { NextResponse } from 'next/server'
import { requireStaff } from '@/lib/admin/guard'
import { createAdminClient } from '@/lib/supabase/admin'
import { orderInvoice } from '@/lib/invoice/store'
import { buildInvoicePdf } from '@/lib/invoice/pdf'

/**
 * The order's generated invoice as a PDF, drawn from what was frozen when
 * it was issued. Opens in the browser by default, ready to print (set the
 * printer to double-sided so the CGV land on the back); ?download=1 saves
 * it instead. Admin only.
 */
export async function GET(
  request: Request,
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

  const { data: order } = await createAdminClient()
    .from('orders')
    .select('id')
    .eq('reference', reference)
    .maybeSingle()
  const invoice = order ? await orderInvoice(order.id) : null
  if (!invoice) {
    return NextResponse.json({ error: "Aucune facture n'a été générée pour cette commande." }, { status: 404 })
  }

  const pdf = await buildInvoicePdf(invoice.document)
  const download = new URL(request.url).searchParams.get('download') === '1'

  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="facture-${invoice.number.replace('/', '-')}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
