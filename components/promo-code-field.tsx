'use client'

import { useState } from 'react'
import { BadgePercent, X } from 'lucide-react'

export type AppliedPromo = { code: string; label: string; discount: number }

/**
 * Optional promo code at checkout. "Appliquer" asks the server what the
 * code gives on this cart, to show it in the summary; the order sends the
 * code again and the server re-checks and re-prices it.
 */
export function PromoCodeField({
  items,
  applied,
  onApplied,
}: {
  items: { sku: string; slug: string; quantity: number }[]
  applied: AppliedPromo | null
  onApplied: (promo: AppliedPromo | null) => void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function apply() {
    const code = value.trim()
    if (!code || pending) return
    setPending(true)
    setError(null)
    try {
      const response = await fetch('/api/promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, items }),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(data.error ?? 'Code promo invalide.')
        onApplied(null)
      } else {
        onApplied({ code: data.code, label: data.label, discount: data.discount })
        setValue('')
      }
    } catch {
      setError('Impossible de vérifier le code. Réessayez.')
    } finally {
      setPending(false)
    }
  }

  if (applied) {
    return (
      <div className="advisor-code-field promo-code-field">
        <span className="promo-code-label">Code promo</span>
        <p className="advisor-code-ok promo-code-applied">
          <BadgePercent size={15} /> <strong>{applied.code}</strong> appliqué ({applied.label})
          <button type="button" className="promo-code-remove" onClick={() => onApplied(null)} aria-label="Retirer le code promo">
            <X size={14} />
          </button>
        </p>
      </div>
    )
  }

  return (
    <div className="advisor-code-field promo-code-field">
      <label htmlFor="promo-code">Code promo (facultatif)</label>
      <div className="advisor-code-input">
        <input
          id="promo-code"
          value={value}
          onChange={(event) => {
            setValue(event.target.value.toUpperCase())
            setError(null)
          }}
          onKeyDown={(event) => {
            // Enter applies the code instead of submitting the whole order.
            if (event.key === 'Enter') {
              event.preventDefault()
              apply()
            }
          }}
          placeholder="Ex. BIENVENUE10"
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          aria-invalid={error ? true : undefined}
        />
        <button type="button" className="outline-button" onClick={apply} disabled={pending || !value.trim()}>
          {pending ? 'Vérification…' : 'Appliquer'}
        </button>
      </div>
      {error ? <span className="field-error">{error}</span> : null}
    </div>
  )
}
