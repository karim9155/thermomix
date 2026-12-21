import { NextResponse } from 'next/server'
import { requireStaff } from '@/lib/admin/guard'
import { getDevis } from '@/lib/invoice/devis'
import { buildInvoicePdf } from '@/lib/invoice/pdf'

/** The devis as a PDF: inline to print, ?download=1 to save. Admin only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  try {
    await requireStaff('devis', 'read')
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Non authentifié.' },
      { status: 401 },
    )
  }

  const devis = await getDevis(id)
  if (!devis) return NextResponse.json({ error: 'Devis introuvable.' }, { status: 404 })

  const pdf = await buildInvoicePdf(devis.document)
  const download = new URL(request.url).searchParams.get('download') === '1'

  return new NextResponse(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="devis-${devis.number}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
