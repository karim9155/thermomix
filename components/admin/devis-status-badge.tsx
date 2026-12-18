import type { DevisStatus } from '@/lib/invoice/devis'

const LABELS: Record<DevisStatus, { label: string; tone: string }> = {
  en_attente: { label: 'En attente', tone: 'badge-amber' },
  expire: { label: 'Expiré', tone: 'badge-gray' },
  converti: { label: 'Converti en vente', tone: 'badge-green' },
}

export function DevisStatusBadge({ status }: { status: DevisStatus }) {
  const { label, tone } = LABELS[status]
  return <span className={`admin-badge ${tone}`}>{label}</span>
}
