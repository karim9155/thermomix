// Client-safe types and labels for the after-sales cases (migration 0041).

export const SAV_STEPS = ['recu', 'en_reparation', 'repare', 'termine'] as const
export type SavStep = (typeof SAV_STEPS)[number]

export const SAV_STEP_LABELS: Record<SavStep, string> = {
  recu: 'Reçu',
  en_reparation: 'En réparation',
  repare: 'Réparé',
  termine: 'Terminé',
}

export const SAV_STEP_TONES: Record<SavStep, string> = {
  recu: 'badge-blue',
  en_reparation: 'badge-amber',
  repare: 'badge-green',
  termine: 'badge-gray',
}

export const SAV_OUTCOMES = ['rendu', 'stock', 'rebut'] as const
export type SavOutcome = (typeof SAV_OUTCOMES)[number]

export const SAV_OUTCOME_LABELS: Record<SavOutcome, string> = {
  rendu: 'Rendu au client',
  stock: 'Remis en stock',
  rebut: 'Mis au rebut',
}

export function savNumber(seq: number): string {
  return `SAV-${String(seq).padStart(5, '0')}`
}

export type SavSummary = {
  id: string
  number: string
  unitId: string
  serialNumber: string
  sku: string
  productName: string
  /** Still on the client's order; false once exchanged, or for a shop machine. */
  ownedByClient: boolean
  clientName: string | null
  telephone: string | null
  orderReference: string | null
  problem: string
  step: SavStep
  outcome: SavOutcome | null
  replacementSerial: string | null
  receivedOn: string
  closedAt: string | null
}

export type SavEvent = { id: number; label: string; note: string | null; authorName: string; createdAt: string }

export type SavDetail = SavSummary & {
  complaint: { id: string; number: string } | null
  events: SavEvent[]
  /** Other cases of the same machine, latest first. */
  previous: { id: string; number: string; problem: string; receivedOn: string }[]
}

/** A machine a case can be opened on. */
export type SavUnit = {
  id: string
  serialNumber: string
  sku: string
  status: 'en_stock' | 'vendu' | 'hors_vente'
  note: string | null
  orderReference: string | null
  clientName: string
  telephone: string
}
