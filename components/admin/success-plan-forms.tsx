'use client'

import { useActionState, useState, useTransition } from 'react'
import {
  savePlanAmountsAction,
  savePlanSettingsAction,
  setPlanStartAction,
  type PlanActionState,
} from '@/app/admin-r/(dashboard)/conseillers/plan-du-succes/actions'
import { formatMonth } from '@/lib/conseiller/format'
import {
  PLAN_AMOUNT_ROWS,
  type PlanSettings,
  type SuccessPlan,
} from '@/lib/conseiller/success-plan-format'

const initialState: PlanActionState = {}

// React empties a form after its action. The fields below are uncontrolled,
// so on an error the submitted values are put back rather than lost.
type FormState = PlanActionState & { submitted?: Record<string, string>; attempt: number }

function keepValues(
  action: (prev: PlanActionState, formData: FormData) => Promise<PlanActionState>,
) {
  return async (prev: FormState, formData: FormData): Promise<FormState> => {
    const result = await action(initialState, formData)
    const submitted = Object.fromEntries(
      [...formData.entries()].map(([name, value]) => [name, String(value)]),
    )
    return { ...result, submitted, attempt: prev.attempt + 1 }
  }
}

const saveAmounts = keepValues(savePlanAmountsAction)
const saveSettings = keepValues(savePlanSettingsAction)

function Footer({
  state,
  pending,
  label,
}: {
  state: PlanActionState
  pending: boolean
  label: string
}) {
  return (
    <div className="admin-form-actions">
      {state.error ? <p className="field-error">{state.error}</p> : null}
      {state.success ? <p className="admin-saved-message">Enregistré.</p> : null}
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? 'Enregistrement…' : label}
      </button>
    </div>
  )
}

const PROMOTION_FIELDS: { name: keyof PlanSettings; label: string }[] = [
  { name: 'jtlSales', label: 'JTL : ventes à réaliser' },
  { name: 'jtlRecruits', label: 'JTL : recrues actives' },
  { name: 'jtlMonths', label: 'JTL : sur combien de mois' },
  { name: 'tlSales', label: 'TL : ventes par mois' },
  { name: 'tlRecruits', label: 'TL : recrues actives par mois' },
  { name: 'tlMonths', label: 'TL : mois à réussir' },
  { name: 'tlWindow', label: 'Maintien TL : sur les derniers (mois)' },
]

/** One row per bonus, one column per grade. */
export function PlanAmountsForm({ grades }: { grades: SuccessPlan['grades'] }) {
  const [state, action, pending] = useActionState(saveAmounts, { attempt: 0 })

  return (
    <form action={action} className="advisor-stack-form">
      <div className="admin-table-scroll">
        <table className="admin-table plan-amounts-table">
          <thead>
            <tr>
              <th>Bonus</th>
              {grades.map((grade) => (
                <th key={grade.key}>{grade.name}</th>
              ))}
            </tr>
          </thead>
          <tbody key={state.attempt}>
            {PLAN_AMOUNT_ROWS.map(({ field, label, hint }) => (
              <tr key={field}>
                <td>
                  {label}
                  <div className="admin-muted advisor-table-sub">{hint}</div>
                </td>
                {grades.map((grade) => {
                  const name = `${grade.key}.${field}`
                  return (
                    <td key={grade.key}>
                      <input
                        name={name}
                        aria-label={`${label}, ${grade.name}`}
                        inputMode={field === 'stepSales' ? 'numeric' : 'decimal'}
                        defaultValue={state.submitted?.[name] ?? String(grade.amounts[field])}
                        required
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Footer state={state} pending={pending} label="Enregistrer les bonus" />
    </form>
  )
}

export function PlanSettingsForm({
  settings,
  locked,
}: {
  settings: PlanSettings
  locked: boolean
}) {
  const [state, action, pending] = useActionState(saveSettings, { attempt: 0 })
  const value = (name: keyof PlanSettings) => state.submitted?.[name] ?? String(settings[name])

  return (
    <form action={action} className="advisor-stack-form">
      <div className="form-grid" key={state.attempt}>
        <label className="wide">
          Ventes dans le mois pour être actif
          <input
            name="activeMinSales"
            disabled={locked}
            inputMode="numeric"
            defaultValue={value('activeMinSales')}
            required
          />
        </label>
        <label>
          Earning Program : durée (jours)
          <input
            name="epDays"
            disabled={locked}
            inputMode="numeric"
            defaultValue={value('epDays')}
            required
          />
        </label>
        <label>
          Ventes à réaliser
          <input
            name="epSales"
            disabled={locked}
            inputMode="numeric"
            defaultValue={value('epSales')}
            required
          />
        </label>
        <label className="wide">
          Prix du Thermomix à gagner (TND)
          <input
            name="epPrice"
            disabled={locked}
            inputMode="decimal"
            defaultValue={value('epPrice')}
            required
          />
        </label>
        {PROMOTION_FIELDS.map((field) => (
          <label key={field.name}>
            {field.label}
            <input
              name={field.name}
              disabled={locked}
              inputMode="numeric"
              defaultValue={value(field.name)}
              required
            />
          </label>
        ))}
      </div>
      <p className="admin-muted advisor-help">
        La durée part du premier atelier du Newcomer. Pour devenir TL, les mois réussis se suivent ;
        pour le rester, non.
      </p>
      {locked ? (
        <p className="admin-muted advisor-help">Le plan a démarré : ces réglages sont figés.</p>
      ) : (
        <Footer state={state} pending={pending} label="Enregistrer les réglages" />
      )}
    </form>
  )
}

/** This month and the next eleven, as 'YYYY-MM-01'. */
function launchMonths(today: string): string[] {
  const [year, month] = today.split('-').map(Number)
  return Array.from({ length: 12 }, (_, index) =>
    new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 10),
  )
}

/** Picks the launch month, moves it, or calls it off, until it has come. */
export function PlanLaunchForm({ startsOn, today }: { startsOn: string | null; today: string }) {
  const months = launchMonths(today)
  const [month, setMonth] = useState(startsOn ?? months[0])
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function save(value: string | null) {
    const question = !value
      ? 'Annuler le lancement du plan ?'
      : value <= today
        ? `Démarrer le plan dès maintenant, pour ${formatMonth(value)} ? Ce choix est définitif.`
        : `Démarrer le plan en ${formatMonth(value)} ? Vous pourrez changer d'avis jusqu'à cette date, pas après.`
    if (!window.confirm(question)) return
    setError(null)
    startTransition(async () => {
      const result = await setPlanStartAction(value)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="advisor-stack-form">
      <div className="form-grid">
        <label>
          Mois de démarrage
          <select value={month} onChange={(event) => setMonth(event.target.value)}>
            {/* A launch set long ago can be further away than the list goes. */}
            {[...new Set([...months, ...(startsOn ? [startsOn] : [])])].map((value) => (
              <option key={value} value={value}>
                {formatMonth(value)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="admin-form-actions">
        {error ? <p className="field-error">{error}</p> : null}
        {startsOn ? (
          <button
            type="button"
            className="outline-button"
            disabled={pending}
            onClick={() => save(null)}
          >
            Annuler le lancement
          </button>
        ) : null}
        <button
          type="button"
          className="primary-button"
          disabled={pending || month === startsOn}
          onClick={() => save(month)}
        >
          {pending ? 'Enregistrement…' : startsOn ? 'Changer le mois' : 'Fixer le lancement'}
        </button>
      </div>
    </div>
  )
}
