import 'server-only'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { amountInWords, formatAmount } from './compute'
import { INVOICE_LOGO_PNG_BASE64 } from './logo'
import {
  GREEN,
  HEIGHT,
  LINE,
  MARGIN,
  MUTED,
  RIGHT,
  SHADE,
  WIDTH,
  drawFooter,
  drawText,
  wrap,
  type Fonts,
} from './pdf'
import { PAYMENT_KIND_LABELS } from '@/lib/admin/payment-format'
import type { PaymentReceipt } from '@/lib/admin/payments'

// The reçu de paiement given for each payment on a précommande: who paid,
// how much, how, for which order, and where the order stands after it.
// Same look as the invoice — shield, title and number, company footer.

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

function day(iso: string): string {
  return dateFormatter.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
}

export async function buildPaymentReceiptPdf(receipt: PaymentReceipt): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Reçu ${receipt.payment.receiptNumber}`)
  pdf.setAuthor('InoCasa')
  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
  }
  const logo = await pdf.embedPng(Buffer.from(INVOICE_LOGO_PNG_BASE64, 'base64'))
  const page = pdf.addPage([WIDTH, HEIGHT])
  const { payment, order } = receipt

  // Header.
  const logoHeight = 78
  page.drawImage(logo, {
    x: MARGIN,
    y: HEIGHT - MARGIN - logoHeight,
    width: (logo.width / logo.height) * logoHeight,
    height: logoHeight,
  })
  let y = HEIGHT - MARGIN - 20
  drawText(page, fonts, 'REÇU DE PAIEMENT', RIGHT, y, { size: 20, font: fonts.bold, color: GREEN, align: 'right' })
  y -= 22
  drawText(page, fonts, `N° ${payment.receiptNumber}`, RIGHT, y, { size: 12, font: fonts.bold, align: 'right' })
  y -= 15
  drawText(page, fonts, `Date : ${day(payment.createdAt)}`, RIGHT, y, { size: 9, color: MUTED, align: 'right' })
  y -= 12
  drawText(page, fonts, `Commande : ${order.reference}`, RIGHT, y, { size: 9, color: MUTED, align: 'right' })

  // Client.
  const top = HEIGHT - MARGIN - logoHeight - 30
  const clientLines = [
    order.clientName,
    order.telephone ? `Tél. : ${order.telephone}` : '',
    order.email ?? '',
    order.cinMf ? `CIN / MF : ${order.cinMf}` : '',
  ].filter(Boolean)
  const boxX = WIDTH / 2 + 10
  const boxHeight = 30 + clientLines.length * 12
  page.drawRectangle({ x: boxX, y: top - boxHeight, width: RIGHT - boxX, height: boxHeight, borderColor: GREEN, borderWidth: 1 })
  drawText(page, fonts, 'CLIENT', boxX + 10, top - 14, { size: 7.5, font: fonts.bold, color: MUTED })
  clientLines.forEach((line, index) => {
    drawText(page, fonts, line, boxX + 10, top - 28 - index * 12, {
      size: index === 0 ? 10 : 9,
      font: index === 0 ? fonts.bold : fonts.regular,
    })
  })

  // The payment.
  y = top - boxHeight - 34
  const rows: [string, string][] = [
    ['Date du versement', day(payment.paidOn)],
    ['Mode de paiement', PAYMENT_KIND_LABELS[payment.method]],
    ...(payment.bankReference ? ([['Référence', payment.bankReference]] as [string, string][]) : []),
    ...(payment.note ? ([['Note', payment.note]] as [string, string][]) : []),
  ]
  for (const [label, value] of rows) {
    drawText(page, fonts, label, MARGIN, y, { size: 9, color: MUTED })
    const lines = wrap(value, fonts.regular, 10, 330)
    lines.forEach((line, index) => drawText(page, fonts, line, MARGIN + 150, y - index * 12, { size: 10 }))
    y -= 12 * lines.length + 8
    page.drawLine({ start: { x: MARGIN, y: y + 4 }, end: { x: RIGHT, y: y + 4 }, thickness: 0.5, color: LINE })
    y -= 6
  }

  // Amount, in a green bar, then in words.
  y -= 8
  page.drawRectangle({ x: MARGIN, y: y - 12, width: RIGHT - MARGIN, height: 30, color: GREEN })
  drawText(page, fonts, 'MONTANT REÇU', MARGIN + 12, y - 2, { size: 10, font: fonts.bold, color: rgb(1, 1, 1) })
  drawText(page, fonts, `${formatAmount(payment.amount)} DT`, RIGHT - 12, y - 2, {
    size: 13,
    font: fonts.bold,
    color: rgb(1, 1, 1),
    align: 'right',
  })
  y -= 32
  drawText(page, fonts, 'Arrêté le présent reçu à la somme de :', MARGIN, y, { size: 9, color: MUTED })
  y -= 13
  for (const line of wrap(amountInWords(payment.amount), fonts.italic, 10, RIGHT - MARGIN)) {
    drawText(page, fonts, line, MARGIN, y, { size: 10, font: fonts.italic })
    y -= 13
  }

  // Where the order stands.
  y -= 14
  const standing: [string, number, boolean][] = [
    ['Montant total de la commande', receipt.due, false],
    ['Total versé à ce jour', receipt.paidToDate, false],
    ['Reste à payer', receipt.remaining, true],
  ]
  const boxLeft = WIDTH / 2 + 10
  page.drawRectangle({ x: boxLeft, y: y - standing.length * 18 + 6, width: RIGHT - boxLeft, height: standing.length * 18 + 4, color: SHADE })
  for (const [label, value, strong] of standing) {
    drawText(page, fonts, label, boxLeft + 10, y - 6, { size: 9, font: strong ? fonts.bold : fonts.regular })
    drawText(page, fonts, `${formatAmount(value)} DT`, RIGHT - 10, y - 6, { size: 9, font: strong ? fonts.bold : fonts.regular, align: 'right' })
    y -= 18
  }
  if (receipt.remaining <= 0 && !payment.cancelledAt) {
    y -= 8
    drawText(page, fonts, 'Commande soldée : la facture et la marchandise peuvent être remises.', RIGHT, y, {
      size: 8.5,
      font: fonts.bold,
      color: GREEN,
      align: 'right',
    })
  }

  // Signature.
  y -= 40
  drawText(page, fonts, 'Cachet et signature', RIGHT - 60, y, { size: 9, color: MUTED, align: 'center' })

  // A cancelled payment keeps its number; its receipt says it no longer counts.
  if (payment.cancelledAt) {
    drawText(page, fonts, 'ANNULÉ', WIDTH / 2, 200, { size: 90, font: fonts.bold, color: rgb(0.93, 0.7, 0.7), align: 'center' })
    drawText(
      page,
      fonts,
      `Paiement annulé le ${day(payment.cancelledAt)}${payment.cancelReason ? ` : ${payment.cancelReason}` : ''}`,
      MARGIN,
      HEIGHT - MARGIN - logoHeight - 14,
      { size: 9, font: fonts.bold, color: rgb(0.8, 0.15, 0.15) },
    )
  }

  drawFooter(page, fonts, 1, 1)
  return pdf.save()
}
