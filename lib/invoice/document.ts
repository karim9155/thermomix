// What an issued invoice or devis holds. Frozen at issue in invoices.data
// and the only thing the PDF reads, so a reprint years later is the same
// document. Client-safe: types only.

import type { InvoiceLine, InvoiceTotals } from './compute'

type DocumentBase = {
  /** "000012026": 5-digit yearly sequence + year. Set by the database. */
  number: string
  issuedAt: string
  client: {
    name: string
    phone: string
    email: string | null
    /** Address lines, already joined for print; empty for a shop pickup. */
    address: string[]
    cinMf: string | null
  }
  /** Who made the sale: the advisor's matricule, or InoCasa's own code. */
  source: { code: string; name: string }
  /** The advisor who installed it, when one did. Older documents lack it. */
  installer?: { code: string; name: string }
  deliveryMethod: 'domicile' | 'boutique'
  lines: InvoiceLine[]
  discountTTC: number
  deliveryTTC: number
  totals: InvoiceTotals
  amountInWords: string
}

export type InvoiceDocument = DocumentBase & {
  kind: 'facture'
  orderReference: string
  paymentMethod: string
}

/** What the admin typed, kept so the devis can be turned into a sale. */
export type DevisRequest = {
  /** a-<user id> when made for an existing account, '' otherwise. */
  clientId: string
  prenom: string
  nom: string
  telephone: string
  email: string
  cinMf: string
  adresse: string
  ville: string
  gouvernorat: string
  deliveryMethod: 'domicile' | 'boutique'
  items: { sku: string; quantity: number }[]
}

export type DevisDocument = DocumentBase & {
  kind: 'devis'
  /** Last day the prices hold, YYYY-MM-DD (Tunis). */
  validUntil: string
  notes: string | null
  request: DevisRequest
}

export type SaleDocument = InvoiceDocument | DevisDocument

export type IssuedInvoice = {
  id: string
  number: string
  issuedAt: string
  document: InvoiceDocument
}
