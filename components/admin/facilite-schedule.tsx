'use client'

import { Plus, Trash2 } from 'lucide-react'
import { PAYMENT_KINDS, PAYMENT_KIND_LABELS, roundMillimes, splitSchedule } from '@/lib/admin/payment-format'
import { formatPrice } from '@/lib/product-format'

export type FaciliteEffectDraft = { effectNumber: string; amount: string; dueDate: string }

export type FaciliteDraft = {
  downPayment: string
  downPaymentMethod: (typeof PAYMENT_KINDS)[number]
  downPaymentReference: string
  count: number
  firstDue: string
  effects: FaciliteEffectDraft[]
}

export function parseAmount(value: string): number {
  const parsed = Number(value.replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

export function plannedTotal(draft: FaciliteDraft): number {
  return roundMillimes(parseAmount(draft.downPayment) + draft.effects.reduce((sum, effect) => sum + parseAmount(effect.amount), 0))
}

/** A month from today, as the first due date to suggest. */
export function defaultFirstDue(): string {
  const date = new Date()
  date.setMonth(date.getMonth() + 1)
  return date.toISOString().slice(0, 10)
}

/**
 * The payment plan of a vente par facilité: an optional down payment, then
 * the bills of exchange (kimbiala), each with the number printed on it,
 * its amount and due date. "Répartir" splits what is left into N monthly
 * effects; each line can then be adjusted by hand.
 */
export function FaciliteSchedule({
  due,
  value,
  onChange,
}: {
  /** What the client owes: products, plus the stamp. */
  due: number
  value: FaciliteDraft
  onChange: (value: FaciliteDraft) => void
}) {
  const set = (patch: Partial<FaciliteDraft>) => onChange({ ...value, ...patch })
  const setEffect = (index: number, patch: Partial<FaciliteEffectDraft>) =>
    set({ effects: value.effects.map((effect, i) => (i === index ? { ...effect, ...patch } : effect)) })

  function spread() {
    const rest = roundMillimes(due - parseAmount(value.downPayment))
    const plan = splitSchedule(rest, value.count, value.firstDue)
    set({
      effects: plan.map((line, index) => ({
        // Numbers already typed are kept; new lines start empty.
        effectNumber: value.effects[index]?.effectNumber ?? '',
        amount: String(line.amount),
        dueDate: line.dueDate,
      })),
    })
  }

  const planned = plannedTotal(value)
  const gap = roundMillimes(due - planned)

  return (
    <div className="facilite-schedule wide">
      <h3>Échéancier (effets)</h3>
      <div className="facilite-row">
        <label>
          Acompte (DT)
          <input inputMode="decimal" placeholder="0" value={value.downPayment} onChange={(event) => set({ downPayment: event.target.value })} />
        </label>
        <label>
          Mode de l’acompte
          <select
            value={value.downPaymentMethod}
            onChange={(event) => set({ downPaymentMethod: event.target.value as FaciliteDraft['downPaymentMethod'] })}
          >
            {PAYMENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {PAYMENT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Référence (facultatif)
          <input value={value.downPaymentReference} maxLength={80} onChange={(event) => set({ downPaymentReference: event.target.value })} />
        </label>
      </div>
      <div className="facilite-row">
        <label>
          Nombre d’effets
          <input
            type="number"
            min={1}
            max={60}
            value={value.count}
            onChange={(event) => set({ count: Math.max(1, Math.min(60, Number(event.target.value) || 1)) })}
          />
        </label>
        <label>
          Première échéance
          <input type="date" value={value.firstDue} onChange={(event) => set({ firstDue: event.target.value })} />
        </label>
        <button type="button" className="outline-button" onClick={spread}>
          Répartir
        </button>
      </div>

      {value.effects.length > 0 ? (
        <table className="admin-table facilite-table">
          <thead>
            <tr>
              <th>#</th>
              <th>N° de l’effet</th>
              <th>Montant (DT)</th>
              <th>Échéance</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {value.effects.map((effect, index) => (
              <tr key={index}>
                <td>{index + 1}</td>
                <td>
                  <input
                    required
                    maxLength={40}
                    placeholder="N° kimbiala"
                    value={effect.effectNumber}
                    onChange={(event) => setEffect(index, { effectNumber: event.target.value })}
                  />
                </td>
                <td>
                  <input required inputMode="decimal" value={effect.amount} onChange={(event) => setEffect(index, { amount: event.target.value })} />
                </td>
                <td>
                  <input required type="date" value={effect.dueDate} onChange={(event) => setEffect(index, { dueDate: event.target.value })} />
                </td>
                <td>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Retirer l’effet"
                    onClick={() => set({ effects: value.effects.filter((_, i) => i !== index) })}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="admin-muted advisor-help">Indiquez l’acompte et le nombre d’effets, puis « Répartir ».</p>
      )}
      <button
        type="button"
        className="link-button"
        onClick={() => set({ effects: [...value.effects, { effectNumber: '', amount: '', dueDate: value.firstDue }] })}
      >
        <Plus size={13} /> Ajouter un effet
      </button>

      <p className={gap === 0 ? 'facilite-check ok' : 'facilite-check'}>
        Acompte + effets : {formatPrice(planned)} sur {formatPrice(due)} dus
        {gap === 0 ? ' ✓' : gap > 0 ? ` — il manque ${formatPrice(gap)}` : ` — ${formatPrice(-gap)} de trop`}
      </p>
    </div>
  )
}
