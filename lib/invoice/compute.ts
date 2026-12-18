// Invoice and quote figures. Pure and client-safe: no Supabase, so the
// order page can preview what an invoice will say and the PDF prints the
// very same numbers.
//
// Every amount is worked in whole MILLIMES (1 TND = 1000) and only turned
// back into dinars at the end, so sums never drift by a float's last digit
// and the totals land exactly where the client's spreadsheet does: prices
// are set tax-included (5 799 TND), so HT is derived from TTC and TVA is
// what lies between — TTC − HT — never a rounded 19 % of HT.

/** TVA on home delivery (the products' rate is on each line). */
export const DELIVERY_TVA_RATE = 0.07

/** Timbre fiscal, on every invoice. */
export const INVOICE_TIMBRE = 1

export type InvoiceLineInput = {
  sku: string
  designation: string
  quantity: number
  /** Unit price, tax included, in TND. */
  priceTTC: number
  /** Unit price before tax as stored on the order line, in TND. */
  priceHT: number
  /** Serial numbers of the machines on this line, if tracked. */
  serials?: string[]
  /** Warranty of those machines, in months from the sale (printed with the NS). */
  warrantyMonths?: number
}

export type InvoiceInput = {
  lines: InvoiceLineInput[]
  /** Discount or voucher, tax included, in TND (0 = none). */
  discountTTC: number
  /** Home delivery fee, tax included, in TND (0 = pickup). */
  deliveryTTC: number
}

export type InvoiceLine = InvoiceLineInput & {
  /** Product TVA rate, e.g. 0.19. */
  tvaRate: number
  /** Line total before tax, in TND. */
  totalHT: number
}

export type InvoiceTotals = {
  /** Products before tax and before discount. */
  totalHT: number
  /** Discount before tax (0 when none). */
  discountHT: number
  /** Products before tax after discount. */
  htAfterDiscount: number
  /** Product TVA by rate, e.g. [{ rate: 0.19, amount: 901.941 }]. */
  tva: { rate: number; amount: number }[]
  deliveryHT: number
  deliveryTVA: number
  timbre: number
  totalTTC: number
}

const toMillimes = (tnd: number) => Math.round(tnd * 1000)
const toTnd = (millimes: number) => millimes / 1000

/**
 * The line's TVA rate, read back from its two stored prices (5 799 TTC /
 * 4 873,109 HT → 19 %). Rounded to the percent, which is how rates exist.
 */
function rateOf(line: InvoiceLineInput): number {
  if (line.priceHT <= 0) return 0
  return Math.round((line.priceTTC / line.priceHT - 1) * 100) / 100
}

export function computeInvoice(input: InvoiceInput): { lines: InvoiceLine[]; totals: InvoiceTotals } {
  const lines: InvoiceLine[] = input.lines.map((line) => ({
    ...line,
    tvaRate: rateOf(line),
    totalHT: toTnd(toMillimes(line.priceHT) * line.quantity),
  }))

  // Products, grouped by TVA rate (in practice one group, 19 %).
  const groups = new Map<number, { ttc: number; ht: number }>()
  for (const line of lines) {
    const group = groups.get(line.tvaRate) ?? { ttc: 0, ht: 0 }
    group.ttc += toMillimes(line.priceTTC) * line.quantity
    group.ht += toMillimes(line.priceHT) * line.quantity
    groups.set(line.tvaRate, group)
  }

  const productsTTC = [...groups.values()].reduce((sum, group) => sum + group.ttc, 0)
  const productsHT = [...groups.values()].reduce((sum, group) => sum + group.ht, 0)
  const discount = Math.min(Math.max(0, toMillimes(input.discountTTC)), productsTTC)

  // The discount is shared between rates in proportion to their weight;
  // each group's HT is then derived again from what is left tax-included.
  let htAfter = 0
  const tva: InvoiceTotals['tva'] = []
  let discountLeft = discount
  const entries = [...groups.entries()].sort((a, b) => b[0] - a[0])
  entries.forEach(([rate, group], index) => {
    const share =
      index === entries.length - 1 ? discountLeft : Math.round((discount * group.ttc) / (productsTTC || 1))
    discountLeft -= share
    const ttc = group.ttc - share
    const ht = discount > 0 ? Math.round(ttc / (1 + rate)) : group.ht
    htAfter += ht
    tva.push({ rate, amount: toTnd(ttc - ht) })
  })

  const delivery = Math.max(0, toMillimes(input.deliveryTTC))
  const deliveryHT = Math.round(delivery / (1 + DELIVERY_TVA_RATE))
  const timbre = toMillimes(INVOICE_TIMBRE)

  return {
    lines,
    totals: {
      totalHT: toTnd(productsHT),
      discountHT: toTnd(productsHT - htAfter),
      htAfterDiscount: toTnd(htAfter),
      tva,
      deliveryHT: toTnd(deliveryHT),
      deliveryTVA: toTnd(delivery - deliveryHT),
      timbre: toTnd(timbre),
      totalTTC: toTnd(productsTTC - discount + delivery + timbre),
    },
  }
}

/** 4873.109 → "4 873,109", as on the paper invoices (3 decimals, always). */
export function formatAmount(tnd: number): string {
  const [whole, decimals] = Math.abs(tnd).toFixed(3).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${tnd < 0 ? '-' : ''}${grouped},${decimals}`
}

// ---------- AMOUNT IN WORDS ----------

const UNITS = [
  'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize',
  'dix-sept', 'dix-huit', 'dix-neuf',
]
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante']

/** 0–99, with French's 70/80/90 and "et un" (traditional spelling, as on the paper invoices). */
function belowHundred(n: number): string {
  if (n < 20) return UNITS[n]
  if (n < 70) {
    const ten = Math.floor(n / 10)
    const unit = n % 10
    if (unit === 0) return TENS[ten]
    if (unit === 1) return `${TENS[ten]} et un`
    return `${TENS[ten]}-${UNITS[unit]}`
  }
  if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${UNITS[n - 60]}`
  if (n === 80) return 'quatre-vingts'
  return `quatre-vingt-${UNITS[n - 80]}`
}

/** 0–999. `final`: last word of the number, where "cents" keeps its s. */
function belowThousand(n: number, final: boolean): string {
  const hundreds = Math.floor(n / 100)
  const rest = n % 100
  const parts: string[] = []
  if (hundreds === 1) parts.push('cent')
  else if (hundreds > 1) parts.push(rest === 0 && final ? `${UNITS[hundreds]} cents` : `${UNITS[hundreds]} cent`)
  if (rest > 0 || hundreds === 0) {
    // "quatre-vingts" loses its s when followed by mille.
    const words = belowHundred(rest)
    parts.push(!final && rest === 80 ? 'quatre-vingt' : words)
  }
  return parts.join(' ')
}

/** A whole number in French words: 5675 → "cinq mille six cent soixante-quinze". */
export function numberToFrench(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'zéro'

  const millions = Math.floor(n / 1_000_000)
  const thousands = Math.floor((n % 1_000_000) / 1000)
  const rest = n % 1000

  const parts: string[] = []
  if (millions > 0) {
    parts.push(`${belowThousand(millions, false)} million${millions > 1 ? 's' : ''}`)
  }
  if (thousands > 0) {
    parts.push(thousands === 1 ? 'mille' : `${belowThousand(thousands, false)} mille`)
  }
  if (rest > 0) parts.push(belowThousand(rest, true))
  return parts.join(' ')
}

/**
 * The total as written under the invoice: "Cinq mille six cent
 * soixante-quinze dinars", with the millimes when there are any.
 */
export function amountInWords(tnd: number): string {
  const millimes = toMillimes(tnd)
  const dinars = Math.floor(millimes / 1000)
  const rest = millimes % 1000

  const spell = numberToFrench

  // "un million DE dinars", but "un million cent dinars".
  const of = dinars >= 1_000_000 && dinars % 1_000_000 === 0 ? ' de' : ''
  let text = `${spell(dinars)}${of} dinar${dinars > 1 ? 's' : ''}`
  if (rest > 0) text += ` et ${spell(rest)} millime${rest > 1 ? 's' : ''}`
  return text.charAt(0).toUpperCase() + text.slice(1)
}
