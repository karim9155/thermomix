// Client-safe: types, labels and schemas of the "Plan du succès".

import { z } from 'zod'
import { amountField, type CommissionKind } from '@/lib/conseiller/format'
import type { PlanMonthFigures } from '@/lib/conseiller/plan-month'

/** The plan's grades, lowest first (grades.plan_key, migration 0043). */
export type PlanKey = 'newcomer' | 'conseiller' | 'jtl' | 'tl'

/** Newcomers earn a Thermomix through the Earning Program, not bonuses. */
export const BONUS_GRADES = ['conseiller', 'jtl', 'tl'] as const
export type BonusGrade = (typeof BONUS_GRADES)[number]

export type PlanAmounts = {
  saleBonus: number
  stepSales: number
  stepBonus: number
  recruitmentBonus: number
  teamSaleBonus: number
  nominationBonus: number
  promoteOutBonus: number
}

export const PLAN_AMOUNT_ROWS: { field: keyof PlanAmounts; label: string; hint: string }[] = [
  { field: 'saleBonus', label: 'Vente personnelle (TND)', hint: 'Par Thermomix vendu' },
  { field: 'stepSales', label: 'Palier (nombre de ventes)', hint: 'Ventes du même mois' },
  { field: 'stepBonus', label: 'Bonus de palier (TND)', hint: 'À chaque palier atteint' },
  { field: 'recruitmentBonus', label: 'Recrutement (TND)', hint: 'Par recrue active' },
  {
    field: 'teamSaleBonus',
    label: "Ventes d'équipe (TND)",
    hint: 'Par Thermomix, hors ventes personnelles',
  },
  {
    field: 'nominationBonus',
    label: 'Nomination (TND)',
    hint: "Une seule fois, à l'accès au grade",
  },
  {
    field: 'promoteOutBonus',
    label: 'Promote Out (TND)',
    hint: 'Par Team Leader qui sort du groupe',
  },
]

/** A bonus earned but waiting for a month in which the advisor sells. */
export type PendingBonus = {
  id: string
  kind: CommissionKind
  advisorId: string
  advisorName: string
  amount: number
  /** The month it was earned for. */
  month: string
  label: string
}

/** The month under way, for one advisor. */
export type PlanMonth = PlanMonthFigures & {
  month: string
  amounts: PlanAmounts
  /** Bonuses earned this month on fully paid sales, by kind. */
  earned: { kind: CommissionKind; amount: number }[]
}

export type PlanSettings = {
  activeMinSales: number
  epDays: number
  epSales: number
  epPrice: number
  jtlSales: number
  jtlRecruits: number
  jtlMonths: number
  tlSales: number
  tlRecruits: number
  tlMonths: number
  tlWindow: number
}

/** The promotion rules in words, for each grade that has some. */
export function promotionRule(key: string | null, settings: PlanSettings): string | null {
  if (key === 'jtl') {
    return `${settings.jtlSales} ventes et ${settings.jtlRecruits} recrues en ${settings.jtlMonths} mois, avec lettre d'intention`
  }
  if (key === 'tl') {
    return `${settings.tlSales} ventes et ${settings.tlRecruits} recrues par mois, ${settings.tlMonths} mois de suite`
  }
  return null
}

/** Where an advisor stands towards the next grade, or towards keeping TL. */
export type PromotionStatus = {
  advisorId: string
  advisorName: string
  grade: BonusGrade
  /** What counts starts this day. */
  since: string
  /** Latest months, oldest first; `met` is about the Team Leader figures. */
  months: { month: string; sales: number; recruits: number; met: boolean }[]
  /** Conseiller only: totals over the JTL period. */
  sales: number
  recruits: number
  /** JTL: months in a row. TL: months met in the window. */
  monthsMet: number
  /** TL only: first day the grade can be lost. */
  judgedOn: string | null
  qualified: boolean
  below: boolean
}

export type SuccessPlan = {
  /** First day of the launch month; null while the plan is not launched. */
  startsOn: string | null
  /** The launch month has come: the plan now pays. */
  started: boolean
  settings: PlanSettings
  grades: { key: BonusGrade; gradeId: string; name: string; amounts: PlanAmounts }[]
}

const wholeNumber = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, `${label} invalide.`)
    .transform(Number)
    .refine((value) => value >= min && value <= max, `${label} : entre ${min} et ${max}.`)

export const planAmountsSchema = z.object({
  saleBonus: amountField('Bonus de vente personnelle'),
  stepSales: wholeNumber('Palier', 1, 100),
  stepBonus: amountField('Bonus de palier'),
  recruitmentBonus: amountField('Bonus de recrutement'),
  teamSaleBonus: amountField("Bonus de ventes d'équipe"),
  nominationBonus: amountField('Bonus de nomination'),
  promoteOutBonus: amountField('Bonus Promote Out'),
})

export const allPlanAmountsSchema = z.object({
  conseiller: planAmountsSchema,
  jtl: planAmountsSchema,
  tl: planAmountsSchema,
})

/** One line on where an advisor stands, for the admin. */
export function promotionProgress(status: PromotionStatus, settings: PlanSettings): string {
  if (status.grade === 'conseiller') {
    return `${status.sales} / ${settings.jtlSales} ventes, ${status.recruits} / ${settings.jtlRecruits} recrues`
  }
  if (status.grade === 'jtl') return `${status.monthsMet} / ${settings.tlMonths} mois de suite`
  return `${status.monthsMet} mois réussi(s), ${settings.tlMonths} requis sur ${settings.tlWindow}`
}

export const planSettingsSchema = z
  .object({
    activeMinSales: wholeNumber('Ventes minimum pour être actif', 0, 100),
    epDays: wholeNumber('Durée du programme', 1, 365),
    epSales: wholeNumber('Ventes à réaliser', 1, 50),
    epPrice: amountField('Prix du Thermomix').refine(
      (value) => value > 0,
      'Indiquez le prix du Thermomix.',
    ),
    jtlSales: wholeNumber('Ventes pour devenir JTL', 0, 500),
    jtlRecruits: wholeNumber('Recrues pour devenir JTL', 0, 100),
    jtlMonths: wholeNumber('Mois pour devenir JTL', 1, 24),
    tlSales: wholeNumber('Ventes par mois pour TL', 0, 100),
    tlRecruits: wholeNumber('Recrues par mois pour TL', 0, 100),
    tlMonths: wholeNumber('Mois à réussir pour TL', 1, 24),
    tlWindow: wholeNumber('Période de maintien', 1, 24),
  })
  .refine((values) => values.tlWindow >= values.tlMonths, {
    message: 'La période de maintien ne peut pas être plus courte que les mois à réussir.',
  })
