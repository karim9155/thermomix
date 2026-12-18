'use client'

import { useState, useTransition } from 'react'
import { reassignClientAdvisorAction } from '@/app/admin-r/(dashboard)/clientele/actions'

/**
 * Hands a client over to another advisor, from the client's page. Every
 * advisor is listed so the current one shows, but a suspended advisor
 * can't be chosen.
 */
export function ClientAdvisorControl({
  clientId,
  clientName,
  currentAdvisorId,
  advisors,
}: {
  clientId: string
  clientName: string
  currentAdvisorId: string
  advisors: { id: string; name: string; suspended: boolean }[]
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function reassign(advisorId: string) {
    if (advisorId === currentAdvisorId) return
    const target = advisors.find((advisor) => advisor.id === advisorId)?.name ?? 'ce conseiller'
    // Spelled out because past sales — and their commissions — stay put.
    if (!window.confirm(`Confier ${clientName} à ${target} ? Ses ventes passées restent à son conseiller actuel.`)) {
      return
    }

    setError(null)
    startTransition(async () => {
      const result = await reassignClientAdvisorAction(clientId, advisorId)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="admin-status-control">
      <label htmlFor="client-advisor">Réattribuer</label>
      <select
        id="client-advisor"
        value={currentAdvisorId}
        disabled={pending}
        onChange={(event) => reassign(event.target.value)}
      >
        {advisors.map((advisor) => (
          <option key={advisor.id} value={advisor.id} disabled={advisor.suspended}>
            {advisor.name}
            {advisor.suspended ? ' (suspendu)' : ''}
          </option>
        ))}
      </select>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  )
}
