'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/admin/guard'
import { savePlanAmounts, savePlanSettings, setPlanStart } from '@/lib/conseiller/success-plan'
import {
  allPlanAmountsSchema,
  BONUS_GRADES,
  PLAN_AMOUNT_ROWS,
  planSettingsSchema,
} from '@/lib/conseiller/success-plan-format'

export type PlanActionState = { error?: string; success?: boolean }

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

async function adminActor() {
  const admin = await requireStaff('plan')
  return { id: admin.id, role: 'admin' as const }
}

/** Every bonus of every grade, saved together. Fields are named "jtl.stepBonus". */
export async function savePlanAmountsAction(
  _prevState: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const parsed = allPlanAmountsSchema.safeParse(
    Object.fromEntries(
      BONUS_GRADES.map((key) => [
        key,
        Object.fromEntries(
          PLAN_AMOUNT_ROWS.map(({ field }) => [
            field,
            String(formData.get(`${key}.${field}`) ?? ''),
          ]),
        ),
      ]),
    ),
  )
  if (!parsed.success) return { error: parsed.error.issues[0]?.message }

  try {
    await savePlanAmounts(parsed.data, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/admin-r/conseillers/plan-du-succes')
  return { success: true }
}

export async function savePlanSettingsAction(
  _prevState: PlanActionState,
  formData: FormData,
): Promise<PlanActionState> {
  const parsed = planSettingsSchema.safeParse({
    activeMinSales: String(formData.get('activeMinSales') ?? ''),
    epDays: String(formData.get('epDays') ?? ''),
    epSales: String(formData.get('epSales') ?? ''),
    epPrice: String(formData.get('epPrice') ?? ''),
    jtlSales: String(formData.get('jtlSales') ?? ''),
    jtlRecruits: String(formData.get('jtlRecruits') ?? ''),
    jtlMonths: String(formData.get('jtlMonths') ?? ''),
    tlSales: String(formData.get('tlSales') ?? ''),
    tlRecruits: String(formData.get('tlRecruits') ?? ''),
    tlMonths: String(formData.get('tlMonths') ?? ''),
    tlWindow: String(formData.get('tlWindow') ?? ''),
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message }

  try {
    await savePlanSettings(parsed.data, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/admin-r/conseillers/plan-du-succes')
  return { success: true }
}

/** Launch month as 'YYYY-MM-01', or null to call the launch off. */
export async function setPlanStartAction(startsOn: string | null): Promise<PlanActionState> {
  if (startsOn !== null && !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(startsOn)) {
    return { error: 'Mois invalide.' }
  }
  try {
    await setPlanStart(startsOn, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  // Launching opens the plan's grades, wherever a grade can be chosen.
  revalidatePath('/admin-r', 'layout')
  return { success: true }
}
