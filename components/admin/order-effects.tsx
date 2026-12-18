'use client'

import { useState, useTransition } from 'react'
import { FileText } from 'lucide-react'
import { cashEffectAction, setEffectRejectedAction } from '@/app/admin-r/(dashboard)/livraisons/[reference]/actions'
import type { OrderEffect } from '@/lib/admin/payment-format'
import { EffectStatusBadge, formatDay } from '@/components/admin/effect-badge'
import { formatPrice } from '@/lib/product-format'

/**
 * The bills of exchange of a vente par facilité, in order: each one's
 * number, amount, due date and status. Cashing one records its payment
 * and receipt; a bounced one is marked unpaid, and can still be cashed.
 */
export function OrderEffects({
  reference,
  effects,
  today,
  locked,
}: {
  reference: string
  effects: OrderEffect[]
  today: string
  locked: boolean
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function run(action: () => Promise<{ error?: string }>) {
    setError(null)
    startTransition(async () => {
      const result = await action()
      if (result.error) setError(result.error)
    })
  }

  function cash(effect: OrderEffect) {
    const paidOn = window.prompt(`Encaisser l’effet ${effect.effectNumber} (${formatPrice(effect.amount)}). Date d’encaissement (AAAA-MM-JJ) :`, today)
    if (!paidOn) return
    run(() => cashEffectAction(reference, effect.id, paidOn.trim()))
  }

  function reject(effect: OrderEffect) {
    const note = window.prompt(`Effet ${effect.effectNumber} impayé. Motif (facultatif) :`, '')
    if (note === null) return
    run(() => setEffectRejectedAction(reference, effect.id, note))
  }

  return (
    <div className="order-effects">
      <ul className="order-payments-list">
        {effects.map((effect) => (
          <li key={effect.id} className={`effect-row effect-row-${effect.status}`}>
            <div className="effect-head">
              <span>
                <strong>N° {effect.effectNumber}</strong> · {formatPrice(effect.amount)}
              </span>
              <EffectStatusBadge effect={effect} />
            </div>
            <div className="order-payments-ref">
              Échéance {formatDay(effect.dueDate)}
              {effect.paidOn ? ` · encaissé le ${formatDay(effect.paidOn)}` : ''}
              {effect.status === 'impaye' && effect.rejectNote ? ` · ${effect.rejectNote}` : ''}
            </div>
            <div className="order-payments-actions">
              {effect.paymentId ? (
                <a
                  href={`/admin-r/livraisons/${reference}/paiements/${effect.paymentId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="admin-table-link"
                >
                  <FileText size={13} /> Reçu {effect.receiptNumber}
                </a>
              ) : locked ? null : (
                <>
                  <button type="button" className="link-button" onClick={() => cash(effect)} disabled={pending}>
                    Encaisser
                  </button>
                  {effect.status === 'impaye' ? (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => run(() => setEffectRejectedAction(reference, effect.id, null))}
                      disabled={pending}
                    >
                      Retirer « impayé »
                    </button>
                  ) : (
                    <button type="button" className="link-button" onClick={() => reject(effect)} disabled={pending}>
                      Impayé
                    </button>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {error ? <p className="field-error">{error}</p> : null}
      <p className="admin-invoice-visibility">
        Un effet encaissé par erreur s’annule depuis son versement, dans la liste des versements : il redevient à encaisser.
      </p>
    </div>
  )
}
