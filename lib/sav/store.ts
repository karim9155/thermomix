import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { complaintNumber } from '@/lib/reclamations/format'
import type { Staff } from '@/lib/admin/guard'
import { SAV_OUTCOMES, SAV_STEPS, savNumber, type SavDetail, type SavSummary, type SavUnit } from '@/lib/sav/format'

// After-sales follow-up of the machines tracked by serial (migration
// 0041). The rules — who owns the machine, what may leave or join the
// stock — live in the database functions called here, each of which
// changes the case, the machines and the case's history together.

type CaseRow = {
  id: string
  seq: number
  unit_id: string
  client_name: string | null
  telephone: string | null
  problem: string
  step: SavSummary['step']
  outcome: SavSummary['outcome']
  received_on: string
  closed_at: string | null
  unit: { serial_number: string; sku: string; status: string; product: { name: string } | null } | null
  replacement: { serial_number: string } | null
  order: { reference: string } | null
  complaint: { id: string; seq: number } | null
}

const CASE_SELECT = `
  id, seq, unit_id, client_name, telephone, problem, step, outcome, received_on, closed_at,
  unit:product_units!sav_cases_unit_id_fkey ( serial_number, sku, status, product:products ( name ) ),
  replacement:product_units!sav_cases_replacement_unit_id_fkey ( serial_number ),
  order:orders!sav_cases_order_id_fkey ( reference ),
  complaint:complaints!sav_cases_complaint_id_fkey ( id, seq )
`

/** The tables of migration 0041 are not there yet. */
const isMissing = (error: { code?: string }) => error.code === 'PGRST205' || error.code === '42P01'

function mapCase(row: CaseRow): SavSummary {
  return {
    id: row.id,
    number: savNumber(row.seq),
    unitId: row.unit_id,
    serialNumber: row.unit?.serial_number ?? '—',
    sku: row.unit?.sku ?? '',
    productName: row.unit?.product?.name ?? row.unit?.sku ?? '—',
    ownedByClient: row.unit?.status === 'vendu',
    clientName: row.client_name,
    telephone: row.telephone,
    orderReference: row.order?.reference ?? null,
    problem: row.problem,
    step: row.step,
    outcome: row.outcome,
    replacementSerial: row.replacement?.serial_number ?? null,
    receivedOn: row.received_on,
    closedAt: row.closed_at,
  }
}

// ---------- READING ----------

/** Every case, latest first; null while migration 0041 has not been run. */
export async function listSavCases(): Promise<SavSummary[] | null> {
  const supabase = createAdminClient()
  const { error } = await supabase.from('sav_cases').select('id').limit(1)
  if (error) {
    if (isMissing(error)) return null
    throw new Error(`Impossible de charger le suivi SAV : ${error.message}`)
  }
  const rows = await fetchAll(
    (from, to) => supabase.from('sav_cases').select(CASE_SELECT).order('seq', { ascending: false }).range(from, to),
  )
  return (rows as unknown as CaseRow[]).map(mapCase)
}

export async function getSavCase(id: string): Promise<SavDetail | null> {
  if (!z.uuid().safeParse(id).success) return null
  const supabase = createAdminClient()
  const { data, error } = await supabase.from('sav_cases').select(CASE_SELECT).eq('id', id).maybeSingle()
  if (error) {
    if (isMissing(error)) return null
    throw new Error(error.message)
  }
  if (!data) return null
  const row = data as unknown as CaseRow

  const [events, others] = await Promise.all([
    supabase.from('sav_events').select('id, label, note, author_name, created_at').eq('case_id', id).order('id', { ascending: false }),
    supabase.from('sav_cases').select('id, seq, problem, received_on').eq('unit_id', row.unit_id).neq('id', id).order('seq', { ascending: false }),
  ])
  if (events.error) throw new Error(events.error.message)
  if (others.error) throw new Error(others.error.message)

  return {
    ...mapCase(row),
    complaint: row.complaint ? { id: row.complaint.id, number: complaintNumber(row.complaint.seq) } : null,
    events: (events.data ?? []).map((event) => ({
      id: event.id,
      label: event.label,
      note: event.note,
      authorName: event.author_name,
      createdAt: event.created_at,
    })),
    previous: (others.data ?? []).map((other) => ({
      id: other.id,
      number: savNumber(other.seq),
      problem: other.problem,
      receivedOn: other.received_on,
    })),
  }
}

/** The open case of each of these machines, by unit id. */
export async function openCasesByUnit(unitIds: string[]): Promise<Map<string, { id: string; number: string }>> {
  if (unitIds.length === 0) return new Map()
  const { data, error } = await createAdminClient()
    .from('sav_cases')
    .select('id, seq, unit_id')
    .in('unit_id', unitIds)
    .neq('step', 'termine')
  if (error) {
    if (isMissing(error)) return new Map()
    throw new Error(error.message)
  }
  return new Map((data ?? []).map((row) => [row.unit_id, { id: row.id, number: savNumber(row.seq) }]))
}

type UnitRow = {
  id: string
  serial_number: string
  sku: string
  status: SavUnit['status']
  note: string | null
  order: { reference: string; prenom: string | null; nom: string | null; telephone: string | null } | null
}

/** Every machine known by serial, whatever became of it. */
export async function listSavUnits(): Promise<SavUnit[]> {
  const rows = await fetchAll((from, to) =>
    createAdminClient()
      .from('product_units')
      .select('id, serial_number, sku, status, note, order:orders!product_units_order_id_fkey ( reference, prenom, nom, telephone )')
      .order('serial_number')
      .range(from, to),
  )
  return (rows as unknown as UnitRow[]).map((row) => ({
    id: row.id,
    serialNumber: row.serial_number,
    sku: row.sku,
    status: row.status,
    note: row.note,
    orderReference: row.order?.reference ?? null,
    clientName: `${row.order?.prenom ?? ''} ${row.order?.nom ?? ''}`.trim(),
    telephone: row.order?.telephone ?? '',
  }))
}

// ---------- WRITING ----------

const openSchema = z.object({
  unitId: z.uuid('Appareil invalide.'),
  problem: z.string().trim().min(3, 'Décrivez la panne en quelques mots.').max(2000),
  clientName: z.string().trim().max(160).default(''),
  telephone: z.string().trim().max(30).default(''),
  receivedOn: z.iso.date('Date de réception invalide.'),
  complaintId: z.union([z.literal(''), z.uuid()]).default(''),
})
export type SavOpenInput = z.input<typeof openSchema>

const moveSchema = z.object({
  step: z.enum(SAV_STEPS),
  outcome: z.enum(SAV_OUTCOMES).nullable().default(null),
  note: z.string().trim().max(2000, 'Note trop longue.').default(''),
})
export type SavMoveInput = z.input<typeof moveSchema>

const authorOf = (staff: Staff) => ({
  p_author_id: staff.id,
  p_author_name: staff.fullName?.trim() || staff.email,
})

export async function openSavCase(input: SavOpenInput, staff: Staff): Promise<string> {
  const value = openSchema.parse(input)
  const { data, error } = await createAdminClient().rpc('sav_open', {
    p_unit_id: value.unitId,
    p_problem: value.problem,
    p_client_name: value.clientName,
    p_telephone: value.telephone,
    p_received_on: value.receivedOn,
    p_complaint_id: value.complaintId || null,
    ...authorOf(staff),
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function moveSavCase(id: string, input: SavMoveInput, staff: Staff): Promise<void> {
  const value = moveSchema.parse(input)
  const { error } = await createAdminClient().rpc('sav_move', {
    p_case_id: id,
    p_step: value.step,
    p_outcome: value.step === 'termine' ? value.outcome : null,
    p_note: value.note,
    ...authorOf(staff),
  })
  if (error) throw new Error(error.message)
}

export async function exchangeSavUnit(id: string, newUnitId: string, staff: Staff): Promise<void> {
  const { error } = await createAdminClient().rpc('sav_exchange', {
    p_case_id: id,
    p_new_unit_id: z.uuid('Choisissez un appareil en stock.').parse(newUnitId),
    ...authorOf(staff),
  })
  if (error) throw new Error(error.message)
}
