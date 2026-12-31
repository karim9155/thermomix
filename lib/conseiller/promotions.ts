import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { logActivity, type ActorRole } from '@/lib/conseiller/activity'
import type { PromotionStatus } from '@/lib/conseiller/success-plan-format'

// Promotions of the "Plan du succès" (migration 0046). The database says
// who qualifies and pays the one-off bonuses; the admin confirms.

type Actor = { id: string; role: ActorRole }

/** PostgREST's code for a function it doesn't know: 0046 hasn't been run. */
const FUNCTION_MISSING = 'PGRST202'

type StatusRow = {
  advisor_id: string
  prenom: string
  nom: string
  plan_key: PromotionStatus['grade']
  since: string
  months: PromotionStatus['months']
  sales: number | null
  recruits: number | null
  months_met: number | null
  judged_on: string | null
  qualified: boolean
  below: boolean
}

/** Everyone, or one advisor; empty until the plan has started. */
export async function listPromotionStatus(advisorId?: string): Promise<PromotionStatus[]> {
  const { data, error } = await createAdminClient().rpc('success_plan_promotion_status', {
    p_advisor: advisorId ?? null,
  })
  if (error?.code === FUNCTION_MISSING) return []
  if (error) throw new Error(error.message)

  return (data as StatusRow[]).map((row) => ({
    advisorId: row.advisor_id,
    advisorName: `${row.prenom} ${row.nom}`,
    grade: row.plan_key,
    since: row.since,
    months: row.months,
    sales: row.sales ?? 0,
    recruits: row.recruits ?? 0,
    monthsMet: row.months_met ?? 0,
    judgedOn: row.judged_on,
    qualified: row.qualified,
    below: row.below,
  }))
}

/** Moves an advisor who qualifies to the next grade; JTL needs the letter's date. */
export async function confirmPromotion(
  advisorId: string,
  letterSignedOn: string | null,
  actor: Actor,
): Promise<void> {
  const { error } = await createAdminClient().rpc('success_plan_promote', {
    p_advisor: advisorId,
    p_letter: letterSignedOn,
    p_actor: actor.id,
  })
  // The database words its refusals for the admin, after this prefix.
  if (error) throw new Error(error.message.replace(/^promo:/, ''))

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId,
    action: 'conseiller.promotion',
    details: letterSignedOn ? { lettreIntention: letterSignedOn } : {},
  })
}

/** Moves a Team Leader who missed the targets back to JTL. */
export async function confirmDemotion(advisorId: string, actor: Actor): Promise<void> {
  const { error } = await createAdminClient().rpc('success_plan_demote', {
    p_advisor: advisorId,
    p_actor: actor.id,
  })
  if (error) throw new Error(error.message.replace(/^promo:/, ''))

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId,
    action: 'conseiller.retrogradation',
  })
}
