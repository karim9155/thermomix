import 'server-only'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { formatAmount } from './compute'
import { CGV_SECTIONS, CGV_TITLE, COMPANY_FOOTER } from './company'
import type { SaleDocument } from './document'
import { INVOICE_LOGO_PNG_BASE64 } from './logo'

// InoCasa's invoice, after their own template: shield top left, title and
// number top right, client box, the lines before tax with each machine's
// serial, then Remise → TVA → delivery → timbre → TTC, the total in words,
// and the company's details at the foot. When the CGV text is set, it is
// printed on the back of every page, so a double-sided print gives one
// sheet per page with the conditions behind it.

export const GREEN = rgb(0.157, 0.243, 0.212) // the shield's dark green
export const INK = rgb(0.12, 0.13, 0.14)
export const MUTED = rgb(0.4, 0.43, 0.45)
export const LINE = rgb(0.8, 0.82, 0.81)
export const SHADE = rgb(0.95, 0.96, 0.955)

export const WIDTH = 595.28
export const HEIGHT = 841.89
export const MARGIN = 40
export const RIGHT = WIDTH - MARGIN
export const FOOTER_TOP = 78 // the company block sits below this line

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Africa/Tunis',
})

/** The standard fonts are WinAnsi only: anything else becomes "?". */
function safe(text: string, font: PDFFont): string {
  const normalized = text.replace(/[\u202f\u00a0]/g, ' ').replace(/[–—]/g, '-')
  let out = ''
  for (const char of normalized) {
    try {
      font.encodeText(char)
      out += char
    } catch {
      out += '?'
    }
  }
  return out
}

export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = safe(text, font).split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= width || !current) current = candidate
    else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

export type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont }
type TextOptions = { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' | 'center' }

export function drawText(page: PDFPage, fonts: Fonts, value: string, x: number, y: number, options: TextOptions = {}) {
  const font = options.font ?? fonts.regular
  const size = options.size ?? 9
  const clean = safe(value, font)
  const width = font.widthOfTextAtSize(clean, size)
  const drawX = options.align === 'right' ? x - width : options.align === 'center' ? x - width / 2 : x
  page.drawText(clean, { x: drawX, y, size, font, color: options.color ?? INK })
}

export function drawFooter(page: PDFPage, fonts: Fonts, pageNumber: number, pageCount: number) {
  page.drawLine({ start: { x: MARGIN, y: FOOTER_TOP }, end: { x: RIGHT, y: FOOTER_TOP }, thickness: 0.8, color: GREEN })
  const lines = [
    { text: COMPANY_FOOTER.name, font: fonts.bold },
    { text: COMPANY_FOOTER.tagline, font: fonts.regular },
    { text: COMPANY_FOOTER.address, font: fonts.regular },
    { text: `${COMPANY_FOOTER.mf}   ${COMPANY_FOOTER.rne}`, font: fonts.regular },
    { text: `${COMPANY_FOOTER.phone}   ${COMPANY_FOOTER.email}`, font: fonts.regular },
  ]
  let y = FOOTER_TOP - 12
  for (const line of lines) {
    drawText(page, fonts, line.text, WIDTH / 2, y, { size: 7.5, font: line.font, color: MUTED, align: 'center' })
    y -= 10
  }
  if (pageCount > 1) {
    drawText(page, fonts, `Page ${pageNumber} / ${pageCount}`, RIGHT, FOOTER_TOP - 12, { size: 7.5, color: MUTED, align: 'right' })
  }
}

// Shared with the payment receipt (receipt-pdf.ts).

// ---------- FRONT ----------

const COL = {
  ref: MARGIN + 6,
  designation: MARGIN + 62,
  qty: MARGIN + 330, // right-aligned
  unit: MARGIN + 400, // right-aligned
  tva: MARGIN + 445, // right-aligned
  total: RIGHT - 6, // right-aligned
}

function drawHeader(page: PDFPage, fonts: Fonts, logo: PDFImage, doc: SaleDocument, continued: boolean): number {
  const logoHeight = continued ? 46 : 78
  const logoWidth = (logo.width / logo.height) * logoHeight
  page.drawImage(logo, { x: MARGIN, y: HEIGHT - MARGIN - logoHeight, width: logoWidth, height: logoHeight })

  let y = HEIGHT - MARGIN - 18
  drawText(page, fonts, doc.kind === 'devis' ? 'DEVIS' : 'FACTURE', RIGHT, y, { size: continued ? 14 : 22, font: fonts.bold, color: GREEN, align: 'right' })
  y -= continued ? 16 : 24
  drawText(page, fonts, `N° ${doc.number}`, RIGHT, y, { size: 11, font: fonts.bold, align: 'right' })
  y -= 14
  drawText(page, fonts, `Date : ${dateFormatter.format(new Date(doc.issuedAt))}`, RIGHT, y, { size: 9, color: MUTED, align: 'right' })
  if (!continued) {
    y -= 12
    const second =
      doc.kind === 'devis'
        ? `Valable jusqu’au : ${dateFormatter.format(new Date(`${doc.validUntil}T12:00:00Z`))}`
        : `Commande : ${doc.orderReference}`
    drawText(page, fonts, second, RIGHT, y, { size: 9, color: MUTED, align: 'right' })
  }
  return HEIGHT - MARGIN - logoHeight - 18
}

/** Client box on the right, sale details on the left. Returns the y below. */
function drawParties(page: PDFPage, fonts: Fonts, doc: SaleDocument, top: number): number {
  const boxX = MARGIN + 275
  const boxWidth = RIGHT - boxX
  const inner = boxWidth - 20

  const clientLines: { text: string; bold?: boolean }[] = [{ text: doc.client.name || '-', bold: true }]
  for (const line of doc.client.address) {
    for (const wrapped of wrap(line, fonts.regular, 9, inner)) clientLines.push({ text: wrapped })
  }
  if (doc.client.phone) clientLines.push({ text: `Tél. : ${doc.client.phone}` })
  if (doc.client.email) clientLines.push({ text: doc.client.email })
  clientLines.push({ text: `CIN / MF : ${doc.client.cinMf || '-'}` })

  const boxHeight = 26 + clientLines.length * 12 + 4
  page.drawRectangle({
    x: boxX,
    y: top - boxHeight,
    width: boxWidth,
    height: boxHeight,
    borderColor: GREEN,
    borderWidth: 1,
  })
  drawText(page, fonts, 'CLIENT', boxX + 10, top - 14, { size: 7.5, font: fonts.bold, color: MUTED })
  clientLines.forEach((line, index) => {
    drawText(page, fonts, line.text, boxX + 10, top - 28 - index * 12, {
      size: line.bold ? 10 : 9,
      font: line.bold ? fonts.bold : fonts.regular,
    })
  })

  // Left: who sold it, how it is paid, how it leaves.
  const details: [string, string][] = [
    ['Code vente', `${doc.source.code} — ${doc.source.name}`],
    ...(doc.installer
      ? ([['Installateur', `${doc.installer.code} — ${doc.installer.name}`]] as [string, string][])
      : []),
    ...(doc.kind === 'facture' ? ([['Paiement', doc.paymentMethod]] as [string, string][]) : []),
    ['Livraison', doc.deliveryMethod === 'domicile' ? 'À domicile' : 'Retrait en boutique'],
  ]
  let y = top - 14
  for (const [label, value] of details) {
    drawText(page, fonts, label.toUpperCase(), MARGIN, y, { size: 7.5, font: fonts.bold, color: MUTED })
    y -= 12
    for (const wrapped of wrap(value, fonts.regular, 9, 250)) {
      drawText(page, fonts, wrapped, MARGIN, y, { size: 9 })
      y -= 11
    }
    y -= 6
  }

  return Math.min(top - boxHeight, y) - 20
}

function drawTableHeader(page: PDFPage, fonts: Fonts, y: number): number {
  page.drawRectangle({ x: MARGIN, y: y - 8, width: RIGHT - MARGIN, height: 22, color: GREEN })
  const white = rgb(1, 1, 1)
  const options = { size: 7.5, font: fonts.bold, color: white }
  drawText(page, fonts, 'RÉF.', COL.ref, y, options)
  drawText(page, fonts, 'DÉSIGNATION', COL.designation, y, options)
  drawText(page, fonts, 'QTÉ', COL.qty, y, { ...options, align: 'right' })
  drawText(page, fonts, 'P.U. HT', COL.unit, y, { ...options, align: 'right' })
  drawText(page, fonts, 'TVA', COL.tva, y, { ...options, align: 'right' })
  drawText(page, fonts, 'TOTAL HT', COL.total, y, { ...options, align: 'right' })
  return y - 26
}

function drawCgv(page: PDFPage, fonts: Fonts) {
  let y = HEIGHT - MARGIN - 6
  drawText(page, fonts, CGV_TITLE.toUpperCase(), WIDTH / 2, y, { size: 12, font: fonts.bold, color: GREEN, align: 'center' })
  y -= 10
  page.drawLine({ start: { x: MARGIN, y }, end: { x: RIGHT, y }, thickness: 0.8, color: GREEN })
  y -= 18

  // Two columns, filled top to bottom then left to right.
  const gap = 22
  const columnWidth = (RIGHT - MARGIN - gap) / 2
  const top = y
  const bottom = MARGIN
  const size = 8
  const lead = 10.4
  const indent = 9
  let x = MARGIN

  // Moves to the next column when `needed` doesn't fit. The text is fixed,
  // so running out of the second column is a bug to see, not to hide.
  const room = (needed: number) => {
    if (y - needed >= bottom) return
    if (x !== MARGIN) throw new Error('Les CGV ne tiennent pas sur une page : réduire la taille du texte.')
    x = MARGIN + columnWidth + gap
    y = top
  }

  for (const section of CGV_SECTIONS) {
    let afterList = false
    const title = wrap(section.title, fonts.bold, size + 0.5, columnWidth)
    // Never leave a title alone at the foot of a column.
    room(title.length * lead + lead * 2)
    for (const line of title) {
      drawText(page, fonts, line, x, y, { size: size + 0.5, font: fonts.bold, color: GREEN })
      y -= lead + 1
    }
    for (const paragraph of section.body.split(/\n+/)) {
      const item = paragraph.startsWith('–')
      const text = item ? paragraph.replace(/^–\s*/, '') : paragraph
      const lines = wrap(text, fonts.regular, size, columnWidth - (item ? indent : 0))
      if (afterList && !item) y -= 3
      afterList = item
      lines.forEach((line, index) => {
        room(lead)
        if (item && index === 0) drawText(page, fonts, '•', x + 1, y, { size })
        drawText(page, fonts, line, x + (item ? indent : 0), y, { size })
        y -= lead
      })
      y -= item ? 0 : 3
    }
    y -= 7
  }
}

export async function buildInvoicePdf(doc: SaleDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`${doc.kind === 'devis' ? 'Devis' : 'Facture'} ${doc.number}`)
  pdf.setAuthor('InoCasa')

  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
  }
  const logo = await pdf.embedPng(Buffer.from(INVOICE_LOGO_PNG_BASE64, 'base64'))

  const fronts: PDFPage[] = []
  let page = pdf.addPage([WIDTH, HEIGHT])
  fronts.push(page)
  let y = drawHeader(page, fonts, logo, doc, false)
  y = drawParties(page, fonts, doc, y)
  y = drawTableHeader(page, fonts, y)

  const bottom = FOOTER_TOP + 16
  const newPage = () => {
    page = pdf.addPage([WIDTH, HEIGHT])
    fronts.push(page)
    y = drawHeader(page, fonts, logo, doc, true)
    y = drawTableHeader(page, fonts, y - 8)
  }

  // ---- Lines ----
  const designationWidth = COL.qty - 34 - COL.designation
  for (const line of doc.lines) {
    const nameLines = wrap(line.designation, fonts.regular, 9, designationWidth)
    const serialLines = line.serials?.length
      ? wrap(
          `NS : ${line.serials.join(', ')}${line.warrantyMonths ? ` · Garantie ${line.warrantyMonths} mois` : ''}`,
          fonts.regular,
          7.5,
          designationWidth,
        )
      : []
    const height = nameLines.length * 12 + serialLines.length * 10 + 8
    if (y - height < bottom) newPage()

    const rowTop = y
    drawText(page, fonts, line.sku, COL.ref, rowTop, { size: 8, color: MUTED })
    nameLines.forEach((text, index) => drawText(page, fonts, text, COL.designation, rowTop - index * 12, { size: 9 }))
    serialLines.forEach((text, index) =>
      drawText(page, fonts, text, COL.designation, rowTop - nameLines.length * 12 - index * 10 + 1, {
        size: 7.5,
        font: fonts.bold,
        color: GREEN,
      }),
    )
    drawText(page, fonts, String(line.quantity), COL.qty, rowTop, { size: 9, align: 'right' })
    drawText(page, fonts, formatAmount(line.priceHT), COL.unit, rowTop, { size: 9, align: 'right' })
    drawText(page, fonts, `${Math.round(line.tvaRate * 100)} %`, COL.tva, rowTop, { size: 9, align: 'right' })
    drawText(page, fonts, formatAmount(line.totalHT), COL.total, rowTop, { size: 9, align: 'right' })

    y = rowTop - height + 8
    page.drawLine({ start: { x: MARGIN, y: y + 2 }, end: { x: RIGHT, y: y + 2 }, thickness: 0.5, color: LINE })
    y -= 12
  }

  // ---- Totals ----
  const t = doc.totals
  const rows: { label: string; value: string; strong?: boolean }[] = [
    { label: 'Total HT', value: formatAmount(t.totalHT) },
  ]
  if (t.discountHT > 0) {
    rows.push({ label: 'Remise HT', value: `- ${formatAmount(t.discountHT)}` })
    rows.push({ label: 'Total HT après remise', value: formatAmount(t.htAfterDiscount) })
  }
  for (const tva of t.tva) {
    if (tva.amount > 0) rows.push({ label: `TVA ${Math.round(tva.rate * 100)} %`, value: formatAmount(tva.amount) })
  }
  if (doc.deliveryTTC > 0) {
    rows.push({ label: 'Frais de livraison HT', value: formatAmount(t.deliveryHT) })
    rows.push({ label: 'TVA livraison 7 %', value: formatAmount(t.deliveryTVA) })
  }
  rows.push({ label: 'Timbre fiscal', value: formatAmount(t.timbre) })
  rows.push({ label: 'TOTAL TTC (TND)', value: formatAmount(t.totalTTC), strong: true })

  const wordsLines = wrap(doc.amountInWords, fonts.bold, 9.5, 250)
  // The total sits 6 pt lower than the other rows, so it doesn't touch them.
  const totalsHeight = rows.length * 16 + 13
  if (y - Math.max(totalsHeight, 40 + wordsLines.length * 13) < bottom) newPage()

  y -= 4
  const boxX = MARGIN + 300
  const boxTop = y + 12
  page.drawRectangle({
    x: boxX,
    y: boxTop - totalsHeight,
    width: RIGHT - boxX,
    height: totalsHeight,
    borderColor: LINE,
    borderWidth: 0.8,
  })
  let rowY = boxTop - 16
  for (const row of rows) {
    if (row.strong) {
      rowY -= 6
      page.drawRectangle({ x: boxX, y: rowY - 7, width: RIGHT - boxX, height: 21, color: GREEN })
      drawText(page, fonts, row.label, boxX + 8, rowY, { size: 9.5, font: fonts.bold, color: rgb(1, 1, 1) })
      drawText(page, fonts, row.value, RIGHT - 8, rowY, { size: 10.5, font: fonts.bold, color: rgb(1, 1, 1), align: 'right' })
    } else {
      drawText(page, fonts, row.label, boxX + 8, rowY, { size: 9, color: MUTED })
      drawText(page, fonts, row.value, RIGHT - 8, rowY, { size: 9, align: 'right' })
    }
    rowY -= 16
  }

  // Amount in words, left of the totals.
  page.drawRectangle({
    x: MARGIN,
    y: boxTop - 36 - wordsLines.length * 13,
    width: 280,
    height: 36 + wordsLines.length * 13,
    color: SHADE,
  })
  drawText(page, fonts, doc.kind === 'devis' ? 'Arrêté le présent devis à la somme de :' : 'Arrêtée la présente facture à la somme de :', MARGIN + 10, boxTop - 16, {
    size: 8,
    font: fonts.italic,
    color: MUTED,
  })
  wordsLines.forEach((line, index) =>
    drawText(page, fonts, line, MARGIN + 10, boxTop - 31 - index * 13, { size: 9.5, font: fonts.bold }),
  )

  // ---- Devis notes, under the totals ----
  if (doc.kind === 'devis' && doc.notes) {
    let notesY = boxTop - totalsHeight - 22
    const noteLines = wrap(doc.notes, fonts.regular, 9, RIGHT - MARGIN)
    if (notesY - noteLines.length * 12 - 14 < bottom) {
      newPage()
      notesY = y
    }
    drawText(page, fonts, 'NOTES', MARGIN, notesY, { size: 7.5, font: fonts.bold, color: MUTED })
    noteLines.forEach((line, index) => drawText(page, fonts, line, MARGIN, notesY - 13 - index * 12, { size: 9 }))
  }

  // ---- Footers, then the CGV behind each page ----
  fronts.forEach((front, index) => drawFooter(front, fonts, index + 1, fronts.length))
  if (CGV_SECTIONS.length > 0) {
    // Inserted from the last page back so the indexes stay right.
    for (let index = fronts.length - 1; index >= 0; index--) {
      const back = pdf.insertPage(index + 1, [WIDTH, HEIGHT])
      drawCgv(back, fonts)
    }
  }

  return pdf.save()
}
