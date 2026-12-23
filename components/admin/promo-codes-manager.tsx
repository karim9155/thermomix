'use client'

import { useState, useTransition } from 'react'
import { Plus, Search, Trash2 } from 'lucide-react'
import {
  createPromoCodeAction,
  deletePromoCodeAction,
  setPromoCodeActiveAction,
} from '@/app/admin-r/(dashboard)/codes-promo/actions'
import type { PromoCode } from '@/lib/promo/codes'
import { promoLabel } from '@/lib/promo/rules'
import { PagedBody } from '@/components/console/paged'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const formatDay = (isoDate: string) => dateFormatter.format(new Date(`${isoDate}T00:00:00Z`))

const EMPTY = {
  code: '',
  description: '',
  kind: 'pourcentage' as 'pourcentage' | 'montant',
  value: '',
  category: '' as '' | 'robot' | 'accessoire',
  minOrderTTC: '',
  startsOn: '',
  endsOn: '',
  maxUses: '',
  oncePerCustomer: true,
}

function statusOf(code: PromoCode, today: string): { label: string; tone: string } {
  if (!code.active) return { label: 'Désactivé', tone: 'badge-gray' }
  if (code.endsOn && today > code.endsOn) return { label: 'Expiré', tone: 'badge-gray' }
  if (code.maxUses !== null && code.uses >= code.maxUses) return { label: 'Épuisé', tone: 'badge-gray' }
  if (code.startsOn && today < code.startsOn) return { label: 'Programmé', tone: 'badge-amber' }
  return { label: 'Actif', tone: 'badge-green' }
}

const toNumber = (text: string) => Number(text.replace(',', '.').replace(/\s/g, ''))

export function PromoCodesManager({ codes, today }: { codes: PromoCode[]; today: string }) {
  const [form, setForm] = useState(EMPTY)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const term = query.trim().toLowerCase()
  const visible = codes.filter(
    (code) =>
      (!status || statusOf(code, today).label === status) &&
      (!term || `${code.code} ${code.description ?? ''}`.toLowerCase().includes(term)),
  )
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const set = <K extends keyof typeof EMPTY>(key: K, value: (typeof EMPTY)[K]) =>
    setForm((current) => ({ ...current, [key]: value }))

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await createPromoCodeAction({
        code: form.code,
        description: form.description,
        kind: form.kind,
        value: toNumber(form.value),
        category: form.category,
        minOrderTTC: form.minOrderTTC ? toNumber(form.minOrderTTC) : 0,
        startsOn: form.startsOn,
        endsOn: form.endsOn,
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        oncePerCustomer: form.oncePerCustomer,
      })
      if (result.error) setError(result.error)
      else setForm(EMPTY)
    })
  }

  function toggle(code: PromoCode) {
    setRowError(null)
    startTransition(async () => {
      const result = await setPromoCodeActiveAction(code.id, !code.active)
      if (result.error) setRowError(result.error)
    })
  }

  function remove(code: PromoCode) {
    if (!window.confirm(`Supprimer le code ${code.code} ?`)) return
    setRowError(null)
    startTransition(async () => {
      const result = await deletePromoCodeAction(code.id)
      if (result.error) setRowError(result.error)
    })
  }

  return (
    <>
      <section className="admin-card">
        <h2>Nouveau code</h2>
        <form className="form-grid" onSubmit={submit}>
          <label>
            Code
            <input
              required
              value={form.code}
              onChange={(event) => set('code', event.target.value.toUpperCase().replace(/\s+/g, ''))}
              placeholder="Ex. BIENVENUE10"
              maxLength={30}
            />
          </label>
          <label>
            Description (interne, facultatif)
            <input value={form.description} onChange={(event) => set('description', event.target.value)} maxLength={200} />
          </label>
          <label>
            Type de remise
            <select value={form.kind} onChange={(event) => set('kind', event.target.value as typeof form.kind)}>
              <option value="pourcentage">Pourcentage (%)</option>
              <option value="montant">Montant fixe (DT TTC)</option>
            </select>
          </label>
          <label>
            {form.kind === 'pourcentage' ? 'Pourcentage (1 à 90)' : 'Montant (DT TTC)'}
            <input required inputMode="decimal" value={form.value} onChange={(event) => set('value', event.target.value)} />
          </label>
          <label>
            S’applique sur
            <select value={form.category} onChange={(event) => set('category', event.target.value as typeof form.category)}>
              <option value="">Tous les produits</option>
              <option value="robot">Le Thermomix® uniquement</option>
              <option value="accessoire">Les accessoires uniquement</option>
            </select>
          </label>
          <label>
            Achat minimum (DT TTC, facultatif)
            <input inputMode="decimal" value={form.minOrderTTC} onChange={(event) => set('minOrderTTC', event.target.value)} />
          </label>
          <label>
            Valable à partir du (facultatif)
            <input type="date" value={form.startsOn} onChange={(event) => set('startsOn', event.target.value)} />
          </label>
          <label>
            Jusqu’au (inclus, facultatif)
            <input type="date" value={form.endsOn} onChange={(event) => set('endsOn', event.target.value)} />
          </label>
          <label>
            Nombre d’utilisations max (facultatif)
            <input type="number" min={1} value={form.maxUses} onChange={(event) => set('maxUses', event.target.value)} />
          </label>
          <label className="shop-sale-check">
            <input
              type="checkbox"
              checked={form.oncePerCustomer}
              onChange={(event) => set('oncePerCustomer', event.target.checked)}
            />
            Une seule fois par client
          </label>
          {error ? <p className="field-error wide">{error}</p> : null}
          <div className="wide">
            <button type="submit" className="primary-button" disabled={pending}>
              <Plus size={15} /> {pending ? 'Création…' : 'Créer le code'}
            </button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2>Codes</h2>
        {rowError ? <p className="field-error">{rowError}</p> : null}
        {codes.length === 0 ? (
          <p className="admin-empty">Aucun code promo pour le moment.</p>
        ) : (
          <>
          <div className="admin-filter-row">
            <div className="admin-search">
              <Search size={16} />
              <input placeholder="Code ou description" value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
            <div className="client-filters">
              <select aria-label="Statut" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Tous les statuts</option>
                {['Actif', 'Programmé', 'Épuisé', 'Expiré', 'Désactivé'].map((value) => (<option key={value}>{value}</option>))}
              </select>
            </div>
          </div>
          {visible.length === 0 ? <p className="admin-empty">Aucun code ne correspond.</p> : null}
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Remise</th>
                  <th>Conditions</th>
                  <th>Validité</th>
                  <th>Utilisations</th>
                  <th>Statut</th>
                  <th />
                </tr>
              </thead>
              <PagedBody resetKey={`${query}|${status}`}>
                {visible.map((code) => {
                  const status = statusOf(code, today)
                  const conditions = [
                    code.minOrderTTC > 0 ? `dès ${code.minOrderTTC.toLocaleString('fr-FR')} DT` : null,
                    code.oncePerCustomer ? '1 fois par client' : null,
                  ].filter(Boolean)
                  return (
                    <tr key={code.id}>
                      <td>
                        <strong>{code.code}</strong>
                        {code.description ? <span className="admin-muted devis-phone">{code.description}</span> : null}
                      </td>
                      <td>{promoLabel(code)}</td>
                      <td>{conditions.length ? conditions.join(' · ') : '—'}</td>
                      <td>
                        {code.startsOn || code.endsOn
                          ? `${code.startsOn ? formatDay(code.startsOn) : '…'} → ${code.endsOn ? formatDay(code.endsOn) : '…'}`
                          : 'Sans limite'}
                      </td>
                      <td>
                        {code.uses}
                        {code.maxUses !== null ? ` / ${code.maxUses}` : ''}
                      </td>
                      <td>
                        <span className={`admin-badge ${status.tone}`}>{status.label}</span>
                      </td>
                      <td>
                        <div className="promo-row-actions">
                          <button type="button" className="outline-button" onClick={() => toggle(code)} disabled={pending}>
                            {code.active ? 'Désactiver' : 'Activer'}
                          </button>
                          {code.uses === 0 ? (
                            <button
                              type="button"
                              className="outline-button units-delete"
                              onClick={() => remove(code)}
                              disabled={pending}
                              aria-label={`Supprimer ${code.code}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </PagedBody>
            </table>
          </div>
          </>
        )}
      </section>
    </>
  )
}
