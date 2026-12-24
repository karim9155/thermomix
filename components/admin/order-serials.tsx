'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import {
  assignUnitAction,
  releaseUnitAction,
} from '@/app/admin-r/(dashboard)/livraisons/[reference]/actions'

export type OrderSerialsLine = {
  sku: string
  name: string
  quantity: number
  /** `sav`: its open after-sales case, when it is in repair. */
  units: { id: string; serialNumber: string; sav: { id: string; number: string } | null }[]
  /** Serials of this product still on the shelf. */
  available: { id: string; serialNumber: string }[]
}

/**
 * Which machine goes out on this order: one serial per Thermomix (or any
 * product tracked by serial). Assigning takes the unit out of stock;
 * removing one puts it back.
 */
export function OrderSerials({
  reference,
  lines,
  locked,
  canOpenSav,
}: {
  reference: string
  lines: OrderSerialsLine[]
  /** Cancelled orders keep no serials and take none. */
  locked: boolean
  canOpenSav: boolean
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<Record<string, string>>({})

  function run(action: () => Promise<{ error?: string }>) {
    setError(null)
    startTransition(async () => {
      const result = await action()
      if (result.error) setError(result.error)
    })
  }

  return (
    <section className="admin-card">
      <h2>Numéros de série</h2>
      {lines.map((line) => {
        const missing = line.quantity - line.units.length
        return (
          <div key={line.sku} className="order-serial-line">
            <div className="order-serial-row">
              <strong>{line.name}</strong>
              <span className={`admin-badge ${missing > 0 ? 'badge-amber' : 'badge-green'}`}>
                {line.units.length} / {line.quantity} attribué{line.quantity > 1 ? 's' : ''}
              </span>
            </div>

            {line.units.map((unit) => (
              <div key={unit.id} className="order-serial-row">
                <span className="units-serial">NS : {unit.serialNumber}</span>
                {unit.sav ? (
                  <Link href={`/admin-r/reclamations/sav/${unit.sav.id}`} className="admin-badge badge-amber">
                    En SAV · {unit.sav.number}
                  </Link>
                ) : canOpenSav && !locked ? (
                  <Link href={`/admin-r/reclamations/sav/nouveau?appareil=${unit.id}`} className="admin-table-link">
                    Ouvrir un SAV
                  </Link>
                ) : null}
                {!locked && !unit.sav ? (
                  <button
                    type="button"
                    className="units-delete"
                    disabled={pending}
                    aria-label={`Retirer ${unit.serialNumber}`}
                    onClick={() => {
                      if (window.confirm(`Retirer ${unit.serialNumber} de la commande et le remettre en stock ?`)) {
                        run(() => releaseUnitAction(reference, unit.id))
                      }
                    }}
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>
            ))}

            {!locked && missing > 0 ? (
              line.available.length === 0 ? (
                <p className="field-error">
                  Aucun numéro en stock pour ce produit.{' '}
                  <Link href={`/admin-r/produits/${line.sku}`} className="admin-table-link">
                    Ajouter des numéros
                  </Link>
                </p>
              ) : (
                <div className="order-serial-row">
                  <select
                    aria-label={`Numéro de série pour ${line.name}`}
                    value={choice[line.sku] ?? ''}
                    disabled={pending}
                    onChange={(event) => setChoice((current) => ({ ...current, [line.sku]: event.target.value }))}
                  >
                    <option value="">Choisir un numéro en stock…</option>
                    {line.available.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.serialNumber}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={pending || !choice[line.sku]}
                    onClick={() => {
                      const unitId = choice[line.sku]
                      setChoice((current) => ({ ...current, [line.sku]: '' }))
                      run(() => assignUnitAction(reference, unitId))
                    }}
                  >
                    Attribuer
                  </button>
                </div>
              )
            ) : null}
          </div>
        )
      })}
      {error ? <p className="field-error">{error}</p> : null}
      {!locked && lines.some((line) => line.units.length < line.quantity) ? (
        <p className="admin-muted advisor-help">
          La commande ne peut passer à « Livrée » qu&apos;une fois chaque appareil attribué.
        </p>
      ) : null}
    </section>
  )
}
