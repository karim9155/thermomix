import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { todayInTunis } from '@/lib/conseiller/sales'
import { warrantyWindow, type Warranty } from '@/lib/admin/warranty-format'

// The warranty of each machine sold, followed by its serial number from
// the date of the sale (client's request, 16/12/2026), for as many months
// as its product sheet says (migration 0031).
//
// "Date of the sale" per kind of order:
//   précommande             the day it was paid in full — the sale is
//                           concluded, invoiced and handed over then
//   advisor order form      the day the admin validated (invoiced) it
//   anything else           the day the order was placed

const tunisDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' })

type OrderDates = {
  created_at: string
  paid_at: string | null
  invoiced_at: string | null
  payment_method: string
  source: string
}

export function saleDateOf(order: OrderDates): string {
  const at =
    order.payment_method === 'precommande'
      ? (order.paid_at ?? order.created_at)
      : order.source === 'conseiller'
        ? (order.invoiced_at ?? order.created_at)
        : order.created_at
  return tunisDate.format(new Date(at))
}

type UnitRow = {
  id: string
  sku: string
  serial_number: string
  order: (OrderDates & {
    reference: string
    prenom: string | null
    nom: string | null
    telephone: string | null
  }) | null
}

const UNIT_SELECT = `
  id, sku, serial_number,
  order:orders!product_units_order_id_fkey (
    reference, prenom, nom, telephone, created_at, paid_at, invoiced_at, payment_method, source
  )
`

async function toWarranties(rows: UnitRow[]): Promise<Warranty[]> {
  const skus = [...new Set(rows.map((row) => row.sku))]
  const { data: products } = skus.length
    ? await createAdminClient().from('products').select('sku, name, warranty_months').in('sku', skus)
    : { data: [] }
  const bySku = new Map((products ?? []).map((product) => [product.sku, product]))
  const today = todayInTunis()

  return rows
    .filter((row) => row.order)
    .map((row) => {
      const order = row.order!
      const product = bySku.get(row.sku)
      const months = product?.warranty_months ?? 12
      const startsOn = saleDateOf(order)
      return {
        unitId: row.id,
        serialNumber: row.serial_number,
        sku: row.sku,
        productName: product?.name ?? row.sku,
        months,
        startsOn,
        ...warrantyWindow(startsOn, months, today),
        orderReference: order.reference,
        clientName: `${order.prenom ?? ''} ${order.nom ?? ''}`.trim(),
        telephone: order.telephone ?? '',
      }
    })
}

/** Every machine sold, latest sale first. */
export async function listWarranties(): Promise<Warranty[]> {
  const rows = await fetchAll<UnitRow>(
    (from, to) =>
      createAdminClient()
        .from('product_units')
        .select(UNIT_SELECT)
        .eq('status', 'vendu')
        .order('id')
        .range(from, to) as never,
  )
  const warranties = await toWarranties(rows)
  return warranties.sort((a, b) => b.startsOn.localeCompare(a.startsOn))
}

/** The machines of one order, with their warranty. */
export async function orderWarranties(orderId: string): Promise<Warranty[]> {
  const { data, error } = await createAdminClient()
    .from('product_units')
    .select(UNIT_SELECT)
    .eq('order_id', orderId)
    .eq('status', 'vendu')
    .order('serial_number')
  if (error) throw new Error(error.message)
  return toWarranties((data ?? []) as unknown as UnitRow[])
}

/** By reference — callers outside the admin prove ownership first. */
export async function warrantiesForReference(reference: string): Promise<Warranty[]> {
  const { data: order } = await createAdminClient().from('orders').select('id').eq('reference', reference).maybeSingle()
  return order ? orderWarranties(order.id) : []
}
