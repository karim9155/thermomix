'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { Plus, Search, Trash2 } from 'lucide-react'
import { addUnitsAction, deleteUnitAction, type AddUnitsState } from '@/app/admin-r/(dashboard)/produits/actions'
import type { ProductUnit } from '@/lib/admin/units'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric' })

function formatDate(value: string | null): string {
  return value ? dateFormatter.format(new Date(value)) : '—'
}

/**
 * The machines of one serial-tracked product: which are on the shelf,
 * which went out and on what order. Serials are added in bulk, pasted
 * from the supplier's or the client's list.
 */
export function ProductUnitsManager({ sku, units }: { sku: string; units: ProductUnit[] }) {
  const [serials, setSerials] = useState('')
  const [receivedAt, setReceivedAt] = useState('')
  const [result, setResult] = useState<AddUnitsState | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'' | 'en_stock' | 'vendu'>('')
  const [rowError, setRowError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const inStock = units.filter((unit) => unit.status === 'en_stock').length
  const sold = units.length - inStock

  const visible = useMemo(() => {
    const term = query.replace(/\s+/g, '').toUpperCase()
    return units.filter(
      (unit) =>
        (!filter || unit.status === filter) &&
        (!term ||
          unit.serialNumber.includes(term) ||
          unit.order?.reference.toUpperCase().includes(term) ||
          unit.order?.client.toUpperCase().includes(term)),
    )
  }, [units, query, filter])

  function add(event: React.FormEvent) {
    event.preventDefault()
    setResult(null)
    startTransition(async () => {
      const state = await addUnitsAction(sku, serials, receivedAt)
      setResult(state)
      if (state.result && state.result.invalid.length === 0) setSerials('')
    })
  }

  function remove(unit: ProductUnit) {
    if (!window.confirm(`Supprimer le numéro ${unit.serialNumber} ? Il ne sera plus compté en stock.`)) return
    setRowError(null)
    startTransition(async () => {
      const state = await deleteUnitAction(sku, unit.id)
      if (state.error) setRowError(state.error)
    })
  }

  return (
    <section className="admin-card">
      <h2>Numéros de série</h2>

      <div className="admin-stat-grid units-stat-grid">
        <div className="admin-stat-card">
          <span>En stock</span>
          <strong>{inStock}</strong>
        </div>
        <div className="admin-stat-card">
          <span>Vendus</span>
          <strong>{sold}</strong>
        </div>
        <div className="admin-stat-card">
          <span>Total enregistrés</span>
          <strong>{units.length}</strong>
        </div>
      </div>

      <form className="units-add-form" onSubmit={add}>
        <label className="wide">
          Ajouter au stock
          <textarea
            rows={4}
            value={serials}
            onChange={(event) => setSerials(event.target.value)}
            placeholder={'Un numéro par ligne, par ex.\n25325562212306442\n25325562212306443'}
          />
          <small>Collez la liste complète : les numéros déjà enregistrés sont ignorés.</small>
        </label>
        <label>
          Date de réception (facultatif)
          <input type="date" value={receivedAt} onChange={(event) => setReceivedAt(event.target.value)} />
        </label>
        <button type="submit" className="primary-button" disabled={pending || !serials.trim()}>
          <Plus size={15} /> {pending ? 'Enregistrement…' : 'Ajouter au stock'}
        </button>
      </form>

      {result?.error ? <p className="field-error">{result.error}</p> : null}
      {result?.result ? (
        <div className="units-result" role="status">
          <p>
            <strong>{result.result.added}</strong> numéro{result.result.added > 1 ? 's' : ''} ajouté
            {result.result.added > 1 ? 's' : ''} au stock.
          </p>
          {result.result.duplicates.length > 0 ? (
            <p className="admin-muted">
              Déjà enregistré{result.result.duplicates.length > 1 ? 's' : ''}, ignoré
              {result.result.duplicates.length > 1 ? 's' : ''} : {result.result.duplicates.join(', ')}
            </p>
          ) : null}
          {result.result.invalid.length > 0 ? (
            <p className="field-error">
              Format invalide (laissé dans la zone de saisie) : {result.result.invalid.join(', ')}
            </p>
          ) : null}
        </div>
      ) : null}

      {units.length === 0 ? (
        <p className="admin-empty">Aucun numéro de série enregistré : le produit est en rupture.</p>
      ) : (
        <>
          <div className="admin-filter-row units-filter-row">
            <div className="client-filters">
              <select
                aria-label="Statut"
                value={filter}
                onChange={(event) => setFilter(event.target.value as typeof filter)}
              >
                <option value="">Tous ({units.length})</option>
                <option value="en_stock">En stock ({inStock})</option>
                <option value="vendu">Vendus ({sold})</option>
              </select>
            </div>
            <div className="admin-search">
              <Search size={16} />
              <input
                placeholder="Numéro, commande ou client"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
          </div>
          {rowError ? <p className="field-error">{rowError}</p> : null}
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>N° de série</th>
                  <th>Statut</th>
                  <th>Reçu le</th>
                  <th>Commande</th>
                  <th>Vendu le</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((unit) => (
                  <tr key={unit.id}>
                    <td className="units-serial">{unit.serialNumber}</td>
                    <td>
                      <span className={`admin-badge ${unit.status === 'en_stock' ? 'badge-green' : 'badge-gray'}`}>
                        {unit.status === 'en_stock' ? 'En stock' : 'Vendu'}
                      </span>
                    </td>
                    <td>{formatDate(unit.receivedAt)}</td>
                    <td>
                      {unit.order ? (
                        <Link href={`/admin-r/livraisons/${unit.order.reference}`} className="admin-table-link">
                          {unit.order.reference}
                        </Link>
                      ) : (
                        '—'
                      )}
                      {unit.order?.client ? <div className="admin-muted">{unit.order.client}</div> : null}
                    </td>
                    <td>{formatDate(unit.soldAt)}</td>
                    <td>
                      {unit.status === 'en_stock' ? (
                        <button
                          type="button"
                          className="units-delete"
                          aria-label={`Supprimer ${unit.serialNumber}`}
                          disabled={pending}
                          onClick={() => remove(unit)}
                        >
                          <Trash2 size={15} />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {visible.length === 0 ? <p className="admin-empty">Aucun numéro ne correspond.</p> : null}
        </>
      )}
    </section>
  )
}
