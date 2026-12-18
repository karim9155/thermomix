'use client'

import { useState, useTransition } from 'react'
import { Wrench } from 'lucide-react'
import { setInstallationAction } from '@/app/admin-r/(dashboard)/livraisons/[reference]/actions'
import { formatPrice } from '@/lib/product-format'

type Installation = { installerId: string; installerName: string; fee: number; installedOn: string }

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

/**
 * The installation of an order: which advisor installed it, when, and
 * what the admin pays them for it. Saving adds the pay to that advisor's
 * remuneration for the month; changing or removing it adds the correction.
 */
export function InstallationControl({
  reference,
  installation: initial,
  advisors,
  today,
  locked,
}: {
  reference: string
  installation: Installation | null
  advisors: { id: string; name: string; suspended: boolean }[]
  today: string
  /** Cancelled order: nothing to record. */
  locked: boolean
}) {
  // What is saved, shown at once rather than after the page refreshes.
  const [installation, setInstallation] = useState(initial)
  const [editing, setEditing] = useState(initial === null)
  const [installerId, setInstallerId] = useState(installation?.installerId ?? '')
  const [fee, setFee] = useState(installation ? String(installation.fee) : '')
  const [installedOn, setInstalledOn] = useState(installation?.installedOn ?? today)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const amount = Number(fee.replace(',', '.').replace(/\s/g, ''))
    startTransition(async () => {
      const result = await setInstallationAction(reference, { installerId, fee: amount, installedOn })
      if (result.error) {
        setError(result.error)
        return
      }
      setInstallation({
        installerId,
        installerName: advisors.find((advisor) => advisor.id === installerId)?.name ?? '—',
        fee: amount,
        installedOn,
      })
      setEditing(false)
    })
  }

  function remove() {
    if (!installation) return
    if (!window.confirm(`Retirer l’installation ? La prime de ${formatPrice(installation.fee)} sera reprise à ${installation.installerName}.`)) return
    setError(null)
    startTransition(async () => {
      const result = await setInstallationAction(reference, null)
      if (result.error) setError(result.error)
      else {
        setInstallation(null)
        setInstallerId('')
        setFee('')
        setInstalledOn(today)
        setEditing(true)
      }
    })
  }

  if (installation && !editing) {
    return (
      <div className="installation-control">
        <dl className="admin-def-list">
          <div>
            <dt>Installateur</dt>
            <dd>{installation.installerName}</dd>
          </div>
          <div>
            <dt>Le</dt>
            <dd>{dateFormatter.format(new Date(`${installation.installedOn}T00:00:00Z`))}</dd>
          </div>
          <div>
            <dt>Prime</dt>
            <dd>{formatPrice(installation.fee)}</dd>
          </div>
        </dl>
        {error ? <p className="field-error">{error}</p> : null}
        <div className="installation-actions">
          <button type="button" className="outline-button" onClick={() => setEditing(true)} disabled={pending}>
            Modifier
          </button>
          <button type="button" className="outline-button" onClick={remove} disabled={pending}>
            Retirer
          </button>
        </div>
      </div>
    )
  }

  if (locked) return <p className="admin-empty">Commande annulée.</p>

  return (
    <form className="installation-control" onSubmit={save}>
      <label>
        Conseiller installateur
        <select required value={installerId} onChange={(event) => setInstallerId(event.target.value)}>
          <option value="">Choisir…</option>
          {advisors.map((advisor) => (
            <option key={advisor.id} value={advisor.id}>
              {advisor.name}
              {advisor.suspended ? ' (suspendu)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        Date d’installation
        <input type="date" required max={today} value={installedOn} onChange={(event) => setInstalledOn(event.target.value)} />
      </label>
      <label>
        Prime d’installation (DT)
        <input required inputMode="decimal" placeholder="Ex. 30" value={fee} onChange={(event) => setFee(event.target.value)} />
      </label>
      {error ? <p className="field-error">{error}</p> : null}
      <div className="installation-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          <Wrench size={15} /> {pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        {installation ? (
          <button type="button" className="outline-button" onClick={() => setEditing(false)} disabled={pending}>
            Annuler
          </button>
        ) : null}
      </div>
      <p className="admin-invoice-visibility">
        La prime s’ajoute à la rémunération du conseiller, dans le mois de l’installation.
      </p>
    </form>
  )
}
