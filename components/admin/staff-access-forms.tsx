'use client'

import { useActionState } from 'react'
import { ArrowRight } from 'lucide-react'
import { activateStaffAccess, type ActivationState } from '@/app/admin-r/activation/actions'
import { setStaffPassword, type PasswordState } from '@/app/admin-r/mot-de-passe/actions'

export function StaffActivationForm({ tokenHash, type }: { tokenHash: string; type: 'invite' | 'recovery' }) {
  const [state, formAction, pending] = useActionState(activateStaffAccess, {} as ActivationState)

  return (
    <form className="admin-login-form" action={formAction}>
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />

      {state.error ? <p className="form-error">{state.error}</p> : null}

      <button className="primary-button full" type="submit" disabled={pending || !tokenHash}>
        {pending ? 'Vérification…' : 'Continuer'} <ArrowRight size={17} />
      </button>
    </form>
  )
}

export function StaffPasswordForm() {
  const [state, formAction, pending] = useActionState(setStaffPassword, {} as PasswordState)

  return (
    <form className="admin-login-form" action={formAction}>
      <label>
        Nouveau mot de passe
        <input
          type="password"
          name="password"
          placeholder="8 caractères minimum"
          autoComplete="new-password"
          minLength={8}
          required
          autoFocus
        />
      </label>
      <label>
        Confirmer le mot de passe
        <input type="password" name="confirm" autoComplete="new-password" minLength={8} required />
      </label>

      {state.error ? <p className="form-error">{state.error}</p> : null}

      <button className="primary-button full" type="submit" disabled={pending}>
        {pending ? 'Enregistrement…' : 'Enregistrer et accéder au tableau de bord'}{' '}
        <ArrowRight size={17} />
      </button>
    </form>
  )
}
