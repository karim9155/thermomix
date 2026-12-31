'use client'

import { useActionState } from 'react'
import { ArrowDownCircle, ArrowUpCircle } from 'lucide-react'
import {
  confirmDemotionAction,
  confirmPromotionAction,
  type ActionState,
} from '@/app/admin-r/(dashboard)/conseillers/actions'
import type { PromotionStatus } from '@/lib/conseiller/success-plan-format'

const initialState: ActionState = {}

/** Confirms a promotion; a future JTL also needs the letter of intent's date. */
export function PromotionForm({ status, today }: { status: PromotionStatus; today: string }) {
  const [state, action, pending] = useActionState(
    confirmPromotionAction.bind(null, status.advisorId),
    initialState,
  )
  const toLeader = status.grade === 'jtl'
  const target = toLeader ? 'Team Leader' : 'Junior Team Leader'

  return (
    <form
      action={action}
      className="advisor-stack-form"
      onSubmit={(event) => {
        const bonuses = toLeader ? ' Les bonus de nomination et de Promote Out seront ajoutés.' : ''
        if (!window.confirm(`Promouvoir ${status.advisorName} au grade ${target} ?${bonuses}`)) {
          event.preventDefault()
        }
      }}
    >
      {toLeader ? null : (
        <div className="form-grid">
          <label className="wide">
            Lettre d&apos;intention signée le
            <input type="date" name="letterSignedOn" max={today} required />
          </label>
        </div>
      )}
      {state.error ? <p className="field-error">{state.error}</p> : null}
      <button type="submit" className="primary-button advisor-small-button" disabled={pending}>
        <ArrowUpCircle size={14} /> {pending ? 'Promotion…' : `Promouvoir ${target}`}
      </button>
    </form>
  )
}

export function DemotionForm({ status }: { status: PromotionStatus }) {
  const [state, action, pending] = useActionState(
    () => confirmDemotionAction(status.advisorId),
    initialState,
  )

  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Repasser ${status.advisorName} au grade Junior Team Leader ?`)) {
          event.preventDefault()
        }
      }}
    >
      {state.error ? <p className="field-error">{state.error}</p> : null}
      <button type="submit" className="outline-button advisor-small-button" disabled={pending}>
        <ArrowDownCircle size={14} /> {pending ? 'Enregistrement…' : 'Repasser JTL'}
      </button>
    </form>
  )
}
