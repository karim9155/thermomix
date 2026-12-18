// Client-safe warranty types and date maths (step 10).

export type WarrantyStatus = 'active' | 'bientot' | 'expiree'

export const WARRANTY_STATUS_LABELS: Record<WarrantyStatus, string> = {
  active: 'Sous garantie',
  bientot: 'Expire bientôt',
  expiree: 'Expirée',
}

/** "Expire bientôt" this many days ahead. */
export const WARRANTY_SOON_DAYS = 60

export type Warranty = {
  unitId: string
  serialNumber: string
  sku: string
  productName: string
  months: number
  /** Sale date and last covered day, 'YYYY-MM-DD'. */
  startsOn: string
  endsOn: string
  status: WarrantyStatus
  daysLeft: number
  orderReference: string
  clientName: string
  telephone: string
}

/** 'YYYY-MM-DD' + n months, clamped to the month's end (31/01 + 1 → 28/02). */
export function addMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target.toISOString().slice(0, 10)
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000)
}

/** A warranty of `months` from `startsOn`, as it stands on `today`. */
export function warrantyWindow(startsOn: string, months: number, today: string) {
  const endsOn = addMonths(startsOn, months)
  const daysLeft = daysBetween(today, endsOn)
  const status: WarrantyStatus = daysLeft < 0 ? 'expiree' : daysLeft <= WARRANTY_SOON_DAYS ? 'bientot' : 'active'
  return { endsOn, daysLeft, status }
}
