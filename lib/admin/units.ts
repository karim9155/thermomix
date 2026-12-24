import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'

// Serial-number stock (migration 0024). A product with track_serials on
// is stocked as one row per machine in product_units; the database keeps
// its stock_quantity equal to the units still en_stock, so everything here
// only moves units and never touches the count.

/** 'hors_vente': held but not sellable — in repair, or a demo (migration 0039). */
export type UnitStatus = 'en_stock' | 'vendu' | 'hors_vente'

export type ProductUnit = {
  id: string
  sku: string
  serialNumber: string
  status: UnitStatus
  receivedAt: string
  soldAt: string | null
  note: string | null
  /** Supplier invoice it arrived on (migration 0037). */
  vorwerkInvoice: string | null
  order: { id: string; reference: string; client: string } | null
}

type UnitRow = {
  id: string
  sku: string
  serial_number: string
  status: UnitStatus
  received_at: string
  sold_at: string | null
  note: string | null
  vorwerk_invoice: string | null
  order_id: string | null
  order: { id: string; reference: string; prenom: string; nom: string } | null
}

const UNIT_SELECT = `
  id, sku, serial_number, status, received_at, sold_at, note, vorwerk_invoice, order_id,
  order:orders!product_units_order_id_fkey ( id, reference, prenom, nom )
`

function mapUnit(row: UnitRow): ProductUnit {
  return {
    id: row.id,
    sku: row.sku,
    serialNumber: row.serial_number,
    status: row.status,
    receivedAt: row.received_at,
    soldAt: row.sold_at,
    note: row.note,
    vorwerkInvoice: row.vorwerk_invoice,
    order: row.order
      ? {
          id: row.order.id,
          reference: row.order.reference,
          client: `${row.order.prenom} ${row.order.nom}`.trim(),
        }
      : null,
  }
}

/**
 * A serial as stored: no spaces, upper case. Factory serials are digits,
 * but a letter or dash is accepted so an odd one can still be entered.
 */
export function normalizeSerial(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase()
}

const SERIAL_PATTERN = /^[A-Z0-9-]{4,40}$/

// ---------- READING ----------

/** SKUs of the products stocked by serial number. */
export async function trackedSkus(skus?: string[]): Promise<Set<string>> {
  const supabase = createAdminClient()
  let query = supabase.from('products').select('sku').eq('track_serials', true)
  if (skus) query = query.in('sku', [...new Set(skus)])
  const { data, error } = await query
  if (error) throw new Error(`Impossible de charger les produits suivis : ${error.message}`)
  return new Set((data ?? []).map((row) => row.sku))
}

/** Every unit of one product: on the shelf first, then the latest sold. */
export async function listUnits(sku: string): Promise<ProductUnit[]> {
  const supabase = createAdminClient()
  const rows = (await fetchAll((from, to) =>
    supabase
      .from('product_units')
      .select(UNIT_SELECT)
      .eq('sku', sku)
      .order('status')
      .order('sold_at', { ascending: false, nullsFirst: true })
      .order('serial_number')
      .range(from, to),
  ).catch((error: Error) => {
    throw new Error(`Impossible de charger les numéros de série : ${error.message}`)
  })) as unknown as UnitRow[]
  return rows.map(mapUnit)
}

/** Units on the shelf for these products, by SKU, oldest received first. */
export async function availableUnits(skus: string[]): Promise<Map<string, ProductUnit[]>> {
  const map = new Map<string, ProductUnit[]>()
  if (skus.length === 0) return map

  const supabase = createAdminClient()
  const rows = (await fetchAll((from, to) =>
    supabase
      .from('product_units')
      .select(UNIT_SELECT)
      .in('sku', [...new Set(skus)])
      .eq('status', 'en_stock')
      .order('received_at')
      .order('serial_number')
      .range(from, to),
  )) as unknown as UnitRow[]

  for (const unit of rows.map(mapUnit)) {
    const list = map.get(unit.sku) ?? []
    list.push(unit)
    map.set(unit.sku, list)
  }
  return map
}

/** The units that went out on one order. */
export async function orderUnits(orderId: string): Promise<ProductUnit[]> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('product_units')
    .select(UNIT_SELECT)
    .eq('order_id', orderId)
    .order('sku')
    .order('serial_number')
  if (error) throw new Error(`Impossible de charger les numéros de série : ${error.message}`)
  return ((data ?? []) as unknown as UnitRow[]).map(mapUnit)
}

export type OrderSerialLine = {
  sku: string
  name: string
  quantity: number
  units: ProductUnit[]
}

/**
 * For each line of the order whose product is tracked by serial: how
 * many machines it needs and which serials it has. Empty when the order
 * holds no tracked product.
 */
export async function orderSerialLines(orderId: string): Promise<OrderSerialLine[]> {
  const supabase = createAdminClient()
  const { data: items, error } = await supabase
    .from('order_items')
    .select('sku, name, quantity')
    .eq('order_id', orderId)
  if (error) throw new Error(`Impossible de charger les articles : ${error.message}`)
  if (!items?.length) return []

  const tracked = await trackedSkus(items.map((item) => item.sku))
  if (tracked.size === 0) return []

  const units = await orderUnits(orderId)

  // A product on two lines needs one set of serials for both.
  const lines = new Map<string, OrderSerialLine>()
  for (const item of items) {
    if (!tracked.has(item.sku)) continue
    const line = lines.get(item.sku) ?? { sku: item.sku, name: item.name, quantity: 0, units: [] }
    line.quantity += item.quantity
    lines.set(item.sku, line)
  }
  for (const unit of units) lines.get(unit.sku)?.units.push(unit)
  return [...lines.values()]
}

/** "2 × Thermomix® TM7" for each machine still without a serial. */
export async function missingSerials(orderId: string): Promise<string[]> {
  const lines = await orderSerialLines(orderId)
  return lines
    .filter((line) => line.units.length < line.quantity)
    .map((line) => `${line.quantity - line.units.length} × ${line.name}`)
}

// ---------- STOCK ENTRY ----------

export type AddUnitsResult = {
  added: number
  /** Already known, and given the Vorwerk invoice number they lacked. */
  completed: number
  duplicates: string[]
  invalid: string[]
}

/**
 * Puts serials on the shelf for one tracked product — typically the
 * client's list, pasted one per line. Duplicates (already known, or twice
 * in the list) and malformed entries are skipped and reported, so a list
 * can be pasted again safely. Pasted again with a Vorwerk invoice number,
 * known serials of this product that have none receive it; one already
 * set is never overwritten.
 */
export async function addUnits(
  sku: string,
  serials: string[],
  receivedAt: string | null,
  vorwerkInvoice: string | null,
): Promise<AddUnitsResult> {
  const supabase = createAdminClient()

  const { data: product } = await supabase
    .from('products')
    .select('track_serials')
    .eq('sku', sku)
    .maybeSingle()
  if (!product) throw new Error('Produit introuvable.')
  if (!product.track_serials) throw new Error("Ce produit n'est pas suivi par numéro de série.")

  const invalid: string[] = []
  const wanted: string[] = []
  const duplicates: string[] = []
  for (const raw of serials) {
    const serial = normalizeSerial(raw)
    if (!serial) continue
    if (!SERIAL_PATTERN.test(serial)) invalid.push(raw.trim())
    else if (wanted.includes(serial)) duplicates.push(serial)
    else wanted.push(serial)
  }
  if (wanted.length === 0) return { added: 0, completed: 0, duplicates, invalid }

  // Serials already known, under any product.
  const known = new Set<string>()
  for (let i = 0; i < wanted.length; i += 100) {
    const { data, error } = await supabase
      .from('product_units')
      .select('serial_number')
      .in('serial_number', wanted.slice(i, i + 100))
    if (error) throw new Error(error.message)
    for (const row of data ?? []) known.add(normalizeSerial(row.serial_number))
  }

  const fresh = wanted.filter((serial) => !known.has(serial))

  const completed = new Set<string>()
  if (vorwerkInvoice && known.size > 0) {
    const list = [...known]
    for (let i = 0; i < list.length; i += 100) {
      const { data, error } = await supabase
        .from('product_units')
        .update({ vorwerk_invoice: vorwerkInvoice })
        .eq('sku', sku)
        .is('vorwerk_invoice', null)
        .in('serial_number', list.slice(i, i + 100))
        .select('serial_number')
      if (error) throw new Error(error.message)
      for (const row of data ?? []) completed.add(normalizeSerial(row.serial_number))
    }
  }
  duplicates.push(...wanted.filter((serial) => known.has(serial) && !completed.has(serial)))

  if (fresh.length > 0) {
    const { error } = await supabase.from('product_units').insert(
      fresh.map((serial) => ({
        sku,
        serial_number: serial,
        vorwerk_invoice: vorwerkInvoice,
        ...(receivedAt ? { received_at: receivedAt } : {}),
      })),
    )
    if (error) {
      if (error.code === '23505') {
        throw new Error('Un de ces numéros vient d’être enregistré par ailleurs. Réessayez.')
      }
      throw new Error(`Impossible d'enregistrer les numéros : ${error.message}`)
    }
  }

  return { added: fresh.length, completed: completed.size, duplicates, invalid }
}

/** Sets, corrects or (with null) clears the Vorwerk invoice of one machine, sold or not. */
export async function setUnitInvoice(
  sku: string,
  unitId: string,
  vorwerkInvoice: string | null,
): Promise<{ serialNumber: string }> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('product_units')
    .update({ vorwerk_invoice: vorwerkInvoice })
    .eq('id', unitId)
    .eq('sku', sku)
    .select('serial_number')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Numéro de série introuvable.')
  return { serialNumber: data[0].serial_number }
}

/** Takes a machine off sale (repair, demo), with the reason; null puts it back on the shelf. */
export async function setUnitOffSale(
  sku: string,
  unitId: string,
  reason: string | null,
): Promise<{ serialNumber: string }> {
  const { data, error } = await createAdminClient()
    .from('product_units')
    .update({ status: reason === null ? 'en_stock' : 'hors_vente', note: reason })
    .eq('id', unitId)
    .eq('sku', sku)
    // Never a sold machine, nor one another admin just moved.
    .eq('status', reason === null ? 'hors_vente' : 'en_stock')
    .select('serial_number')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Ce numéro a changé entre-temps. Rechargez la page.')
  return { serialNumber: data[0].serial_number }
}

/** Removes a serial entered by mistake. Never one that went out on an order. */
export async function deleteUnit(unitId: string): Promise<{ serialNumber: string }> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('product_units')
    .delete()
    .eq('id', unitId)
    .eq('status', 'en_stock')
    .select('serial_number')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error('Seul un numéro encore en stock peut être supprimé.')
  return { serialNumber: data[0].serial_number }
}

// ---------- ORDERS ----------

/**
 * Sends one machine out on an order: the unit leaves the stock and is
 * tied to the order, which is what the invoice and the warranty read.
 * The update only matches a unit still en_stock, so two admins picking
 * the same serial at once can't both get it.
 */
export async function assignUnit(orderId: string, unitId: string): Promise<void> {
  const supabase = createAdminClient()

  const [{ data: order }, { data: unit }] = await Promise.all([
    supabase.from('orders').select('id, delivery_status, sale_status').eq('id', orderId).maybeSingle(),
    supabase.from('product_units').select('id, sku, status').eq('id', unitId).maybeSingle(),
  ])
  if (!order) throw new Error('Commande introuvable.')
  if (order.delivery_status === 'annulee' || order.sale_status === 'annule') {
    throw new Error('Cette commande est annulée.')
  }
  if (!unit) throw new Error('Numéro de série introuvable.')
  if (unit.status !== 'en_stock') throw new Error("Ce numéro n'est plus en stock.")

  const line = (await orderSerialLines(orderId)).find((candidate) => candidate.sku === unit.sku)
  if (!line) throw new Error("Ce produit n'est pas dans la commande.")
  if (line.units.length >= line.quantity) {
    throw new Error('Tous les appareils de cette commande ont déjà un numéro.')
  }

  const { data, error } = await supabase
    .from('product_units')
    .update({ status: 'vendu', order_id: orderId, sold_at: new Date().toISOString() })
    .eq('id', unitId)
    .eq('status', 'en_stock')
    .select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error("Ce numéro vient d'être attribué ailleurs.")
}

/** Puts a machine back on the shelf: a wrong serial picked, or a cancelled order. */
export async function releaseUnit(orderId: string, unitId: string): Promise<void> {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('product_units')
    .update({ status: 'en_stock', order_id: null, sold_at: null })
    .eq('id', unitId)
    .eq('order_id', orderId)
    .select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new Error("Ce numéro n'est pas attribué à cette commande.")
}

/** A cancelled order gives its machines back to the stock. */
export async function releaseOrderUnits(orderId: string): Promise<void> {
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('product_units')
    .update({ status: 'en_stock', order_id: null, sold_at: null })
    .eq('order_id', orderId)
  if (error) throw new Error(`Impossible de remettre les appareils en stock : ${error.message}`)
}
