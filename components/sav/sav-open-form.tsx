'use client'

import { useState, useTransition } from 'react'
import { openSavCaseAction } from '@/app/admin-r/(dashboard)/reclamations/sav/actions'

/** Opens a case on one machine; success goes to the case. */
export function SavOpenForm({
  unitId,
  complaintId,
  defaults,
  today,
}: {
  unitId: string
  complaintId: string
  defaults: { clientName: string; telephone: string; problem: string }
  today: string
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const text = (name: string) => String(data.get(name) ?? '')
    setError(null)
    startTransition(async () => {
      const result = await openSavCaseAction({
        unitId,
        complaintId,
        problem: text('problem'),
        clientName: text('clientName'),
        telephone: text('telephone'),
        receivedOn: text('receivedOn'),
      })
      if (result?.error) setError(result.error)
    })
  }

  return (
    <form className="advisor-stack-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="wide">
          Panne constatée
          <textarea name="problem" rows={4} required minLength={3} maxLength={2000} defaultValue={defaults.problem} placeholder="Ex. L’écran reste noir au démarrage" />
        </label>
        <label>
          Client (facultatif)
          <input name="clientName" maxLength={160} defaultValue={defaults.clientName} />
        </label>
        <label>
          Téléphone (facultatif)
          <input type="tel" name="telephone" maxLength={30} defaultValue={defaults.telephone} />
        </label>
        <label>
          Reçu le
          <input type="date" name="receivedOn" required max={today} defaultValue={today} />
        </label>
      </div>
      <div className="admin-form-actions">
        {error ? <p className="field-error">{error}</p> : <span />}
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? 'Enregistrement…' : 'Ouvrir le dossier'}
        </button>
      </div>
    </form>
  )
}
