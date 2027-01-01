import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { todayInTunis } from '@/lib/conseiller/sales'
import { planMonthFigures } from '@/lib/conseiller/plan-month'
import { logActivity, type ActorRole } from '@/lib/conseiller/activity'
import {
  BONUS_GRADES,
  type BonusGrade,
  type PendingBonus,
  type PlanAmounts,
  type PlanMonth,
  type PlanSettings,
  type SuccessPlan,
} from '@/lib/conseiller/success-plan-format'

// The "Plan du succès" (migrations 0043 and 0044): its settings, its
// launch, and the bonuses waiting to be paid. The calculation itself lives
// in the database, next to the commission engine it takes over from.

type Actor = { id: string; role: ActorRole }

/** The date of each grade's first amounts, valid from any launch month. */
const INITIAL_RULE_DATE = '2000-01-01'

/** PostgREST's code for a table it doesn't know: the migration hasn't been run. */
const TABLE_MISSING = 'PGRST205'

async function planStart(): Promise<string | null> {
  const supabase = createAdminClient()
  const { data, error } = await supabase.from('success_plan').select('starts_on').single()
  if (error) throw new Error(error.message)
  return data.starts_on
}

/** First day of the month after `today`. */
function nextMonth(today: string): string {
  const [year, month] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
}

type AmountsRow = {
  sale_bonus: number
  step_sales: number
  step_bonus: number
  recruitment_bonus: number
  team_sale_bonus: number
  nomination_bonus: number
  promote_out_bonus: number
}

function mapAmounts(row: AmountsRow): PlanAmounts {
  return {
    saleBonus: Number(row.sale_bonus),
    stepSales: row.step_sales,
    stepBonus: Number(row.step_bonus),
    recruitmentBonus: Number(row.recruitment_bonus),
    teamSaleBonus: Number(row.team_sale_bonus),
    nominationBonus: Number(row.nomination_bonus),
    promoteOutBonus: Number(row.promote_out_bonus),
  }
}

/** The plan with its latest amounts, or null before migration 0043. */
export async function getSuccessPlan(): Promise<SuccessPlan | null> {
  const supabase = createAdminClient()
  const [plan, rules] = await Promise.all([
    supabase.from('success_plan').select('*').single(),
    supabase
      .from('success_plan_rules')
      .select(
        'grade_id, sale_bonus, step_sales, step_bonus, recruitment_bonus, team_sale_bonus, nomination_bonus, promote_out_bonus, grades ( name, plan_key )',
      )
      .order('effective_from', { ascending: false }),
  ])
  if (plan.error?.code === TABLE_MISSING) return null
  if (plan.error) throw new Error(plan.error.message)
  if (rules.error) throw new Error(rules.error.message)

  // Newest first, so the first row of each grade is the one to show.
  const latest = rules.data.filter(
    (row, index) => rules.data.findIndex((other) => other.grade_id === row.grade_id) === index,
  )
  const grades = latest.map((row) => {
    const grade = row.grades as unknown as { name: string; plan_key: BonusGrade }
    return {
      key: grade.plan_key,
      gradeId: row.grade_id as string,
      name: grade.name,
      amounts: mapAmounts(row),
    }
  })

  return {
    startsOn: plan.data.starts_on,
    started: plan.data.starts_on !== null && plan.data.starts_on <= todayInTunis(),
    settings: {
      activeMinSales: plan.data.active_min_sales,
      epDays: plan.data.ep_days,
      epSales: plan.data.ep_sales,
      epPrice: Number(plan.data.ep_price),
      // Defaults: the columns come with migration 0046.
      jtlSales: plan.data.jtl_sales ?? 9,
      jtlRecruits: plan.data.jtl_recruits ?? 3,
      jtlMonths: plan.data.jtl_months ?? 3,
      tlSales: plan.data.tl_sales ?? 2,
      tlRecruits: plan.data.tl_recruits ?? 2,
      tlMonths: plan.data.tl_months ?? 3,
      tlWindow: plan.data.tl_window ?? 6,
    },
    grades: grades.sort((a, b) => BONUS_GRADES.indexOf(a.key) - BONUS_GRADES.indexOf(b.key)),
  }
}

async function hasStarted(): Promise<boolean> {
  const startsOn = await planStart()
  return startsOn !== null && startsOn <= todayInTunis()
}

/**
 * Until the plan starts, its amounts have never paid anyone, so they are
 * corrected in place. After that a change is a new version from the next
 * month on: a month under way, or already paid, is never revalued.
 */
export async function savePlanAmounts(
  amounts: Record<BonusGrade, PlanAmounts>,
  actor: Actor,
): Promise<void> {
  const effectiveFrom = (await hasStarted()) ? nextMonth(todayInTunis()) : INITIAL_RULE_DATE
  const supabase = createAdminClient()
  const { data: grades, error: gradesError } = await supabase
    .from('grades')
    .select('id, plan_key')
    .in('plan_key', [...BONUS_GRADES])
  if (gradesError) throw new Error(gradesError.message)

  // One upsert for the three grades: all saved, or none.
  const { error } = await supabase.from('success_plan_rules').upsert(
    grades.map((grade) => {
      const values = amounts[grade.plan_key as BonusGrade]
      return {
        grade_id: grade.id,
        effective_from: effectiveFrom,
        sale_bonus: values.saleBonus,
        step_sales: values.stepSales,
        step_bonus: values.stepBonus,
        recruitment_bonus: values.recruitmentBonus,
        team_sale_bonus: values.teamSaleBonus,
        nomination_bonus: values.nominationBonus,
        promote_out_bonus: values.promoteOutBonus,
        created_by: actor.id,
      }
    }),
    { onConflict: 'grade_id,effective_from' },
  )
  if (error) throw new Error(error.message)

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId: null,
    action: 'plan.montants_modifies',
    entityType: 'plan',
    details: { ...amounts, aPartirDu: effectiveFrom },
  })
}

/** These have no versions: changing them later would rewrite past months. */
export async function savePlanSettings(settings: PlanSettings, actor: Actor): Promise<void> {
  if (await hasStarted()) {
    throw new Error('Le plan a démarré : ces réglages ne peuvent plus être modifiés.')
  }
  const supabase = createAdminClient()
  const { error } = await supabase
    .from('success_plan')
    .update({
      active_min_sales: settings.activeMinSales,
      ep_days: settings.epDays,
      ep_sales: settings.epSales,
      ep_price: settings.epPrice,
      jtl_sales: settings.jtlSales,
      jtl_recruits: settings.jtlRecruits,
      jtl_months: settings.jtlMonths,
      tl_sales: settings.tlSales,
      tl_recruits: settings.tlRecruits,
      tl_months: settings.tlMonths,
      tl_window: settings.tlWindow,
    })
    .eq('id', true)
  if (error) throw new Error(error.message)

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId: null,
    action: 'plan.reglages_modifies',
    entityType: 'plan',
    details: settings,
  })
}

/** Whether the plan's grades may be handed out yet. */
export async function isPlanLaunched(): Promise<boolean> {
  return (await planStart()) !== null
}

/** Sets or moves the launch month ('YYYY-MM-01'), or removes it with null. */
export async function setPlanStart(startsOn: string | null, actor: Actor): Promise<void> {
  const { error } = await createAdminClient().rpc('set_success_plan_start', { p_date: startsOn })
  if (error?.message.includes('plan_demarre')) throw new Error('Le plan a déjà démarré.')
  if (error?.message.includes('date_invalide')) throw new Error('Choisissez ce mois-ci ou un mois à venir.')
  if (error) throw new Error(error.message)

  await logActivity({
    actorId: actor.id,
    actorRole: actor.role,
    advisorId: null,
    action: startsOn ? 'plan.lancement_fixe' : 'plan.lancement_annule',
    entityType: 'plan',
    details: startsOn ? { info: startsOn.slice(0, 7) } : {},
  })
}

type PendingRow = {
  id: string
  kind: PendingBonus['kind']
  advisor_id: string
  amount: number
  activity_month: string
  label: string
}

/** Bonuses waiting for their advisor to be active, for one advisor or all. */
export async function listPendingBonuses(advisorId?: string): Promise<PendingBonus[]> {
  const supabase = createAdminClient()
  // Nothing can wait before the plan starts, nor before migration 0044.
  if (!(await hasStarted())) return []

  const rows = (await fetchAll((from, to) => {
    let query = supabase
      .from('success_plan_pending')
      .select('id, kind, advisor_id, amount, activity_month, label')
    if (advisorId) query = query.eq('advisor_id', advisorId)
    return query.order('activity_month').order('id').range(from, to)
  })) as PendingRow[]
  if (rows.length === 0) return []

  const { data: advisors, error } = await supabase
    .from('advisors')
    .select('user_id, prenom, nom')
    .in('user_id', [...new Set(rows.map((row) => row.advisor_id))])
  if (error) throw new Error(error.message)
  const names = new Map(advisors.map((row) => [row.user_id, `${row.prenom} ${row.nom}`]))

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    advisorId: row.advisor_id,
    advisorName: names.get(row.advisor_id) ?? '—',
    amount: Number(row.amount),
    month: row.activity_month,
    label: row.label,
  }))
}

/**
 * The month under way for one advisor: null before the plan starts, and
 * for grades that earn no bonus (Newcomer).
 */
export async function getPlanMonth(advisorId: string): Promise<PlanMonth | null> {
  if (!(await hasStarted())) return null
  const supabase = createAdminClient()
  const month = `${todayInTunis().slice(0, 7)}-01`

  const { data: advisor, error: advisorError } = await supabase
    .from('advisors')
    .select('grade_id')
    .eq('user_id', advisorId)
    .single()
  if (advisorError) throw new Error(advisorError.message)

  const [plan, rule, sales, bonuses] = await Promise.all([
    supabase.from('success_plan').select('active_min_sales').single(),
    supabase
      .from('success_plan_rules')
      .select('*')
      .eq('grade_id', advisor.grade_id)
      .lte('effective_from', month)
      .order('effective_from', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('success_plan_sales')
      .select('robots, paid, exempt')
      .eq('advisor_id', advisorId)
      .eq('sold_month', month),
    supabase
      .from('success_plan_bonuses')
      .select('kind, amount')
      .eq('advisor_id', advisorId)
      .eq('activity_month', month)
      .eq('cancelled', false),
  ])
  for (const result of [plan, rule, sales, bonuses]) {
    if (result.error) throw new Error(result.error.message)
  }
  if (!rule.data) return null

  const amounts = mapAmounts(rule.data)
  const earned = new Map<PlanMonth['earned'][number]['kind'], number>()
  for (const bonus of bonuses.data!) {
    earned.set(bonus.kind, (earned.get(bonus.kind) ?? 0) + Number(bonus.amount))
  }

  return {
    month,
    amounts,
    ...planMonthFigures(sales.data!, {
      activeMinSales: plan.data!.active_min_sales,
      stepSales: amounts.stepSales,
    }),
    earned: [...earned].map(([kind, amount]) => ({ kind, amount })),
  }
}
