import Link from 'next/link'
import { Plus } from 'lucide-react'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { listSavCases, listSavUnits } from '@/lib/sav/store'
import { SAV_OUTCOME_LABELS, SAV_STEP_LABELS, SAV_STEP_TONES, SAV_STEPS, type SavStep } from '@/lib/sav/format'
import { ReclamationsNav } from '@/components/sav/reclamations-nav'
import { formatDay } from '@/components/admin/effect-badge'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Suivi SAV Thermomix' }

const normalize = (value: string) =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '')

/** Machines in repair: opens on the cases still running, each step a tab away. */
export default async function SavPage({ searchParams }: { searchParams: Promise<{ etape?: string; q?: string }> }) {
  const staff = await requireStaffPage('reclamations')
  const canWrite = can(staff, 'reclamations', 'write')
  const { etape, q = '' } = await searchParams
  const [cases, units] = await Promise.all([listSavCases(), listSavUnits()])

  if (!cases) {
    return (
      <div className="admin-page">
        <h1>Réclamations</h1>
        <ReclamationsNav current="sav" />
        <p className="admin-empty">
          Le suivi SAV n’est pas encore activé : la migration 0041_sav.sql doit être appliquée à la base.
        </p>
      </div>
    )
  }

  const tabs: { key: string; label: string; steps: readonly SavStep[] }[] = [
    { key: 'en-cours', label: 'En cours', steps: ['recu', 'en_reparation', 'repare'] },
    ...SAV_STEPS.map((step) => ({ key: step, label: SAV_STEP_LABELS[step], steps: [step] })),
    { key: 'tous', label: 'Tous', steps: SAV_STEPS },
  ]
  const tab = tabs.find((item) => item.key === etape) ?? tabs[0]
  const needle = normalize(q)
  const matching = cases.filter(
    (item) =>
      !needle ||
      [item.number, item.serialNumber, item.replacementSerial, item.clientName, item.telephone, item.orderReference].some(
        (value) => value && normalize(value).includes(needle),
      ),
  )
  const shown = matching.filter((item) => tab.steps.includes(item.step))

  // Machines taken off sale by hand, with no case behind them.
  const followed = new Set(cases.map((item) => item.unitId))
  const unfollowed = units.filter((unit) => unit.status === 'hors_vente' && !followed.has(unit.id))

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Réclamations</h1>
        {canWrite ? (
          <Link href="/admin-r/reclamations/sav/nouveau" className="primary-button">
            <Plus size={17} /> Nouveau dossier SAV
          </Link>
        ) : null}
      </div>
      <ReclamationsNav current="sav" />

      <div className="admin-filter-row">
        <div className="admin-tabs">
          {tabs.map((item) => (
            <Link
              key={item.key}
              href={`/admin-r/reclamations/sav?${new URLSearchParams({ etape: item.key, ...(q ? { q } : {}) })}`}
              className={item.key === tab.key ? 'admin-tab active' : 'admin-tab'}
            >
              {item.label}{' '}
              <span className="admin-tab-count">{matching.filter((c) => item.steps.includes(c.step)).length}</span>
            </Link>
          ))}
        </div>
      </div>
      <form method="get" className="period-picker-range list-form">
        <input type="hidden" name="etape" value={tab.key} />
        <label>
          Recherche
          <input name="q" defaultValue={q} placeholder="N° de série, client, téléphone ou commande" size={38} />
        </label>
        <button type="submit" className="outline-button advisor-small-button">
          Filtrer
        </button>
      </form>

      {shown.length === 0 ? (
        <p className="admin-empty">Aucun dossier SAV ici.</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Dossier</th>
                <th>Appareil</th>
                <th>Client</th>
                <th>Panne</th>
                <th>Reçu le</th>
                <th>Étape</th>
              </tr>
            </thead>
            <PagedBody resetKey={`${tab.key}|${q}`}>
              {shown.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link href={`/admin-r/reclamations/sav/${item.id}`} className="admin-table-link">
                      {item.number}
                    </Link>
                  </td>
                  <td>
                    {item.serialNumber}
                    {item.replacementSerial ? (
                      <span className="admin-muted devis-phone">Remplacé par {item.replacementSerial}</span>
                    ) : null}
                  </td>
                  <td>
                    {item.clientName ?? 'InoCasa'}
                    {item.orderReference ? <span className="admin-muted devis-phone">{item.orderReference}</span> : null}
                  </td>
                  <td className="sav-problem">{item.problem}</td>
                  <td>{formatDay(item.receivedOn)}</td>
                  <td>
                    <span className={`admin-badge ${SAV_STEP_TONES[item.step]}`}>{SAV_STEP_LABELS[item.step]}</span>
                    {item.outcome ? (
                      <span className="admin-muted devis-phone">{SAV_OUTCOME_LABELS[item.outcome]}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </PagedBody>
          </table>
        </div>
      )}

      {unfollowed.length > 0 ? (
        <section className="advisor-section-gap">
          <h2>Appareils hors vente sans dossier</h2>
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>N° de série</th>
                  <th>Motif</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {unfollowed.map((unit) => (
                  <tr key={unit.id}>
                    <td>{unit.serialNumber}</td>
                    <td>{unit.note ?? '—'}</td>
                    <td>
                      {canWrite ? (
                        <Link href={`/admin-r/reclamations/sav/nouveau?appareil=${unit.id}`} className="admin-table-link">
                          Ouvrir un dossier
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  )
}
