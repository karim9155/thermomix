'use client'

import { useActionState } from 'react'
import {
  closeEarningProgramAction,
  type ActionState,
} from '@/app/admin-r/(dashboard)/conseillers/actions'
import { currentPrice, type EarningProgram } from '@/lib/conseiller/earning-program'
import { formatAmount } from '@/lib/conseiller/format'

const initialState: ActionState = {}

/** Ends a newcomer's program, with the outcome their sales allow. */
export function EarningProgramForm({ program }: { program: EarningProgram }) {
  const [state, action, pending] = useActionState(
    closeEarningProgramAction.bind(null, program.advisorId),
    initialState,
  )
  const won = program.sold >= program.goal
  const price = formatAmount(currentPrice(program.fullPrice, program.goal, program.sold))

  return (
    <form
      action={action}
      className="advisor-stack-form"
      onSubmit={(event) => {
        const abandon = new FormData(event.currentTarget).get('outcome') === 'abandon'
        const question = abandon
          ? `Enregistrer l'abandon de ${program.advisorName} ?`
          : `Terminer le programme de ${program.advisorName} ? Son grade passera à Conseiller.`
        if (!window.confirm(question)) event.preventDefault()
      }}
    >
      <div className="form-grid">
        <label className="wide">
          Issue
          <select name="outcome" defaultValue={won ? 'gagne' : 'achat'}>
            {won ? (
              <option value="gagne">Objectif atteint : Thermomix offert</option>
            ) : (
              <option value="achat">Achète son Thermomix à {price}</option>
            )}
            {program.abandoned ? null : <option value="abandon">Abandonne, sans Thermomix</option>}
          </select>
        </label>
        <label className="wide">
          Commande de son Thermomix (facultatif)
          <input name="reference" maxLength={40} placeholder="Référence" />
        </label>
      </div>
      {state.error ? <p className="field-error">{state.error}</p> : null}
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? 'Enregistrement…' : 'Terminer le programme'}
      </button>
    </form>
  )
}
