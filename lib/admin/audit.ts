import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { logActivity, type ActorRole } from '@/lib/conseiller/activity'
import type { Staff } from '@/lib/admin/guard'

// Who did what in the shop. Everything goes to activity_log, the
// append-only table the advisor module already writes to, so one page
// (/admin-r/historique) shows the whole team's work.
//
// Shop actions are named 'boutique.*' and carry no advisor_id: that keeps
// them out of the feeds advisors see. An order here is entity type
// 'commande', not 'order', for the same reason — 'order' entries make up
// the timeline an advisor reads on their own sale.

export type ShopEntity = 'commande' | 'devis' | 'client' | 'reclamation' | 'produit' | 'promo' | 'sav'

/** Records one shop action by a staff member. Call it once it succeeded. */
export async function logShopAction(
  staff: Staff,
  action: `boutique.${string}`,
  entity: { type: ShopEntity; id: string },
  details: Record<string, unknown> = {},
): Promise<void> {
  await logActivity({
    actorId: staff.id,
    actorRole: 'admin',
    advisorId: null,
    action,
    entityType: entity.type,
    entityId: entity.id,
    details,
  })
}

/**
 * Records something a customer did from their account. The table only
 * knows the roles conseiller / admin / systeme, so the entry is stored as
 * 'systeme' and marked in its details; listAudit() turns it back into
 * 'client'.
 */
export async function logCustomerAction(
  customer: { id: string; name: string },
  action: `boutique.${string}`,
  entity: { type: ShopEntity; id: string },
  details: Record<string, unknown> = {},
): Promise<void> {
  await logActivity({
    actorId: customer.id,
    actorRole: 'systeme',
    advisorId: null,
    action,
    entityType: entity.type,
    entityId: entity.id,
    details: { ...details, acteur: customer.name || 'Client', compte: 'client' },
  })
}

// ---------- READING ----------

export type AuditEntry = {
  id: number
  createdAt: string
  actorName: string
  actorRole: ActorRole | 'client'
  action: string
  entityType: string | null
  entityId: string | null
  /** The advisor the entry is about, when it is about one. */
  advisorId: string | null
  advisorName: string | null
  /** The team member the entry is about, when it is about one. */
  memberName: string | null
  details: Record<string, unknown>
}

type Row = {
  id: number
  actor_id: string | null
  actor_role: ActorRole
  advisor_id: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  details: Record<string, unknown> | null
  created_at: string
}

/** Newest first. `prefixes` keeps only actions starting with one of them. */
export async function listAudit(options: {
  actorId?: string
  prefixes?: readonly string[]
  /** ISO instants, `to` exclusive. */
  from: string
  to: string
  limit: number
}): Promise<AuditEntry[]> {
  const supabase = createAdminClient()

  const [rows, staff, advisors] = await Promise.all([
    fetchAll(
      (from, to) => {
        let query = supabase
          .from('activity_log')
          .select('id, actor_id, actor_role, advisor_id, action, entity_type, entity_id, details, created_at')
          .gte('created_at', options.from)
          .lt('created_at', options.to)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
        if (options.actorId) query = query.eq('actor_id', options.actorId)
        if (options.prefixes?.length) {
          query = query.or(options.prefixes.map((prefix) => `action.like.${prefix}*`).join(','))
        }
        return query.range(from, to)
      },
      { max: options.limit },
    ),
    supabase.from('admin_users').select('user_id, full_name, email'),
    fetchAll((from, to) =>
      supabase.from('advisors').select('user_id, prenom, nom').order('user_id').range(from, to),
    ),
  ])
  if (staff.error) throw new Error(staff.error.message)

  const staffNames = new Map(
    (staff.data ?? []).map((member) => [member.user_id, member.full_name?.trim() || member.email]),
  )
  const advisorNames = new Map(
    (advisors as { user_id: string; prenom: string; nom: string }[]).map((advisor) => [
      advisor.user_id,
      `${advisor.prenom} ${advisor.nom}`.trim(),
    ]),
  )

  return (rows as Row[]).map((row) => {
    const details = row.details ?? {}
    // The name saved with the entry is what still identifies a member
    // removed from the team since.
    const saved = typeof details.acteur === 'string' ? details.acteur : null
    const isCustomer = details.compte === 'client'
    const actorName = isCustomer
      ? (saved ?? 'Client')
      : row.actor_id
        ? (staffNames.get(row.actor_id) ?? advisorNames.get(row.actor_id) ?? saved ?? 'Compte supprimé')
        : 'Système'
    return {
      id: row.id,
      createdAt: row.created_at,
      actorName,
      actorRole: isCustomer ? 'client' : row.actor_role,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      advisorId: row.advisor_id,
      memberName: row.entity_type === 'admin_user' && row.entity_id ? (staffNames.get(row.entity_id) ?? null) : null,
      advisorName: row.advisor_id ? (advisorNames.get(row.advisor_id) ?? null) : null,
      details,
    }
  })
}
