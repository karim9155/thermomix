// Pure code, no imports: used by the server, the browser and the tests.

/**
 * What a newcomer still pays for their own Thermomix after each
 * qualifying sale. Every sale takes off an equal share of the price; the
 * result is rounded to the dinar, as in the client's table (5 800 DT and
 * 6 sales: 4 833, 3 867, 2 900, 1 933, 967, 0).
 */
export function earningProgramPrices(price: number, salesNeeded: number): number[] {
  return Array.from({ length: salesNeeded }, (_, index) =>
    Math.round((price * (salesNeeded - index - 1)) / salesNeeded),
  )
}

export type EarningProgramOutcome = 'gagne' | 'achat' | 'abandon'

export type EarningProgram = {
  advisorId: string
  advisorName: string
  /** Null until the first workshop is done, or while the plan hasn't started. */
  startedOn: string | null
  /** Last day a sale can count. */
  lastDay: string | null
  goal: number
  fullPrice: number
  /** Thermomix invoiced, and how many of those are fully paid. */
  sold: number
  paid: number
  hasLegalStatus: boolean
  /** The newcomer left without a Thermomix. */
  abandoned: boolean
}

export type EarningProgramStage = 'attente' | 'en_cours' | 'objectif' | 'termine'

export function earningProgramStage(
  program: Pick<EarningProgram, 'startedOn' | 'lastDay' | 'sold' | 'goal'>,
  today: string,
): EarningProgramStage {
  if (!program.startedOn || !program.lastDay) return 'attente'
  if (program.sold >= program.goal) return 'objectif'
  return today > program.lastDay ? 'termine' : 'en_cours'
}

/** What the Thermomix costs after `sold` sales. */
export function currentPrice(fullPrice: number, goal: number, sold: number): number {
  return sold === 0 ? fullPrice : earningProgramPrices(fullPrice, goal)[Math.min(sold, goal) - 1]
}

/** Days left to sell, the last day included; 0 once it has passed. */
export function daysLeft(lastDay: string, today: string): number {
  return Math.max(0, Math.round((Date.parse(lastDay) - Date.parse(today)) / 86_400_000) + 1)
}
