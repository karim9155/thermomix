import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { orderWarranties } from '@/lib/admin/warranty'
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  complaintNumber,
  type ComplaintDetail,
  type ComplaintFiler,
  type ComplaintMessage,
  type ComplaintOrderOption,
  type ComplaintStatus,
  type ComplaintSummary,
} from './format'

// Complaints (réclamations, migration 0032). The tables are service-role
// only, so every function here takes the viewer and checks it itself:
//   client      their own complaints, about their own orders
//   conseiller  the complaints they filed, about their own sales
//   admin       everything, plus internal notes
// A complaint that isn't the viewer's comes back exactly like one that
// doesn't exist.

export type Viewer =
  | { kind: 'client'; userId: string; name: string }
  | { kind: 'conseiller'; advisorId: string; name: string }
  | { kind: 'admin'; userId: string }

export const complaintSchema = z.object({
  orderReference: z.string().trim().max(40).default(''),
  unitId: z.union([z.literal(''), z.uuid()]).default(''),
  category: z.enum(COMPLAINT_CATEGORIES, { message: 'Choisissez le type de réclamation.' }),
  subject: z.string().trim().min(3, 'Indiquez l’objet en quelques mots.').max(150),
  message: z.string().trim().min(10, 'Décrivez le problème (10 caractères au moins).').max(4000),
  /** A client without an order to point at can leave a number to call back. */
  telephone: z.string().trim().max(30).default(''),
})

export type ComplaintInput = z.input<typeof complaintSchema>

export const messageSchema = z.object({
  body: z.string().trim().min(1, 'Le message est vide.').max(4000),
  internal: z.boolean().default(false),
})

// ---------- WHAT A FILER CAN POINT AT ----------

type OptionOrderRow = {
  id: string
  reference: string
  created_at: string
  prenom: string | null
  nom: string | null
}

async function optionsFor(orders: OptionOrderRow[]): Promise<ComplaintOrderOption[]> {
  const supabase = createAdminClient()
  const ids = orders.map((order) => order.id)
  const { data: units } = ids.length
    ? await supabase.from('product_units').select('id, sku, serial_number, order_id').in('order_id', ids).eq('status', 'vendu')
    : { data: [] }
  const skus = [...new Set((units ?? []).map((unit) => unit.sku))]
  const { data: products } = skus.length
    ? await supabase.from('products').select('sku, name').in('sku', skus)
    : { data: [] }
  const names = new Map((products ?? []).map((product) => [product.sku, product.name]))

  return orders.map((order) => ({
    reference: order.reference,
    createdAt: order.created_at,
    clientName: `${order.prenom ?? ''} ${order.nom ?? ''}`.trim(),
    units: (units ?? [])
      .filter((unit) => unit.order_id === order.id)
      .map((unit) => ({ id: unit.id, serialNumber: unit.serial_number, productName: names.get(unit.sku) ?? unit.sku })),
  }))
}

/** The orders a client or advisor may file about, newest first. */
export async function complaintOptions(viewer: Viewer): Promise<ComplaintOrderOption[]> {
  if (viewer.kind === 'admin') return []
  let query = createAdminClient()
    .from('orders')
    .select('id, reference, created_at, prenom, nom')
    .order('created_at', { ascending: false })
    .limit(100)
  query =
    viewer.kind === 'client'
      ? query.eq('user_id', viewer.userId)
      : // An advisor's own sales (not drafts) and the web orders credited to them.
        query.eq('advisor_id', viewer.advisorId).or('sale_status.is.null,sale_status.neq.brouillon')
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return optionsFor((data ?? []) as OptionOrderRow[])
}

// ---------- FILING ----------

export async function createComplaint(input: ComplaintInput, viewer: Viewer): Promise<string> {
  if (viewer.kind === 'admin') throw new Error('Une réclamation est déposée par un client ou un conseiller.')
  const complaint = complaintSchema.parse(input)
  const supabase = createAdminClient()

  // The order must be theirs; for an advisor, one is required.
  let order: { id: string; prenom: string | null; nom: string | null; telephone: string | null; user_id: string | null } | null = null
  if (complaint.orderReference) {
    let query = supabase
      .from('orders')
      .select('id, prenom, nom, telephone, user_id, advisor_id')
      .eq('reference', complaint.orderReference)
    query = viewer.kind === 'client' ? query.eq('user_id', viewer.userId) : query.eq('advisor_id', viewer.advisorId)
    const { data } = await query.maybeSingle()
    if (!data) throw new Error('Commande introuvable.')
    order = data
  } else if (viewer.kind === 'conseiller') {
    throw new Error('Choisissez la vente concernée.')
  }

  // A machine, if given, must be on that order.
  if (complaint.unitId) {
    if (!order) throw new Error('Choisissez d’abord la commande de l’appareil.')
    const { data: unit } = await supabase
      .from('product_units')
      .select('id')
      .eq('id', complaint.unitId)
      .eq('order_id', order.id)
      .maybeSingle()
    if (!unit) throw new Error('Appareil introuvable sur cette commande.')
  }

  const clientName =
    order && `${order.prenom ?? ''} ${order.nom ?? ''}`.trim()
      ? `${order.prenom ?? ''} ${order.nom ?? ''}`.trim()
      : viewer.name || 'Client'

  const { data: created, error } = await supabase
    .from('complaints')
    .insert({
      filed_by: viewer.kind,
      // Only the client's own complaints show in their account: one filed
      // by an advisor stays between the advisor and the team.
      user_id: viewer.kind === 'client' ? viewer.userId : null,
      advisor_id: viewer.kind === 'conseiller' ? viewer.advisorId : null,
      order_id: order?.id ?? null,
      unit_id: complaint.unitId || null,
      client_name: clientName,
      telephone: complaint.telephone || order?.telephone || null,
      category: complaint.category,
      subject: complaint.subject,
    })
    .select('id')
    .single()
  if (error || !created) throw new Error(`Impossible d’enregistrer la réclamation : ${error?.message}`)

  const { error: messageError } = await supabase.from('complaint_messages').insert({
    complaint_id: created.id,
    author_kind: viewer.kind,
    author_id: viewer.kind === 'client' ? viewer.userId : viewer.advisorId,
    body: complaint.message,
  })
  if (messageError) {
    await supabase.from('complaints').delete().eq('id', created.id)
    throw new Error(`Impossible d’enregistrer le message : ${messageError.message}`)
  }
  return created.id
}

// ---------- READING ----------

type ComplaintRow = {
  id: string
  seq: number
  filed_by: ComplaintFiler
  user_id: string | null
  advisor_id: string | null
  order_id: string | null
  unit_id: string | null
  client_name: string
  telephone: string | null
  category: ComplaintSummary['category']
  subject: string
  status: ComplaintStatus
  created_at: string
  updated_at: string
  order: { reference: string } | null
  unit: { serial_number: string } | null
  advisor: { prenom: string | null; nom: string | null } | null
}

const COMPLAINT_SELECT = `
  id, seq, filed_by, user_id, advisor_id, order_id, unit_id, client_name, telephone,
  category, subject, status, created_at, updated_at,
  order:orders!complaints_order_id_fkey ( reference ),
  unit:product_units!complaints_unit_id_fkey ( serial_number ),
  advisor:advisors!complaints_advisor_id_fkey ( prenom, nom )
`

function mapSummary(row: ComplaintRow): ComplaintSummary {
  return {
    id: row.id,
    number: complaintNumber(row.seq),
    filedBy: row.filed_by,
    clientName: row.client_name,
    telephone: row.telephone,
    category: row.category,
    subject: row.subject,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    orderReference: row.order?.reference ?? null,
    serialNumber: row.unit?.serial_number ?? null,
    advisorName: row.advisor ? `${row.advisor.prenom ?? ''} ${row.advisor.nom ?? ''}`.trim() : null,
  }
}

export async function listComplaints(viewer: Viewer): Promise<ComplaintSummary[]> {
  let query = createAdminClient()
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .order('updated_at', { ascending: false })
    .limit(500)
  if (viewer.kind === 'client') query = query.eq('user_id', viewer.userId).eq('filed_by', 'client')
  if (viewer.kind === 'conseiller') query = query.eq('advisor_id', viewer.advisorId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as ComplaintRow[]).map(mapSummary)
}

async function loadOwned(id: string, viewer: Viewer): Promise<ComplaintRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createAdminClient().from('complaints').select(COMPLAINT_SELECT).eq('id', id).maybeSingle()
  const row = data as unknown as ComplaintRow | null
  if (!row) return null
  if (viewer.kind === 'client' && (row.user_id !== viewer.userId || row.filed_by !== 'client')) return null
  if (viewer.kind === 'conseiller' && row.advisor_id !== viewer.advisorId) return null
  return row
}

export async function getComplaint(id: string, viewer: Viewer): Promise<ComplaintDetail | null> {
  const row = await loadOwned(id, viewer)
  if (!row) return null
  const supabase = createAdminClient()

  let query = supabase
    .from('complaint_messages')
    .select('id, author_kind, author_id, body, internal, created_at')
    .eq('complaint_id', row.id)
    .order('created_at')
  if (viewer.kind !== 'admin') query = query.eq('internal', false)
  const { data: messages, error } = await query
  if (error) throw new Error(error.message)

  // Names to print on the thread: the team signs as "InoCasa" for the
  // client and advisor; the admin sees who wrote what.
  const advisorIds = [...new Set((messages ?? []).filter((m) => m.author_kind === 'conseiller').map((m) => m.author_id))]
  const { data: advisors } = advisorIds.length
    ? await supabase.from('advisors').select('user_id, prenom, nom').in('user_id', advisorIds)
    : { data: [] }
  const advisorNames = new Map((advisors ?? []).map((a) => [a.user_id, `${a.prenom ?? ''} ${a.nom ?? ''}`.trim()]))

  const thread: ComplaintMessage[] = (messages ?? []).map((message) => ({
    id: message.id,
    authorKind: message.author_kind,
    authorName:
      message.author_kind === 'admin'
        ? 'InoCasa'
        : message.author_kind === 'conseiller'
          ? (advisorNames.get(message.author_id) ?? 'Conseiller')
          : row.client_name,
    body: message.body,
    internal: message.internal,
    createdAt: message.created_at,
  }))

  let warranty: ComplaintDetail['warranty'] = null
  if (row.order_id && row.unit_id) {
    const found = (await orderWarranties(row.order_id)).find((w) => w.unitId === row.unit_id)
    if (found) warranty = { months: found.months, endsOn: found.endsOn, status: found.status }
  }

  return { ...mapSummary(row), messages: thread, unitId: row.unit_id, warranty }
}

// ---------- THREAD AND STATUS ----------

/** Whose complaint it is and what about, for the history. */
export async function complaintLabel(id: string): Promise<string | null> {
  const { data } = await createAdminClient().from('complaints').select('client_name, subject').eq('id', id).maybeSingle()
  return data ? `${data.client_name} — ${data.subject}` : null
}

export async function addComplaintMessage(
  id: string,
  input: z.input<typeof messageSchema>,
  viewer: Viewer,
): Promise<void> {
  const message = messageSchema.parse(input)
  const row = await loadOwned(id, viewer)
  if (!row) throw new Error('Réclamation introuvable.')
  const internal = viewer.kind === 'admin' && message.internal
  const supabase = createAdminClient()

  const { error } = await supabase.from('complaint_messages').insert({
    complaint_id: row.id,
    author_kind: viewer.kind,
    author_id: viewer.kind === 'conseiller' ? viewer.advisorId : viewer.userId,
    body: message.body,
    internal,
  })
  if (error) throw new Error(`Impossible d’envoyer le message : ${error.message}`)

  // A reply moves things along: the team answering a new complaint takes
  // it in hand; the filer writing again on a closed one reopens it.
  const nextStatus: ComplaintStatus | null =
    viewer.kind === 'admin'
      ? !internal && row.status === 'nouvelle'
        ? 'en_cours'
        : null
      : row.status === 'resolue' || row.status === 'rejetee'
        ? 'en_cours'
        : null
  await supabase
    .from('complaints')
    .update(nextStatus ? { status: nextStatus, resolved_at: null } : { updated_at: new Date().toISOString() })
    .eq('id', row.id)
}

export async function setComplaintStatus(id: string, status: ComplaintStatus, viewer: Viewer): Promise<void> {
  if (viewer.kind !== 'admin') throw new Error('Réservé à l’administration.')
  if (!(COMPLAINT_STATUSES as readonly string[]).includes(status)) throw new Error('Statut invalide.')
  const row = await loadOwned(id, viewer)
  if (!row) throw new Error('Réclamation introuvable.')
  const { error } = await createAdminClient()
    .from('complaints')
    .update({ status, resolved_at: status === 'resolue' || status === 'rejetee' ? new Date().toISOString() : null })
    .eq('id', row.id)
  if (error) throw new Error(error.message)
}
