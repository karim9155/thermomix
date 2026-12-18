import { WARRANTY_STATUS_LABELS, type Warranty } from '@/lib/admin/warranty-format'
import { formatDay } from '@/components/admin/effect-badge'

export function WarrantyBadge({ warranty }: { warranty: Pick<Warranty, 'status'> }) {
  return <span className={`warranty-badge warranty-${warranty.status}`}>{WARRANTY_STATUS_LABELS[warranty.status]}</span>
}

/** "24 mois · jusqu'au 10/01/2027" */
export function warrantyLine(warranty: Pick<Warranty, 'months' | 'endsOn'>): string {
  return `${warranty.months} mois · jusqu’au ${formatDay(warranty.endsOn)}`
}
