import 'server-only'
import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { EMPTY_METRICS, metricsBetween, robotSkus, type Metrics } from '@/lib/conseiller/performance'

// Dashboards and statistics (domain J), computed live.
//
// The network statistics count a sale on the day of its INVOICE, paid or
// not, and revenue is the invoice total, delivery and timbre fiscal
// included, so they match the shop's invoice book (see invoicedSales). Grades,
// challenges, commissions and the advisor's own dashboard keep their rule
// (performance.ts): a sale counts on the day it becomes fully paid.

// ---------- PERIOD ----------

export type Period = { from: string; to: string }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * The period from ?du=&au= (inclusive days), defaulting to the current
 * month so far. A reversed range is put back in order rather than
 * rejected.
 */
export function parsePeriod(params: { du?: string; au?: string }, today: string): Period {
  const from = params.du && ISO_DATE.test(params.du) ? params.du : `${today.slice(0, 7)}-01`
  const to = params.au && ISO_DATE.test(params.au) ? params.au : today
  return from <= to ? { from, to } : { from: to, to: from }
}

export function nextDay(isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

export const startOf = (day: string) => `${day}T00:00:00+01:00`

// ---------- INVOICED SALES ----------

export type InvoicedSale = {
  invoiceNumber: string
  issuedAt: string
  reference: string
  clientName: string
  advisorId: string | null
  advisorName: string | null
  source: string
  /** The total the invoice prints: products, delivery and timbre fiscal. */
  revenue: number
  /** Products only, after discount, TTC and HT. */
  productsTTC: number
  revenueHT: number
  /** Null while something is still owed. */
  paidAt: string | null
  birthYear: number | null
  sex: string | null
}

type InvoicedRow = {
  number: string
  issued_at: string
  invoice_total: number | string
  order: {
    reference: string
    prenom: string | null
    nom: string | null
    source: string
    status: string
    sale_status: string | null
    delivery_status: string
    paid_at: string | null
    subtotal_ht: number | string
    total_ttc: number | string
    advisor_id: string | null
    advisor: { prenom: string; nom: string } | null
    client: { annee_naissance: number | null; sexe: string | null } | null
  } | null
}

/**
 * Sales invoiced in the period, newest first, whether or not they are
 * paid. Cancelled ones are left out. Every sales figure of the statistics
 * page comes from this list, and so does the detail behind the cards, so
 * the two always agree.
 */
export const invoicedSales = cache(async (from: string, to: string): Promise<InvoicedSale[]> => {
  const supabase = createAdminClient()
  const rows = (await fetchAll((start, end) =>
    supabase
      .from('invoices')
      .select(
        `id, number, issued_at, invoice_total:data->totals->totalTTC,
         order:orders!invoices_order_id_fkey (
           reference, prenom, nom, source, status, sale_status, delivery_status, paid_at,
           subtotal_ht, total_ttc, advisor_id,
           advisor:advisors!orders_advisor_id_fkey ( prenom, nom ),
           client:clients!orders_client_id_fkey ( annee_naissance, sexe )
         )`,
      )
      .eq('kind', 'facture')
      .gte('issued_at', startOf(from))
      .lt('issued_at', startOf(nextDay(to)))
      .order('issued_at', { ascending: false })
      // Imported invoices of one day share the same instant.
      .order('year', { ascending: false })
      .order('seq', { ascending: false })
      .range(start, end),
  )) as unknown as InvoicedRow[]

  return rows.flatMap(({ order, ...invoice }) => {
    if (!order || order.delivery_status === 'annulee' || order.sale_status === 'annule') return []
    const paid = order.source === 'conseiller' ? order.sale_status === 'paye' : order.status === 'payee'
    return [
      {
        invoiceNumber: invoice.number,
        issuedAt: invoice.issued_at,
        reference: order.reference,
        clientName: `${order.prenom ?? ''} ${order.nom ?? ''}`.trim(),
        advisorId: order.advisor_id,
        advisorName: order.advisor ? `${order.advisor.prenom} ${order.advisor.nom}`.trim() : null,
        source: order.source,
        revenue: Number(invoice.invoice_total),
        productsTTC: Number(order.total_ttc),
        revenueHT: Number(order.subtotal_ht),
        paidAt: paid ? order.paid_at : null,
        birthYear: order.client?.annee_naissance ?? null,
        sex: order.client?.sexe ?? null,
      },
    ]
  })
})

type SalesTotal = { sales: number; revenue: number; revenueHT: number }

function totalOf(sales: InvoicedSale[]): SalesTotal {
  return {
    sales: sales.length,
    revenue: sales.reduce((sum, sale) => sum + sale.revenue, 0),
    revenueHT: sales.reduce((sum, sale) => sum + sale.revenueHT, 0),
  }
}

// ---------- THERMOMIX SOLD ----------

/** Key of the shop's own sales, which no advisor is credited with. */
const NO_ADVISOR = ''

type RobotsSold = { total: number; withEffects: number }

export type SoldRobot = {
  id: string
  productName: string
  serialNumber: string
  soldAt: string
  order: {
    reference: string
    prenom: string | null
    nom: string | null
    advisor_id: string | null
    payment_method: string
    advisor: { prenom: string; nom: string } | null
  } | null
}

/**
 * Thermomix that left the stock for a client in the period, newest first.
 *
 * Unlike grades, challenges and commissions, which wait for the sale to be
 * fully paid, a machine counts the day it goes out: one sold with effects
 * is sold, even though its last effect is cashed months later. Read from
 * the serials, so a return to stock or an exchange stays right.
 */
export const soldRobots = cache(async (from: string, to: string): Promise<SoldRobot[]> => {
  const supabase = createAdminClient()
  const skus = await robotSkus()
  const rows = await fetchAll((start, end) =>
    supabase
      .from('product_units')
      .select(
        `id, sku, serial_number, sold_at, product:products!product_units_sku_fkey ( name ),
         order:orders!product_units_order_id_fkey (
           reference, prenom, nom, advisor_id, payment_method,
           advisor:advisors!orders_advisor_id_fkey ( prenom, nom )
         )`,
      )
      .eq('status', 'vendu')
      .gte('sold_at', startOf(from))
      .lt('sold_at', startOf(nextDay(to)))
      .order('sold_at', { ascending: false })
      .order('id')
      .range(start, end),
  )
  return rows
    .filter((row) => skus.has(row.sku))
    .map((row) => ({
      id: row.id,
      productName: (row.product as unknown as { name: string } | null)?.name ?? row.sku,
      serialNumber: row.serial_number,
      soldAt: row.sold_at,
      order: row.order as unknown as SoldRobot['order'],
    }))
})

/** The same machines, counted by advisor. */
async function robotsSold(from: string, to: string): Promise<Map<string, RobotsSold>> {
  const sold = new Map<string, RobotsSold>()
  for (const { order } of await soldRobots(from, to)) {
    const key = order?.advisor_id ?? NO_ADVISOR
    const current = sold.get(key) ?? { total: 0, withEffects: 0 }
    current.total += 1
    if (order?.payment_method === 'facilite') current.withEffects += 1
    sold.set(key, current)
  }
  return sold
}

// ---------- NETWORK KPIs (J4) ----------

export type NetworkKpis = Metrics & {
  /** Of `robots`, those sold with effects (vente par facilité). */
  robotsWithEffects: number
  /** Of `sales` and `revenue`, the part no advisor is credited with. */
  shopSales: number
  shopRevenue: number
  activeAdvisors: number
  invitedAdvisors: number
  commissions: number
  toInvoice: number
  outstanding: number
  lateInstallments: number
  workshopsDone: number
  clicks: number
  newClients: number
}

export async function getNetworkKpis(period: Period, today: string): Promise<NetworkKpis> {
  const supabase = createAdminClient()
  const lower = startOf(period.from)
  const upper = startOf(nextDay(period.to))

  const [metrics, invoiced, robots, advisors, commissions, toInvoice, installments, workshops, clicks, clients] =
    await Promise.all([
      metricsBetween(period.from, period.to),
      invoicedSales(period.from, period.to),
      robotsSold(period.from, period.to),
      supabase.from('advisors').select('status'),
      fetchAll((from, to) =>
        supabase
          .from('commission_entries')
          .select('amount')
          .neq('kind', 'report')
          .gte('event_date', period.from)
          .lte('event_date', period.to)
          .order('id')
          .range(from, to),
      ).then((data) => ({ data })),
      supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('sale_status', 'a_facturer'),
      // What is still owed on live sales, regardless of the period: a
      // balance is a "right now" number.
      fetchAll((from, to) =>
        supabase
          .from('order_installments')
          .select('amount, due_date, orders!inner ( sale_status )')
          .is('paid_at', null)
          .in('orders.sale_status', ['facture', 'partiellement_paye'])
          .order('id')
          .range(from, to),
      ).then((data) => ({ data })),
      supabase
        .from('workshops')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'effectue')
        .gte('scheduled_at', lower)
        .lt('scheduled_at', upper),
      supabase
        .from('affiliate_clicks')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', lower)
        .lt('created_at', upper),
      supabase
        .from('clients')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', lower)
        .lt('created_at', upper),
    ])

  const statuses = (advisors.data ?? []).map((row) => row.status)
  const unpaid = installments.data ?? []

  const network = totalOf(invoiced)
  const shop = totalOf(invoiced.filter((sale) => !sale.advisorId))

  return {
    ...network,
    recruits: [...metrics.values()].reduce((sum, row) => sum + row.recruits, 0),
    shopSales: shop.sales,
    shopRevenue: shop.revenue,
    robots: [...robots.values()].reduce((sum, row) => sum + row.total, 0),
    robotsWithEffects: [...robots.values()].reduce((sum, row) => sum + row.withEffects, 0),
    activeAdvisors: statuses.filter((s) => s === 'actif').length,
    invitedAdvisors: statuses.filter((s) => s === 'invite').length,
    commissions: (commissions.data ?? []).reduce((sum, row) => sum + Number(row.amount), 0),
    toInvoice: toInvoice.count ?? 0,
    outstanding: unpaid.reduce((sum, row) => sum + Number(row.amount), 0),
    lateInstallments: unpaid.filter((row) => row.due_date < today).length,
    workshopsDone: workshops.count ?? 0,
    clicks: clicks.count ?? 0,
    newClients: clients.count ?? 0,
  }
}

// ---------- LEADERBOARD (J5) ----------

export type LeaderboardRow = Metrics & {
  advisorId: string
  name: string
  region: string
  grade: string
  status: string
  commissions: number
}

export async function getLeaderboard(period: Period): Promise<LeaderboardRow[]> {
  const supabase = createAdminClient()
  const [metrics, invoiced, robots, advisors, commissions] = await Promise.all([
    metricsBetween(period.from, period.to),
    invoicedSales(period.from, period.to),
    robotsSold(period.from, period.to),
    fetchAll((from, to) =>
      supabase
        .from('advisors')
        .select('user_id, prenom, nom, region, status, grades ( name )')
        .order('user_id')
        .range(from, to),
    ).then((data) => ({ data })),
    fetchAll((from, to) =>
      supabase
        .from('commission_entries')
        .select('advisor_id, amount')
        .neq('kind', 'report')
        .gte('event_date', period.from)
        .lte('event_date', period.to)
        .order('id')
        .range(from, to),
    ).then((data) => ({ data })),
  ])

  const salesByAdvisor = new Map<string, InvoicedSale[]>()
  for (const sale of invoiced) {
    if (!sale.advisorId) continue
    salesByAdvisor.set(sale.advisorId, [...(salesByAdvisor.get(sale.advisorId) ?? []), sale])
  }

  const earned = new Map<string, number>()
  for (const row of commissions.data ?? []) {
    earned.set(row.advisor_id, (earned.get(row.advisor_id) ?? 0) + Number(row.amount))
  }

  return (advisors.data ?? [])
    .map((advisor) => ({
      ...totalOf(salesByAdvisor.get(advisor.user_id) ?? []),
      recruits: metrics.get(advisor.user_id)?.recruits ?? 0,
      robots: robots.get(advisor.user_id)?.total ?? 0,
      advisorId: advisor.user_id,
      name: `${advisor.prenom} ${advisor.nom}`,
      region: advisor.region,
      grade: (advisor.grades as unknown as { name: string } | null)?.name ?? '—',
      status: advisor.status,
      commissions: earned.get(advisor.user_id) ?? 0,
    }))
    // Suspended or never-activated advisors only appear if they did something.
    .filter((row) => row.status === 'actif' || row.sales > 0 || row.robots > 0 || row.recruits > 0 || row.commissions !== 0)
    .sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || a.name.localeCompare(b.name, 'fr'))
}

// ---------- BY REGION (J6) ----------

export type RegionRow = { region: string; advisors: number; sales: number; revenue: number; robots: number }

/** Grouped by the advisor's region, from a leaderboard already loaded. */
export function statsByRegion(rows: LeaderboardRow[]): RegionRow[] {
  const byRegion = new Map<string, RegionRow>()
  for (const row of rows) {
    const current = byRegion.get(row.region) ?? { region: row.region, advisors: 0, sales: 0, revenue: 0, robots: 0 }
    if (row.status === 'actif') current.advisors += 1
    current.sales += row.sales
    current.revenue += row.revenue
    current.robots += row.robots
    byRegion.set(row.region, current)
  }
  return [...byRegion.values()].sort((a, b) => b.revenue - a.revenue || a.region.localeCompare(b.region, 'fr'))
}

// ---------- BY CLIENT PROFILE (J7) ----------

export type ProfileRow = { label: string; sales: number; revenue: number }

export const AGE_BUCKETS = ['Moins de 25 ans', '25–34 ans', '35–44 ans', '45–54 ans', '55–64 ans', '65 ans et plus'] as const
const UNKNOWN = 'Non renseigné'

function ageBucket(age: number | null): string {
  if (age === null) return UNKNOWN
  if (age < 25) return AGE_BUCKETS[0]
  if (age < 35) return AGE_BUCKETS[1]
  if (age < 45) return AGE_BUCKETS[2]
  if (age < 55) return AGE_BUCKETS[3]
  if (age < 65) return AGE_BUCKETS[4]
  return AGE_BUCKETS[5]
}

/**
 * Advisor sales invoiced in the period, by the client's age group and
 * sex. Only order forms carry a client record with age and sex, so web
 * orders aren't in these figures. Every bucket is returned, empty ones
 * included, so the rows keep the same order from one period to the next.
 */
export async function statsByClientProfile(
  period: Period,
  today: string,
): Promise<{ byAge: ProfileRow[]; bySex: ProfileRow[]; total: number }> {
  const data = (await invoicedSales(period.from, period.to)).filter((sale) => sale.source === 'conseiller')

  const year = Number(today.slice(0, 4))
  const age = new Map<string, ProfileRow>(
    [...AGE_BUCKETS, UNKNOWN].map((label) => [label, { label, sales: 0, revenue: 0 }]),
  )
  const sexLabels: Record<string, string> = { F: 'Femmes', H: 'Hommes' }
  const sex = new Map<string, ProfileRow>(
    ['Femmes', 'Hommes', UNKNOWN].map((label) => [label, { label, sales: 0, revenue: 0 }]),
  )

  for (const { birthYear, sex: clientSex, revenue } of data) {
    const a = age.get(ageBucket(birthYear ? year - birthYear : null))!
    a.sales += 1
    a.revenue += revenue
    const s = sex.get(clientSex ? (sexLabels[clientSex] ?? UNKNOWN) : UNKNOWN)!
    s.sales += 1
    s.revenue += revenue
  }

  return { byAge: [...age.values()], bySex: [...sex.values()], total: data.length }
}

// ---------- ADVISOR SNAPSHOT (J1, J10) ----------

export type AdvisorSnapshot = {
  month: Metrics
  quarter: Metrics
  commissionsMonth: number
  commissionsTotal: number
  paidOutTotal: number
  clients: number
  workshopsDone: number
  openSales: number
}

/** One advisor's figures: this month, the last 90 days, and to date. */
export async function getAdvisorSnapshot(advisorId: string, today: string): Promise<AdvisorSnapshot> {
  const supabase = createAdminClient()
  const monthStart = `${today.slice(0, 7)}-01`
  const quarterStart = (() => {
    const date = new Date(`${today}T12:00:00Z`)
    date.setUTCDate(date.getUTCDate() - 89)
    return date.toISOString().slice(0, 10)
  })()

  const [month, quarter, entries, payouts, clients, workshops, openSales] = await Promise.all([
    metricsBetween(monthStart, today, advisorId),
    metricsBetween(quarterStart, today, advisorId),
    fetchAll((from, to) =>
      supabase
        .from('commission_entries')
        .select('amount, event_date, kind')
        .eq('advisor_id', advisorId)
        .order('id')
        .range(from, to),
    ).then((data) => ({ data })),
    supabase.from('commission_payouts').select('amount').eq('advisor_id', advisorId),
    supabase.from('clients').select('id', { count: 'exact', head: true }).eq('advisor_id', advisorId),
    supabase
      .from('workshops')
      .select('id', { count: 'exact', head: true })
      .eq('advisor_id', advisorId)
      .eq('status', 'effectue'),
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('advisor_id', advisorId)
      .in('sale_status', ['a_facturer', 'facture', 'partiellement_paye']),
  ])

  const lines = (entries.data ?? []).filter((row) => row.kind !== 'report')
  return {
    month: month.get(advisorId) ?? EMPTY_METRICS,
    quarter: quarter.get(advisorId) ?? EMPTY_METRICS,
    commissionsMonth: lines
      .filter((row) => row.event_date >= monthStart)
      .reduce((sum, row) => sum + Number(row.amount), 0),
    commissionsTotal: lines.reduce((sum, row) => sum + Number(row.amount), 0),
    paidOutTotal: (payouts.data ?? []).reduce((sum, row) => sum + Number(row.amount), 0),
    clients: clients.count ?? 0,
    workshopsDone: workshops.count ?? 0,
    openSales: openSales.count ?? 0,
  }
}

// ---------- EXPORT (J11) ----------

function csv(rows: (string | number)[][]): string {
  const cell = (value: string | number) => {
    const text = typeof value === 'number' ? String(value).replace('.', ',') : value
    return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  // BOM + semicolons + decimal commas: what Excel expects on a French machine.
  return '﻿' + rows.map((row) => row.map(cell).join(';')).join('\r\n')
}

const money = (value: number) => Math.round(value * 1000) / 1000

export function leaderboardCsv(rows: LeaderboardRow[]): string {
  return csv([
    ['Rang', 'Conseiller', 'Région', 'Grade', 'Ventes', 'Thermomix', "Chiffre d'affaires TTC", 'Recrues', 'Primes'],
    ...rows.map((row, index) => [
      index + 1,
      row.name,
      row.region,
      row.grade,
      row.sales,
      row.robots,
      money(row.revenue),
      row.recruits,
      money(row.commissions),
    ]),
  ])
}

export function regionsCsv(rows: RegionRow[]): string {
  return csv([
    ['Région', 'Conseillers actifs', 'Ventes', 'Thermomix', "Chiffre d'affaires TTC"],
    ...rows.map((row) => [row.region, row.advisors, row.sales, row.robots, money(row.revenue)]),
  ])
}

export function profilesCsv(profile: { byAge: ProfileRow[]; bySex: ProfileRow[] }): string {
  return csv([
    ['Catégorie', 'Tranche', 'Ventes', "Chiffre d'affaires TTC"],
    ...profile.byAge.map((row) => ['Âge', row.label, row.sales, money(row.revenue)]),
    ...profile.bySex.map((row) => ['Sexe', row.label, row.sales, money(row.revenue)]),
  ])
}
