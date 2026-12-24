import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireStaffPage } from '@/lib/admin/guard'
import { listSavUnits, openCasesByUnit } from '@/lib/sav/store'
import type { SavUnit } from '@/lib/sav/format'
import { getComplaint } from '@/lib/reclamations/store'
import { SavOpenForm } from '@/components/sav/sav-open-form'
import { todayInTunis } from '@/lib/conseiller/sales'

export const metadata = { title: 'Nouveau dossier SAV' }

const MAX_RESULTS = 20
const WHERE: Record<SavUnit['status'], string> = { en_stock: 'En stock', vendu: 'Vendu', hors_vente: 'Hors vente' }

const normalize = (value: string) =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '')

/** First the machine — by serial, client, phone or order — then what is wrong with it. */
export default async function NewSavPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; appareil?: string; reclamation?: string }>
}) {
  const staff = await requireStaffPage('reclamations', 'write')
  const { q = '', appareil, reclamation } = await searchParams
  const units = await listSavUnits()
  const unit = units.find((item) => item.id === appareil)
  const complaint = unit && reclamation ? await getComplaint(reclamation, { kind: 'admin', userId: staff.id }) : null
  const needle = normalize(q)
  const found = needle
    ? units.filter((item) =>
        [item.serialNumber, item.clientName, item.telephone, item.orderReference ?? ''].some((value) =>
          normalize(value).includes(needle),
        ),
      )
    : []
  const shown = unit ? [unit] : found.slice(0, MAX_RESULTS)
  const open = await openCasesByUnit(shown.map((item) => item.id))
  const running = unit ? open.get(unit.id) : undefined

  return (
    <div className="admin-page">
      <Link href="/admin-r/reclamations/sav" className="back-link">
        <ArrowLeft size={16} /> Suivi SAV
      </Link>
      <h1>Nouveau dossier SAV</h1>

      {unit ? (
        <section className="admin-card">
          <h2>Appareil N° {unit.serialNumber}</h2>
          <p className="admin-muted advisor-help">
            {unit.orderReference ? `Vendu à ${unit.clientName} (${unit.orderReference}).` : `${WHERE[unit.status]}, appareil de la boutique.`}{' '}
            <Link href="/admin-r/reclamations/sav/nouveau" className="admin-table-link">
              Choisir un autre appareil
            </Link>
          </p>
          {running ? (
            <p>
              Un dossier est déjà ouvert pour cet appareil :{' '}
              <Link href={`/admin-r/reclamations/sav/${running.id}`} className="admin-table-link">
                {running.number}
              </Link>
            </p>
          ) : (
            <SavOpenForm
              unitId={unit.id}
              complaintId={complaint?.id ?? ''}
              defaults={{
                clientName: unit.clientName,
                telephone: complaint?.telephone ?? unit.telephone,
                problem: complaint?.subject ?? (unit.status === 'hors_vente' ? (unit.note ?? '') : ''),
              }}
              today={todayInTunis()}
            />
          )}
        </section>
      ) : (
        <>
          <form method="get" className="period-picker-range list-form">
            <label>
              Appareil concerné
              <input name="q" defaultValue={q} placeholder="N° de série, client, téléphone ou commande" size={38} autoFocus required />
            </label>
            <button type="submit" className="primary-button">
              Rechercher
            </button>
          </form>
          {needle && shown.length === 0 ? <p className="admin-empty">Aucun appareil ne correspond.</p> : null}
          {found.length > MAX_RESULTS ? (
            <p className="admin-muted">
              Les {MAX_RESULTS} premiers sur {found.length} : précisez la recherche.
            </p>
          ) : null}
          {shown.length > 0 ? (
            <div className="admin-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>N° de série</th>
                    <th>Situation</th>
                    <th>Client</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => {
                    const existing = open.get(item.id)
                    return (
                      <tr key={item.id}>
                        <td>{item.serialNumber}</td>
                        <td>{WHERE[item.status]}</td>
                        <td>
                          {item.clientName || '—'}
                          {item.orderReference ? <span className="admin-muted devis-phone">{item.orderReference}</span> : null}
                        </td>
                        <td>
                          <Link
                            href={existing ? `/admin-r/reclamations/sav/${existing.id}` : `/admin-r/reclamations/sav/nouveau?appareil=${item.id}`}
                            className="admin-table-link"
                          >
                            {existing ? `Voir ${existing.number}` : 'Ouvrir un dossier'}
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
