// Pure code, no imports: used by the server and the tests.

export type PlanAwards = { teamRobots: number; promoteOuts: number }

export type AwardBonusRow = {
  advisor_id: string
  kind: string
  orders: { order_items: { sku: string; quantity: number }[] } | null
}

/** Counts what each Team Leader's standing bonuses are for. */
export function tallyPlanAwards(
  rows: AwardBonusRow[],
  robotSkus: ReadonlySet<string>,
): Map<string, PlanAwards> {
  const result = new Map<string, PlanAwards>()
  for (const row of rows) {
    const awards = result.get(row.advisor_id) ?? { teamRobots: 0, promoteOuts: 0 }
    if (row.kind === 'promote_out') awards.promoteOuts += 1
    if (row.kind === 'equipe') {
      for (const item of row.orders?.order_items ?? []) {
        if (robotSkus.has(item.sku)) awards.teamRobots += item.quantity
      }
    }
    result.set(row.advisor_id, awards)
  }
  return result
}
