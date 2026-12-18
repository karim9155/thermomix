import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { phoneRegex } from '@/lib/checkout-schema'
import { cinMfField } from '@/lib/conseiller/format'
import { todayInTunis } from '@/lib/conseiller/sales'
import { calculateDeliveryFee, governorates, type ProductCategory } from '@/lib/product-format'
import { amountInWords, computeInvoice, type InvoiceLineInput } from './compute'
import { SHOP_SALE_SOURCE } from './company'
import type { DevisDocument, DevisRequest } from './document'

// Quotes (devis), admin only. Stored in public.invoices with kind 'devis'
// on their own yearly sequence; frozen at issue like an invoice. A devis
// that needs changing is simply replaced by a new one.

export const DEFAULT_VALIDITY_DAYS = 30

export const devisSchema = z
  .object({
    clientId: z.string().default(''),
    prenom: z.string().trim().min(1, 'Le prénom est obligatoire.').max(80),
    nom: z.string().trim().min(1, 'Le nom est obligatoire.').max(80),
    telephone: z
      .string()
      .trim()
      .min(1, 'Le téléphone est obligatoire.')
      .regex(phoneRegex, 'Numéro tunisien invalide (8 chiffres, préfixe +216 optionnel).'),
    email: z.union([z.literal(''), z.email('Email invalide.')]).default(''),
    cinMf: cinMfField.default(''),
    adresse: z.string().trim().max(200).default(''),
    ville: z.string().trim().max(80).default(''),
    gouvernorat: z.string().trim().default(''),
    deliveryMethod: z.enum(['boutique', 'domicile']),
    items: z
      .array(z.object({ sku: z.string().min(1), quantity: z.number().int().min(1).max(99) }))
      .min(1, 'Ajoutez au moins un produit.'),
    discountTTC: z.number().min(0, 'Remise invalide.').max(1_000_000).default(0),
    validityDays: z.number().int().min(1).max(365).default(DEFAULT_VALIDITY_DAYS),
    notes: z.string().trim().max(500).default(''),
  })
  .superRefine((value, ctx) => {
    if (value.deliveryMethod === 'domicile') {
      if (!value.adresse) ctx.addIssue({ code: 'custom', path: ['adresse'], message: "L'adresse est obligatoire pour une livraison." })
      if (!value.ville) ctx.addIssue({ code: 'custom', path: ['ville'], message: 'La ville est obligatoire pour une livraison.' })
      if (!value.gouvernorat) ctx.addIssue({ code: 'custom', path: ['gouvernorat'], message: 'Le gouvernorat est obligatoire pour une livraison.' })
    }
    if (value.gouvernorat && !(governorates as readonly string[]).includes(value.gouvernorat)) {
      ctx.addIssue({ code: 'custom', path: ['gouvernorat'], message: 'Gouvernorat invalide.' })
    }
    if (value.clientId && !/^a-[0-9a-f-]{36}$/i.test(value.clientId)) {
      ctx.addIssue({ code: 'custom', path: ['clientId'], message: 'Client invalide.' })
    }
  })

export type DevisInput = z.input<typeof devisSchema>

export type DevisStatus = 'en_attente' | 'expire' | 'converti'

export type DevisSummary = {
  id: string
  number: string
  issuedAt: string
  validUntil: string
  clientName: string
  telephone: string
  totalTTC: number
  status: DevisStatus
  /** The sale it became, once converted. */
  orderReference: string | null
}

export type DevisDetail = DevisSummary & { document: DevisDocument }

type DevisRow = {
  id: string
  number: string
  issued_at: string
  data: DevisDocument
  converted_order_id: string | null
  order: { reference: string } | null
}

const DEVIS_SELECT =
  'id, number, issued_at, data, converted_order_id, order:orders!invoices_converted_order_id_fkey ( reference )'

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

function statusOf(row: DevisRow): DevisStatus {
  if (row.converted_order_id) return 'converti'
  return row.data.validUntil < todayInTunis() ? 'expire' : 'en_attente'
}

function mapDevis(row: DevisRow): DevisDetail {
  return {
    id: row.id,
    number: row.number,
    issuedAt: row.issued_at,
    validUntil: row.data.validUntil,
    clientName: row.data.client.name,
    telephone: row.data.client.phone,
    totalTTC: row.data.totals.totalTTC,
    status: statusOf(row),
    orderReference: row.order?.reference ?? null,
    document: row.data,
  }
}

/** Whether a devis's prices and discount still hold today. */
export function devisIsValid(devis: Pick<DevisDetail, 'validUntil'>): boolean {
  return devis.validUntil >= todayInTunis()
}

// ---------- READ ----------

export async function listDevis(): Promise<DevisSummary[]> {
  const { data, error } = await createAdminClient()
    .from('invoices')
    .select(DEVIS_SELECT)
    .eq('kind', 'devis')
    .order('issued_at', { ascending: false })
    .limit(500)
  if (error) throw new Error(`Impossible de charger les devis : ${error.message}`)
  return (data as unknown as DevisRow[]).map((row) => {
    const { document: _document, ...summary } = mapDevis(row)
    return summary
  })
}

export async function getDevis(id: string): Promise<DevisDetail | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined
  const { data, error } = await createAdminClient()
    .from('invoices')
    .select(DEVIS_SELECT)
    .eq('kind', 'devis')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`Impossible de charger le devis : ${error.message}`)
  return data ? mapDevis(data as unknown as DevisRow) : undefined
}

// ---------- CREATE ----------

type CatalogRow = {
  sku: string
  name: string
  invoice_name: string | null
  category: ProductCategory
  price_ht: number | string
  price_ttc: number | string
}

/** Issues a devis at today's catalogue prices and returns its id. */
export async function createDevis(input: DevisInput, adminUserId: string): Promise<string> {
  const devis = devisSchema.parse(input)

  const quantities = new Map<string, number>()
  for (const item of devis.items) quantities.set(item.sku, (quantities.get(item.sku) ?? 0) + item.quantity)

  const supabase = createAdminClient()
  const { data: products, error: productsError } = await supabase
    .from('products')
    .select('sku, name, invoice_name, category, price_ht, price_ttc')
    .in('sku', [...quantities.keys()])
    .eq('is_archived', false)
  if (productsError) throw new Error(`Impossible de charger les produits : ${productsError.message}`)
  const bySku = new Map((products as CatalogRow[]).map((row) => [row.sku, row]))

  const lines: InvoiceLineInput[] = [...quantities.entries()].map(([sku, quantity]) => {
    const product = bySku.get(sku)
    if (!product) throw new Error(`Produit inconnu : ${sku}.`)
    return {
      sku,
      designation: product.invoice_name || product.name,
      quantity,
      priceTTC: Number(product.price_ttc),
      priceHT: Number(product.price_ht),
    }
  })

  const productsTTC = lines.reduce((sum, line) => sum + line.priceTTC * line.quantity, 0)
  const discountTTC = Math.round(devis.discountTTC * 1000) / 1000
  if (discountTTC >= productsTTC) throw new Error('La remise dépasse le montant des articles.')

  const deliveryTTC = calculateDeliveryFee(
    [...quantities.keys()].map((sku) => ({ category: bySku.get(sku)!.category })),
    devis.deliveryMethod,
  )
  const { lines: priced, totals } = computeInvoice({ lines, discountTTC, deliveryTTC })

  const request: DevisRequest = {
    clientId: devis.clientId,
    prenom: devis.prenom,
    nom: devis.nom,
    telephone: devis.telephone,
    email: devis.email,
    cinMf: devis.cinMf,
    adresse: devis.adresse,
    ville: devis.ville,
    gouvernorat: devis.gouvernorat,
    deliveryMethod: devis.deliveryMethod,
    items: [...quantities.entries()].map(([sku, quantity]) => ({ sku, quantity })),
  }

  const document: Omit<DevisDocument, 'number'> = {
    kind: 'devis',
    issuedAt: new Date().toISOString(),
    validUntil: addDays(todayInTunis(), devis.validityDays),
    client: {
      name: `${devis.prenom} ${devis.nom}`.trim(),
      phone: devis.telephone,
      email: devis.email || null,
      address:
        devis.deliveryMethod === 'domicile'
          ? [devis.adresse, [devis.ville, devis.gouvernorat].filter(Boolean).join(', ')].filter(Boolean)
          : [],
      cinMf: devis.cinMf || null,
    },
    source: SHOP_SALE_SOURCE,
    deliveryMethod: devis.deliveryMethod,
    lines: priced,
    discountTTC,
    deliveryTTC,
    totals,
    amountInWords: amountInWords(totals.totalTTC),
    notes: devis.notes || null,
    request,
  }

  const { data, error } = await supabase.rpc('issue_document', {
    p_kind: 'devis',
    p_order_id: null,
    p_data: document,
    p_issued_by: adminUserId,
  })
  if (error) throw new Error(`Impossible d'émettre le devis : ${error.message}`)
  const row = (Array.isArray(data) ? data[0] : data) as { id: string }
  return row.id
}

// ---------- CONVERSION ----------

/**
 * Records that the devis became `orderId`. Conditional, so of two sales
 * saved from the same devis at once only one gets it; false for the other.
 */
export async function markDevisConverted(devisId: string, orderId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('invoices')
    .update({ converted_order_id: orderId, converted_at: new Date().toISOString() })
    .eq('id', devisId)
    .eq('kind', 'devis')
    .is('converted_order_id', null)
    .select('id')
  if (error) throw new Error(`Impossible de lier le devis : ${error.message}`)
  return (data ?? []).length > 0
}
