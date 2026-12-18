'use client'

import { useState, useTransition } from 'react'
import { FileText, Plus } from 'lucide-react'
import { cancelPaymentAction, recordPaymentAction } from '@/app/admin-r/(dashboard)/livraisons/[reference]/actions'
import { PAYMENT_KINDS, PAYMENT_KIND_LABELS, type PaymentSummary } from '@/lib/admin/payment-format'
import { formatPrice } from '@/lib/product-format'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

function day(iso: string): string {
  return dateFormatter.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
}

/**
 * The payments of a précommande: what is due, what came in, what is left,
 * one receipt per payment, and the form for the next one. The order turns
 * paid on its own when the payments reach the amount due.
 */
export function OrderPayments({
  reference,
  summary,
  today,
  locked,
  invoiced,
  manual = true,
}: {
  reference: string
  summary: PaymentSummary
  today: string
  /** Cancelled order: payments can no longer be added. */
  locked: boolean
  /** Once invoiced, payments can no longer be cancelled. */
  invoiced: boolean
  /** False for a vente par facilité, paid only by cashing its effects. */
  manual?: boolean
}) {
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<(typeof PAYMENT_KINDS)[number]>('virement')
  const [bankReference, setBankReference] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const value = Number(amount.replace(',', '.').replace(/\s/g, ''))
    startTransition(async () => {
      const result = await recordPaymentAction(reference, { amount: value, paidOn, method, bankReference, note })
      if (result.error) setError(result.error)
      else {
        setAmount('')
        setBankReference('')
        setNote('')
      }
    })
  }

  function cancel(paymentId: string, receiptNumber: string) {
    const reason = window.prompt(`Annuler le paiement du reçu ${receiptNumber} ? Indiquez le motif :`)
    if (reason === null) return
    setError(null)
    startTransition(async () => {
      const result = await cancelPaymentAction(reference, paymentId, reason)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="order-payments">
      <dl className="admin-def-list">
        <div>
          <dt>Montant dû</dt>
          <dd>{formatPrice(summary.due)}</dd>
        </div>
        <div>
          <dt>Versé</dt>
          <dd>{formatPrice(summary.paid)}</dd>
        </div>
        <div>
          <dt>Reste à payer</dt>
          <dd>
            <strong>{formatPrice(summary.remaining)}</strong>
          </dd>
        </div>
      </dl>

      {summary.payments.length > 0 ? (
        <ul className="order-payments-list">
          {summary.payments.map((payment) => (
            <li key={payment.id} className={payment.cancelledAt ? 'cancelled' : undefined}>
              <div>
                <strong>{formatPrice(payment.amount)}</strong> · {PAYMENT_KIND_LABELS[payment.method]} · {day(payment.paidOn)}
                {payment.bankReference ? <span className="order-payments-ref"> · {payment.bankReference}</span> : null}
                {payment.cancelledAt ? (
                  <span className="order-payments-cancelled">
                    Annulé{payment.cancelReason ? ` : ${payment.cancelReason}` : ''}
                  </span>
                ) : null}
              </div>
              <div className="order-payments-actions">
                <a
                  href={`/admin-r/livraisons/${reference}/paiements/${payment.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="admin-table-link"
                >
                  <FileText size={13} /> Reçu {payment.receiptNumber}
                </a>
                {!payment.cancelledAt && !invoiced ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => cancel(payment.id, payment.receiptNumber)}
                    disabled={pending}
                  >
                    Annuler
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="admin-empty">Aucun versement pour l’instant.</p>
      )}

      {locked || (!manual && summary.remaining > 0) ? null : summary.remaining > 0 ? (
        <form className="order-payments-form" onSubmit={save}>
          <h3>Nouveau versement</h3>
          <label>
            Montant (DT)
            <input
              required
              inputMode="decimal"
              placeholder={`Reste ${formatPrice(summary.remaining)}`}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="link-button"
            onClick={() => setAmount(String(summary.remaining))}
          >
            Solder ({formatPrice(summary.remaining)})
          </button>
          <label>
            Date du versement
            <input type="date" required max={today} value={paidOn} onChange={(event) => setPaidOn(event.target.value)} />
          </label>
          <label>
            Mode
            <select value={method} onChange={(event) => setMethod(event.target.value as (typeof PAYMENT_KINDS)[number])}>
              {PAYMENT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {PAYMENT_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Référence (virement, chèque)
            <input value={bankReference} maxLength={80} onChange={(event) => setBankReference(event.target.value)} />
          </label>
          <label>
            Note
            <input value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} />
          </label>
          {error ? <p className="field-error">{error}</p> : null}
          <button type="submit" className="primary-button" disabled={pending}>
            <Plus size={15} /> {pending ? 'Enregistrement…' : 'Enregistrer le versement'}
          </button>
          <p className="admin-invoice-visibility">Un reçu numéroté est établi pour chaque versement.</p>
        </form>
      ) : (
        <>
          {error ? <p className="field-error">{error}</p> : null}
          <p className="order-payments-done">{manual ? 'Soldée : la facture peut être établie et la commande livrée.' : 'Soldée : tous les effets sont encaissés.'}</p>
        </>
      )}
    </div>
  )
}
