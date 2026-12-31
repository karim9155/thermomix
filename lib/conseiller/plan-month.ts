// Pure code, no imports: used by the server and the tests.

export type PlanSale = {
  robots: number
  paid: boolean
  /** Imported or otherwise outside commissions: makes active, earns nothing. */
  exempt: boolean
}

export type PlanMonthFigures = {
  /** Thermomix invoiced this month. */
  sold: number
  /** Of those, how many are not fully paid yet. */
  unpaid: number
  /** Sales still needed to be active; 0 once active. */
  toActive: number
  /** Steps whose sales are invoiced, and those already fully paid. */
  stepsReached: number
  stepsPaid: number
  /** Sales left before the next step. */
  toNextStep: number
}

/** One month of the "Plan du succès" for one advisor, as migration 0044 counts it. */
export function planMonthFigures(
  sales: PlanSale[],
  rules: { activeMinSales: number; stepSales: number },
): PlanMonthFigures {
  const count = (list: PlanSale[]) => list.reduce((sum, sale) => sum + sale.robots, 0)
  const counted = sales.filter((sale) => !sale.exempt)
  const sold = count(counted)
  const paid = count(counted.filter((sale) => sale.paid))
  return {
    sold,
    unpaid: sold - paid,
    toActive: Math.max(0, rules.activeMinSales - count(sales)),
    stepsReached: Math.floor(sold / rules.stepSales),
    stepsPaid: Math.floor(paid / rules.stepSales),
    toNextStep: rules.stepSales - (sold % rules.stepSales),
  }
}
