import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import type { AdvisorStatus, CommissionKind } from '@/lib/conseiller/format'
import { nextDay, startOf, type Period } from '@/lib/conseiller/stats'

// The rows behind the cards of the statistics page. Each list uses the
// same filters as its card in getNetworkKpis (stats.ts): change one and
// the other must follow. Sales and Thermomix need nothing here, their
// cards are already counted from invoicedSales() and soldRobots().

type Person = { prenom: string; nom: string } | null

const fullName = (person: Person) => (person ? `${person.prenom} ${person.nom}`.trim() : '—')

// ---------- ADVISORS & RECRUITS ----------

export type AdvisorRow = {
  id: string
  name: string
  region: string
  grade: string
  status: AdvisorStatus
  activatedAt: string | null
  sponsorId: string | null
  sponsorName: string | null
}

async function allAdvisors(): Promise<AdvisorRow[]> {
  const supabase = createAdminClient()
  const rows = await fetchAll((from, to) =>
    supabase
      .from('advisors')
      .select('user_id, prenom, nom, region, status, activated_at, sponsor_id, grades ( name )')
      .order('user_id')
      .range(from, to),
  )
  const names = new Map(rows.map((row) => [row.user_id as string, fullName(row)]))
  return rows
    .map((row) => ({
      id: row.user_id,
      name: fullName(row),
      region: row.region,
      grade: (row.grades as unknown as { name: string } | null)?.name ?? '—',
      status: row.status as AdvisorStatus,
      activatedAt: row.activated_at,
      sponsorId: row.sponsor_id,
      sponsorName: row.sponsor_id ? (names.get(row.sponsor_id) ?? '—') : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
}

/** Active advisors first, then the invited ones the card counts apart. */
export async function currentAdvisors(): Promise<AdvisorRow[]> {
  const advisors = await allAdvisors()
  return [
    ...advisors.filter((row) => row.status === 'actif'),
    ...advisors.filter((row) => row.status === 'invite'),
  ]
}

/** Sponsored advisors whose account became active in the period. */
export async function recruitsIn(period: Period): Promise<AdvisorRow[]> {
  const from = Date.parse(startOf(period.from))
  const to = Date.parse(startOf(nextDay(period.to)))
  return (await allAdvisors())
    .filter((row) => {
      if (!row.sponsorId || row.status === 'suspendu' || !row.activatedAt) return false
      const activated = Date.parse(row.activatedAt)
      return activated >= from && activated < to
    })
    .sort((a, b) => Date.parse(b.activatedAt!) - Date.parse(a.activatedAt!))
}

// ---------- COMMISSIONS ----------

export type CommissionRow = {
  id: number
  date: string
  kind: CommissionKind
  label: string
  amount: number
  advisorName: string
}

export async function commissionsIn(period: Period): Promise<CommissionRow[]> {
  const supabase = createAdminClient()
  const rows = await fetchAll((from, to) =>
    supabase
      .from('commission_entries')
      .select('id, event_date, kind, label, amount, advisor:advisors!commission_entries_advisor_id_fkey ( prenom, nom )')
      .neq('kind', 'report')
      .gte('event_date', period.from)
      .lte('event_date', period.to)
      .order('event_date', { ascending: false })
      .order('id')
      .range(from, to),
  )
  return rows.map((row) => ({
    id: row.id,
    date: row.event_date,
    kind: row.kind as CommissionKind,
    label: row.label,
    amount: Number(row.amount),
    advisorName: fullName(row.advisor as unknown as Person),
  }))
}

// ---------- LINK CLICKS ----------

export type ClicksRow = { advisorId: string; name: string; clicks: number; visitors: number; newClients: number }

/** Clicks on the advisors' links and their new clients, by advisor. */
export async function clicksIn(period: Period): Promise<ClicksRow[]> {
  const supabase = createAdminClient()
  const lower = startOf(period.from)
  const upper = startOf(nextDay(period.to))
  const [advisors, clicks, clients] = await Promise.all([
    allAdvisors(),
    fetchAll((from, to) =>
      supabase
        .from('affiliate_clicks')
        .select('id, advisor_id, visitor_id')
        .gte('created_at', lower)
        .lt('created_at', upper)
        .order('id')
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from('clients')
        .select('id, advisor_id')
        .gte('created_at', lower)
        .lt('created_at', upper)
        .order('id')
        .range(from, to),
    ),
  ])

  const byAdvisor = new Map(
    advisors.map(({ id, name }) => [id, { advisorId: id, name, clicks: 0, visitors: new Set<string>(), newClients: 0 }]),
  )
  for (const click of clicks) {
    const row = byAdvisor.get(click.advisor_id)
    if (!row) continue
    row.clicks += 1
    row.visitors.add(click.visitor_id)
  }
  for (const client of clients) {
    const row = byAdvisor.get(client.advisor_id)
    if (row) row.newClients += 1
  }
  return [...byAdvisor.values()]
    .filter((row) => row.clicks > 0 || row.newClients > 0)
    .map((row) => ({ ...row, visitors: row.visitors.size }))
    .sort((a, b) => b.clicks - a.clicks || b.newClients - a.newClients || a.name.localeCompare(b.name, 'fr'))
}

// ---------- STILL OWED ----------

export type OwedRow = {
  id: string
  dueDate: string
  amount: number
  reference: string
  clientName: string
  advisorName: string
}

/** Unpaid instalments of live sales, the earliest due first. */
export async function owedInstallments(): Promise<OwedRow[]> {
  const supabase = createAdminClient()
  const rows = await fetchAll((from, to) =>
    supabase
      .from('order_installments')
      .select(
        `id, amount, due_date,
         order:orders!inner ( reference, prenom, nom, sale_status, advisor:advisors!orders_advisor_id_fkey ( prenom, nom ) )`,
      )
      .is('paid_at', null)
      .in('order.sale_status', ['facture', 'partiellement_paye'])
      .order('due_date')
      .order('id')
      .range(from, to),
  )
  return rows.map((row) => {
    const order = row.order as unknown as { reference: string; prenom: string; nom: string; advisor: Person }
    return {
      id: row.id,
      dueDate: row.due_date,
      amount: Number(row.amount),
      reference: order.reference,
      clientName: fullName(order),
      advisorName: fullName(order.advisor),
    }
  })
}
