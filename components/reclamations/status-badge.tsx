import { COMPLAINT_STATUS_LABELS, type ComplaintStatus } from '@/lib/reclamations/format'

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return <span className={`complaint-badge complaint-${status}`}>{COMPLAINT_STATUS_LABELS[status]}</span>
}

const dateTime = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Tunis',
})

export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso))
}
