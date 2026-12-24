'use client'

import { useState, useTransition } from 'react'
import {
  exchangeSavUnitAction,
  moveSavCaseAction,
  type SavState,
} from '@/app/admin-r/(dashboard)/reclamations/sav/actions'
import { SAV_OUTCOME_LABELS, SAV_STEP_LABELS, type SavOutcome, type SavStep } from '@/lib/sav/format'

const OPEN_STEPS: SavStep[] = ['recu', 'en_reparation', 'repare']

/** Step, note and closing of a case. A closed one only takes notes. */
export function SavStepForm({ id, step, ownedByClient }: { id: string; step: SavStep; ownedByClient: boolean }) {
  const closed = step === 'termine'
  // "termine:rendu" closes the case with that outcome.
  const [choice, setChoice] = useState<string>(step)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const outcomes: SavOutcome[] = ownedByClient ? ['rendu'] : ['stock', 'rebut']

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const [next, outcome] = choice.split(':') as [SavStep, SavOutcome | undefined]
    if (outcome && !window.confirm(`Terminer le dossier : ${SAV_OUTCOME_LABELS[outcome].toLowerCase()} ? Il ne pourra plus être rouvert.`)) return
    setError(null)
    startTransition(async () => {
      const result = await moveSavCaseAction(id, { step: next, outcome: outcome ?? null, note })
      if (result.error) setError(result.error)
      else {
        setNote('')
        setChoice(next)
      }
    })
  }

  return (
    <form className="advisor-stack-form" onSubmit={submit}>
      <div className="form-grid">
        {closed ? null : (
          <label className="wide">
            Étape
            <select value={choice} disabled={pending} onChange={(event) => setChoice(event.target.value)}>
              {OPEN_STEPS.map((item) => (
                <option key={item} value={item}>
                  {SAV_STEP_LABELS[item]}
                </option>
              ))}
              {outcomes.map((item) => (
                <option key={item} value={`termine:${item}`}>
                  Terminé : {SAV_OUTCOME_LABELS[item].toLowerCase()}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="wide">
          Note{closed || choice === step ? '' : ' (facultatif)'}
          <textarea
            rows={3}
            maxLength={2000}
            value={note}
            disabled={pending}
            required={closed || choice === step}
            placeholder="Ex. Pièce commandée chez Vorwerk"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
      <div className="admin-form-actions">
        {error ? <p className="field-error">{error}</p> : <span />}
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? 'Enregistrement…' : closed || choice === step ? 'Ajouter la note' : 'Enregistrer'}
        </button>
      </div>
    </form>
  )
}

/** Hands the client a machine from the stock in place of theirs. */
export function SavExchangeForm({
  id,
  serialNumber,
  available,
}: {
  id: string
  serialNumber: string
  available: { id: string; serialNumber: string }[]
}) {
  const [unitId, setUnitId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  if (available.length === 0) return <p className="admin-empty">Aucun appareil de ce modèle en stock.</p>

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const chosen = available.find((unit) => unit.id === unitId)
    if (!chosen) return
    if (!window.confirm(`Donner ${chosen.serialNumber} au client à la place de ${serialNumber} ?`)) return
    setError(null)
    startTransition(async () => {
      const result: SavState = await exchangeSavUnitAction(id, unitId)
      if (result.error) setError(result.error)
    })
  }

  return (
    <form className="order-serial-row" onSubmit={submit}>
      <select aria-label="Appareil de remplacement" value={unitId} disabled={pending} onChange={(event) => setUnitId(event.target.value)}>
        <option value="">Choisir un numéro en stock…</option>
        {available.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.serialNumber}
          </option>
        ))}
      </select>
      <button type="submit" className="outline-button" disabled={pending || !unitId}>
        {pending ? 'Échange…' : 'Échanger'}
      </button>
      {error ? <p className="field-error">{error}</p> : null}
    </form>
  )
}
