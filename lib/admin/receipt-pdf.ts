import 'server-only'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { AdminOrderDetail } from '@/lib/admin/orders'
import { paymentMethodLabel } from '@/components/admin/badges'
import { BOUTIQUE_ADDRESS_LABEL, formatPrice, formatPriceHT } from '@/lib/product-format'

const GREEN = rgb(0, 0.655, 0.345) // --brand-green #00a758
const INK = rgb(0.13, 0.15, 0.16)
const MUTED = rgb(0.42, 0.45, 0.47)
const LINE = rgb(0.86, 0.88, 0.87)

const STORE_PHONE = '+216 22 08 14 14'
const STORE_EMAIL = 'contact@inocasa.tn'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Tunis',
})

/**
 * The PDF standard fonts only cover WinAnsi (Latin-1 plus a few signs).
 * Anything else — an Arabic name, a narrow no-break space from Intl —
 * would make pdf-lib throw and the whole receipt fail, so it is replaced
 * rather than drawn.
 */
function safe(text: string, font: PDFFont): string {
  const normalized = text.replace(/[  ]/g, ' ').replace(/[–—]/g, '-')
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

/** Splits text into lines no wider than `width`. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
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

/**
 * A sales receipt for one order, to hand to the client: shop, client,
 * items, totals and whether it has been paid. A4, one page per ~25 lines,
 * continuing onto new pages for longer orders.
 */
export async function buildReceiptPdf(order: AdminOrderDetail): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setTitle(`Reçu ${order.reference}`)
  pdf.setAuthor('INOCASA')

  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)

  const WIDTH = 595.28
  const HEIGHT = 841.89
  const MARGIN = 50
  const RIGHT = WIDTH - MARGIN

  let page: PDFPage = pdf.addPage([WIDTH, HEIGHT])
  let y = HEIGHT - MARGIN

  const text = (
    value: string,
    x: number,
    options: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' } = {},
  ) => {
    const font = options.font ?? regular
    const size = options.size ?? 10
    const clean = safe(value, font)
    const drawX = options.align === 'right' ? x - font.widthOfTextAtSize(clean, size) : x
    page.drawText(clean, { x: drawX, y, size, font, color: options.color ?? INK })
  }
  const rule = (color = LINE, thickness = 0.8) => {
    page.drawLine({ start: { x: MARGIN, y }, end: { x: RIGHT, y }, thickness, color })
  }
  /** Starts a new page if `needed` points don't fit; true when it did. */
  const ensureSpace = (needed: number): boolean => {
    if (y - needed >= MARGIN + 40) return false
    page = pdf.addPage([WIDTH, HEIGHT])
    y = HEIGHT - MARGIN
    return true
  }

  // ---- Header ----
  text('INOCASA', MARGIN, { size: 24, font: bold, color: GREEN })
  text('REÇU DE VENTE', RIGHT, { size: 14, font: bold, align: 'right' })
  y -= 16
  text('Distributeur officiel Vorwerk Thermomix® en Tunisie', MARGIN, { size: 9, color: MUTED })
  text(order.reference, RIGHT, { size: 11, font: bold, color: GREEN, align: 'right' })
  y -= 13
  text(BOUTIQUE_ADDRESS_LABEL, MARGIN, { size: 9, color: MUTED })
  text(dateFormatter.format(new Date(order.createdAt)), RIGHT, { size: 9, color: MUTED, align: 'right' })
  y -= 13
  text(`${STORE_PHONE} · ${STORE_EMAIL}`, MARGIN, { size: 9, color: MUTED })
  y -= 22
  rule(GREEN, 1.5)
  y -= 26

  // ---- Client / delivery ----
  const COL2 = MARGIN + 260
  text('CLIENT', MARGIN, { size: 8, font: bold, color: MUTED })
  text(order.deliveryMethod === 'boutique' ? 'REMISE' : 'LIVRAISON', COL2, { size: 8, font: bold, color: MUTED })
  y -= 15

  const clientLines = [
    `${order.prenom} ${order.nom}`.trim(),
    order.telephone,
    ...(order.email ? [order.email] : []),
  ]
  const deliveryLines =
    order.deliveryMethod === 'boutique'
      ? ['En boutique INOCASA, La Marsa']
      : [
          ...wrap(safe(order.adresse, regular), regular, 10, RIGHT - COL2),
          [order.ville, order.gouvernorat].filter(Boolean).join(', '),
        ]
  const startY = y
  clientLines.forEach((line, index) => {
    y = startY - index * 14
    text(line, MARGIN, { font: index === 0 ? bold : regular })
  })
  deliveryLines.forEach((line, index) => {
    y = startY - index * 14
    text(line, COL2)
  })
  y = startY - Math.max(clientLines.length, deliveryLines.length) * 14 - 20

  // ---- Items ----
  const COL_QTY = MARGIN + 300
  const COL_UNIT = MARGIN + 395
  const drawItemsHeader = () => {
    page.drawRectangle({ x: MARGIN, y: y - 7, width: RIGHT - MARGIN, height: 22, color: rgb(0.96, 0.97, 0.97) })
    text('PRODUIT', MARGIN + 8, { size: 8, font: bold, color: MUTED })
    text('QTÉ', COL_QTY, { size: 8, font: bold, color: MUTED, align: 'right' })
    text('PRIX UNIT. TTC', COL_UNIT, { size: 8, font: bold, color: MUTED, align: 'right' })
    text('TOTAL TTC', RIGHT - 8, { size: 8, font: bold, color: MUTED, align: 'right' })
    y -= 26
  }
  drawItemsHeader()

  for (const item of order.items) {
    const nameLines = wrap(safe(item.name, regular), regular, 10, COL_QTY - MARGIN - 50)
    if (ensureSpace(nameLines.length * 13 + 12)) drawItemsHeader()
    const rowTop = y
    nameLines.forEach((line, index) => {
      y = rowTop - index * 13
      text(line, MARGIN + 8)
    })
    y = rowTop
    text(String(item.quantity), COL_QTY, { align: 'right' })
    text(formatPrice(item.priceTTC), COL_UNIT, { align: 'right' })
    text(formatPrice(item.priceTTC * item.quantity), RIGHT - 8, { align: 'right' })
    y = rowTop - nameLines.length * 13 - 6
    rule()
    y -= 14
  }

  // ---- Totals ----
  ensureSpace(140)
  y -= 4
  const LABEL_X = MARGIN + 290
  const totalRow = (label: string, value: string, strong = false) => {
    text(label, LABEL_X, { size: strong ? 11 : 10, font: strong ? bold : regular, color: strong ? INK : MUTED })
    text(value, RIGHT - 8, { size: strong ? 12 : 10, font: strong ? bold : regular, align: 'right' })
    y -= strong ? 20 : 15
  }
  if (order.discountTTC > 0) totalRow('Remise TTC', `- ${formatPrice(order.discountTTC)}`)
  totalRow('Sous-total HT', formatPriceHT(order.subtotalHT))
  totalRow('TVA', formatPriceHT(order.totalTVA))
  totalRow('Total TTC', formatPrice(order.totalTTC))
  if (order.deliveryFee > 0) totalRow('Frais de livraison', formatPrice(order.deliveryFee))
  if (order.timbreFiscal > 0) totalRow('Timbre fiscal', formatPrice(order.timbreFiscal))
  y += 6
  page.drawLine({ start: { x: LABEL_X, y }, end: { x: RIGHT, y }, thickness: 1, color: INK })
  y -= 16
  totalRow('TOTAL À PAYER', formatPrice(order.totalTTC + order.timbreFiscal + order.deliveryFee), true)

  // ---- Payment ----
  y -= 10
  ensureSpace(60)
  const paid = order.status === 'payee'
  const cancelled = order.status === 'annulee' || order.deliveryStatus === 'annulee'
  const stampLabel = cancelled ? 'ANNULÉE' : paid ? 'PAYÉE' : 'NON PAYÉE'
  const stampColor = cancelled ? rgb(0.71, 0.22, 0.18) : paid ? GREEN : rgb(0.57, 0.4, 0.05)
  text('PAIEMENT', MARGIN, { size: 8, font: bold, color: MUTED })
  y -= 15
  text(paymentMethodLabel(order.paymentMethod), MARGIN)
  const stampWidth = bold.widthOfTextAtSize(stampLabel, 11) + 20
  page.drawRectangle({
    x: MARGIN + 160,
    y: y - 6,
    width: stampWidth,
    height: 20,
    borderColor: stampColor,
    borderWidth: 1.2,
  })
  text(stampLabel, MARGIN + 170, { size: 11, font: bold, color: stampColor })

  // ---- Footer (every page) ----
  for (const each of pdf.getPages()) {
    const footer = safe('Merci pour votre confiance. Ce reçu ne remplace pas la facture.', regular)
    each.drawText(footer, {
      x: (WIDTH - regular.widthOfTextAtSize(footer, 8)) / 2,
      y: MARGIN - 10,
      size: 8,
      font: regular,
      color: MUTED,
    })
  }

  return pdf.save()
}
