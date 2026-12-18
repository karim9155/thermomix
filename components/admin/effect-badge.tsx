import { EFFECT_STATUS_LABELS, type OrderEffect } from '@/lib/admin/payment-format'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

/** "2026-12-18" → "18/12/2026". */
export function formatDay(iso: string): string {
  return dateFormatter.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
}

export function EffectStatusBadge({ effect }: { effect: Pick<OrderEffect, 'status'> }) {
  return <span className={`effect-badge effect-${effect.status}`}>{EFFECT_STATUS_LABELS[effect.status]}</span>
}
