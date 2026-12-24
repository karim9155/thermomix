'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { Check, Plus, Search, Trash2 } from 'lucide-react'
import {
  addUnitsAction,
  deleteUnitAction,
  setUnitInvoiceAction,
  setUnitOffSaleAction,
  type AddUnitsState,
} from '@/app/admin-r/(dashboard)/produits/actions'
import type { ProductUnit, UnitStatus } from '@/lib/admin/units'
import { PagedBody } from '@/components/console/paged'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric' })

const STATUS_BADGES: Record<UnitStatus, { label: string; tone: string }> = {
  en_stock: { label: 'En stock', tone: 'badge-green' },
  vendu: { label: 'Vendu', tone: 'badge-gray' },
  hors_vente: { label: 'Hors vente', tone: 'badge-amber' },
}

/** Invoice filter: machines entered without one. */
const NO_INVOICE = '(sans facture)'

function formatDate(value: string | null): string {
  return value ? dateFormatter.format(new Date(value)) : '—'
}

/** The Vorwerk invoice of one machine, typed in its row; saved with Enter or the tick. */
function UnitInvoiceField({ sku, unit }: { sku: string; unit: ProductUnit }) {
  const saved = unit.vorwerkInvoice ?? ''
  const [value, setValue] = useState(saved)
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()
  const changed = value.trim() !== saved

  function save(event: React.FormEvent) {
    event.preventDefault()
    if (!changed || saving) return
    setError(null)
    startSaving(async () => {
      const state = await setUnitInvoiceAction(sku, unit.id, value)
      if (state.error) setError(state.error)
    })
  }

  return (
    <form className="units-invoice" onSubmit={save}>
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={60}
        placeholder="N° de facture"
        aria-label={`Facture Vorwerk de ${unit.serialNumber}`}
        disabled={saving}
      />
      {changed ? (
        <button
          type="submit"
          aria-label={`Enregistrer la facture de ${unit.serialNumber}`}
          title="Enregistrer"
          disabled={saving}
        >
          <Check size={15} />
        </button>
      ) : null}
      {error ? <p className="field-error">{error}</p> : null}
    </form>
  )
}

/**
 * The machines of one serial-tracked product: which are on the shelf,
 * which went out and on what order. Serials are added in bulk, pasted
 * from the supplier's or the client's list.
 */
export function ProductUnitsManager({ sku, units }: { sku: string; units: ProductUnit[] }) {
  const [serials, setSerials] = useState('')
  const [receivedAt, setReceivedAt] = useState('')
  const [vorwerkInvoice, setVorwerkInvoice] = useState('')
  const [result, setResult] = useState<AddUnitsState | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'' | UnitStatus>('')
  const [invoice, setInvoice] = useState('')
  const invoices = useMemo(
    () => [...new Set(units.map((item) => item.vorwerkInvoice).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, 'fr')),
    [units],
  )
  const [rowError, setRowError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const inStock = units.filter((unit) => unit.status === 'en_stock').length
  const offSale = units.filter((unit) => unit.status === 'hors_vente').length
  const sold = units.length - inStock - offSale

  const visible = useMemo(() => {
    const term = query.replace(/\s+/g, '').toUpperCase()
    return units.filter(
      (unit) =>
        (!filter || unit.status === filter) &&
        (!invoice || (unit.vorwerkInvoice ?? NO_INVOICE) === invoice) &&
        (!term ||
          unit.serialNumber.includes(term) ||
          unit.vorwerkInvoice?.replace(/\s+/g, '').toUpperCase().includes(term) ||
          unit.order?.reference.toUpperCase().includes(term) ||
          unit.order?.client.toUpperCase().includes(term)),
    )
  }, [units, query, filter, invoice])

  function add(event: React.FormEvent) {
    event.preventDefault()
    setResult(null)
    startTransition(async () => {
      const state = await addUnitsAction(sku, serials, receivedAt, vorwerkInvoice)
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

  function setOffSale(unit: ProductUnit, offSale: boolean) {
    const reason = offSale
      ? window.prompt(`Pourquoi le ${unit.serialNumber} n’est-il pas à vendre ? (en réparation, démonstration…)`)?.trim()
      : null
    if (offSale && !reason) return
    if (!offSale && !window.confirm(`Remettre le ${unit.serialNumber} en stock ?`)) return
    setRowError(null)
    startTransition(async () => {
      const state = await setUnitOffSaleAction(sku, unit.id, reason ?? null)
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
        {offSale > 0 ? (
          <div className="admin-stat-card">
            <span>Hors vente</span>
            <strong>{offSale}</strong>
          </div>
        ) : null}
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
          <small>Collez la liste complète : les numéros déjà enregistrés sont ignorés, ou complétés
            s’il leur manque la facture Vorwerk.</small>
        </label>
        <label>
          Date de réception (facultatif)
          <input type="date" value={receivedAt} onChange={(event) => setReceivedAt(event.target.value)} />
        </label>
        <label>
          N° de facture Vorwerk (facultatif)
          <input
            value={vorwerkInvoice}
            onChange={(event) => setVorwerkInvoice(event.target.value)}
            maxLength={60}
            placeholder="Appliqué à tous les numéros ci-dessus"
          />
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
          {result.result.completed > 0 ? (
            <p>
              Facture Vorwerk ajoutée à <strong>{result.result.completed}</strong> numéro
              {result.result.completed > 1 ? 's' : ''} déjà en stock ou vendu{result.result.completed > 1 ? 's' : ''}.
            </p>
          ) : null}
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
                <option value="hors_vente">Hors vente ({offSale})</option>
              </select>
              <select aria-label="Facture Vorwerk" value={invoice} onChange={(event) => setInvoice(event.target.value)}>
                <option value="">Toutes les factures Vorwerk</option>
                <option value={NO_INVOICE}>Sans facture</option>
                {invoices.map((value) => (<option key={value}>{value}</option>))}
              </select>
            </div>
            <div className="admin-search">
              <Search size={16} />
              <input
                placeholder="Numéro, facture Vorwerk, commande ou client"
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
                  <th>Facture Vorwerk</th>
                  <th>Commande</th>
                  <th>Vendu le</th>
                  <th />
                </tr>
              </thead>
              <PagedBody resetKey={[query, filter, invoice].join('|')}>
                {visible.map((unit) => (
                  <tr key={unit.id}>
                    <td className="units-serial">{unit.serialNumber}</td>
                    <td>
                      <span className={`admin-badge ${STATUS_BADGES[unit.status].tone}`}>
                        {STATUS_BADGES[unit.status].label}
                      </span>
                      {unit.status === 'hors_vente' && unit.note ? <div className="admin-muted">{unit.note}</div> : null}
                    </td>
                    <td>{formatDate(unit.receivedAt)}</td>
                    <td>
                      {/* Remounted when the saved number changes, e.g. from the bulk form. */}
                      <UnitInvoiceField key={unit.vorwerkInvoice ?? ''} sku={sku} unit={unit} />
                    </td>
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
                      {unit.status !== 'vendu' ? (
                        <button
                          type="button"
                          className="admin-table-link units-off-sale"
                          disabled={pending}
                          onClick={() => setOffSale(unit, unit.status === 'en_stock')}
                        >
                          {unit.status === 'en_stock' ? 'Hors vente' : 'Remettre en stock'}
                        </button>
                      ) : null}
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
              </PagedBody>
            </table>
          </div>
          {visible.length === 0 ? <p className="admin-empty">Aucun numéro ne correspond.</p> : null}
        </>
      )}
    </section>
  )
}
