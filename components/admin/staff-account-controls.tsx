'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Ban, KeyRound, Mail, RotateCcw, UserMinus } from 'lucide-react'
import {
  removeStaffAction,
  resendStaffInvitationAction,
  sendStaffPasswordResetAction,
  setStaffSuspendedAction,
  type StaffActionState,
} from '@/app/admin-r/(dashboard)/equipe/actions'
import { AccessLinkNotice } from '@/components/admin/access-link-notice'
import type { StaffStatus } from '@/lib/admin/permissions'

type Confirm = 'suspend' | 'remove' | null

/**
 * Account-level actions on one staff member. Suspending and removing ask
 * for confirmation first. Hidden for yourself: the server refuses those
 * on your own account anyway.
 */
export function StaffAccountControls({ memberId, status }: { memberId: string; status: StaffStatus }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [result, setResult] = useState<StaffActionState | null>(null)

  function run(action: () => Promise<StaffActionState>, after?: () => void) {
    setResult(null)
    startTransition(async () => {
      const outcome = await action()
      setResult(outcome)
      setConfirm(null)
      if (outcome.success && after) after()
    })
  }

  if (confirm) {
    const isRemove = confirm === 'remove'
    return (
      <div className="admin-status-confirm">
        <p>
          {isRemove
            ? "Retirer ce membre de l'équipe ? Il perd l'accès immédiatement. Son compte de connexion est conservé et il pourra être invité à nouveau."
            : "Suspendre ce membre ? Il perd l'accès au tableau de bord immédiatement."}
        </p>
        <div className="hero-actions">
          <button
            type="button"
            className="primary-button admin-danger-button"
            disabled={pending}
            onClick={() =>
              isRemove
                ? run(() => removeStaffAction(memberId), () => router.push('/admin-r/equipe'))
                : run(() => setStaffSuspendedAction(memberId, true))
            }
          >
            {pending ? 'En cours…' : 'Confirmer'}
          </button>
          <button type="button" className="outline-button" disabled={pending} onClick={() => setConfirm(null)}>
            Annuler
          </button>
        </div>
        {result?.error ? <p className="field-error">{result.error}</p> : null}
      </div>
    )
  }

  return (
    <div className="advisor-controls">
      <div className="advisor-control-buttons">
        {status === 'invite' ? (
          <button
            type="button"
            className="outline-button"
            disabled={pending}
            onClick={() => run(() => resendStaffInvitationAction(memberId))}
          >
            <Mail size={15} /> Renvoyer l&apos;invitation
          </button>
        ) : null}

        {status === 'actif' ? (
          <button
            type="button"
            className="outline-button"
            disabled={pending}
            onClick={() => run(() => sendStaffPasswordResetAction(memberId))}
          >
            <KeyRound size={15} /> Réinitialiser le mot de passe
          </button>
        ) : null}

        {status === 'suspendu' ? (
          <button
            type="button"
            className="outline-button"
            disabled={pending}
            onClick={() => run(() => setStaffSuspendedAction(memberId, false))}
          >
            <RotateCcw size={15} /> Réactiver
          </button>
        ) : (
          <button
            type="button"
            className="outline-button advisor-suspend-button"
            disabled={pending}
            onClick={() => setConfirm('suspend')}
          >
            <Ban size={15} /> Suspendre
          </button>
        )}

        <button
          type="button"
          className="outline-button advisor-suspend-button"
          disabled={pending}
          onClick={() => setConfirm('remove')}
        >
          <UserMinus size={15} /> Retirer de l&apos;équipe
        </button>
      </div>

      {result?.error ? <p className="field-error">{result.error}</p> : null}
      {result?.access ? <AccessLinkNotice access={result.access} recipient="membre" /> : null}
    </div>
  )
}
