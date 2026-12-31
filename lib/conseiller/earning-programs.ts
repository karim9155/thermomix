import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { logActivity, type ActorRole } from '@/lib/conseiller/activity'
import type { EarningProgram, EarningProgramOutcome } from '@/lib/conseiller/earning-program'

// The newcomers' Earning Program (migration 0045). Progress is computed in
// the database, next to the commissions that depend on it.

/** PostgREST's code for a table it doesn't know: 0045 hasn't been run. */
const TABLE_MISSING = 'PGRST205'

/** Current newcomers, or just one advisor; empty before migration 0045. */
export async function listEarningPrograms(advisorId?: string): Promise<EarningProgram[]> {
  let query = createAdminClient()
    .from('earning_program_progress')
    .select(
      'advisor_id, prenom, nom, started_on, last_day, goal, full_price, sold, paid, has_legal_status, outcome',
    )
  if (advisorId) query = query.eq('advisor_id', advisorId)
  const { data, error } = await query.order('last_day', { nullsFirst: false }).order('nom')
  if (error?.code === TABLE_MISSING) return []
  if (error) throw new Error(error.message)

  return data.map((row) => ({
    advisorId: row.advisor_id,
    advisorName: `${row.prenom} ${row.nom}`,
    startedOn: row.started_on,
    lastDay: row.last_day,
    goal: row.goal,
    fullPrice: Number(row.full_price),
    sold: row.sold,
    paid: row.paid,
    hasLegalStatus: row.has_legal_status,
    abandoned: row.outcome === 'abandon',
  }))
}

export type ClosedEarningProgram = {
  advisorId: string
  advisorName: string
  outcome: EarningProgramOutcome
  sales: number
  price: number | null
  orderReference: string | null
  closedAt: string
}

/** Programs that ended with a Thermomix, latest first. */
export async function listClosedEarningPrograms(): Promise<ClosedEarningProgram[]> {
  const { data, error } = await createAdminClient()
    .from('earning_programs')
    .select(
      'advisor_id, outcome, sales, price, order_reference, closed_at, advisors ( prenom, nom )',
    )
    .neq('outcome', 'abandon')
    .order('closed_at', { ascending: false })
  if (error?.code === TABLE_MISSING) return []
  if (error) throw new Error(error.message)

  return data.map((row) => {
    const advisor = row.advisors as unknown as { prenom: string; nom: string }
    return {
      advisorId: row.advisor_id,
      advisorName: `${advisor.prenom} ${advisor.nom}`,
      outcome: row.outcome,
      sales: row.sales,
      price: row.price === null ? null : Number(row.price),
      orderReference: row.order_reference,
      closedAt: row.closed_at,
    }
  })
}

/** Ends a newcomer's program; unless they gave up, they become Conseiller. */
export async function closeEarningProgram(
  advisorId: string,
  outcome: EarningProgramOutcome,
  orderReference: string | null,
  actor: { id: string; role: ActorRole },
): Promise<void> {
  const { error } = await createAdminClient().rpc('close_earning_program', {
    p_advisor: advisorId,
    p_outcome: outcome,
    p_reference: orderReference,
    p_actor: actor.id,
  })
  if (error) {
    // The database words its refusals for the admin, after this prefix.
    throw new Error(error.message.replace(/^ep:/, ''))
  }

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId,
    action: `conseiller.earning_${outcome}`,
    details: orderReference ? { commande: orderReference } : {},
  })
}
