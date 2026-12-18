'use client'

import { useState, useTransition } from 'react'
import { COMPLAINT_STATUSES, COMPLAINT_STATUS_LABELS, type ComplaintStatus } from '@/lib/reclamations/format'

export function ComplaintStatusControl({
  status,
  update,
}: {
  status: ComplaintStatus
  update: (status: ComplaintStatus) => Promise<{ error?: string }>
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  return (
    <label className="admin-status-control">
      Statut
      <select
        value={status}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.value as ComplaintStatus
          setError(null)
          startTransition(async () => {
            const result = await update(next)
            if (result.error) setError(result.error)
          })
        }}
      >
        {COMPLAINT_STATUSES.map((item) => (
          <option key={item} value={item}>
            {COMPLAINT_STATUS_LABELS[item]}
          </option>
        ))}
      </select>
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  )
}
