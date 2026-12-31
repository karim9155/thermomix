import Link from 'next/link'
import { z } from 'zod'
import { requireSuperAdminPage } from '@/lib/admin/guard'
import { listAudit, type AuditEntry } from '@/lib/admin/audit'
import { listStaff } from '@/lib/admin/staff'
import { activityLabel, dateTimeFormatter } from '@/lib/conseiller/format'
import { parsePeriod } from '@/lib/conseiller/stats'
import { todayInTunis } from '@/lib/conseiller/sales'
import { PagedBody } from '@/components/console/paged'

export const metadata = { title: 'Historique' }

const LIMIT = 300

// What can be filtered on, and the action names behind each choice.
const TYPES: Record<string, { label: string; prefixes: readonly string[] }> = {
  commandes: {
    label: 'Commandes et paiements',
    prefixes: [
      'boutique.commande',
      'boutique.livraison',
      'boutique.paiement',
      'boutique.versement',
      'boutique.effet',
      'boutique.serie',
      'vente.',
      'installation.',
      'parrainage.commande',
    ],
  },
  factures: { label: 'Factures', prefixes: ['boutique.facture', 'vente.facturee'] },
  devis: { label: 'Devis', prefixes: ['boutique.devis'] },
  clients: { label: 'Clients', prefixes: ['boutique.client', 'client.', 'parrainage.client'] },
  reclamations: { label: 'Réclamations et SAV', prefixes: ['boutique.reclamation', 'boutique.sav'] },
  produits: { label: 'Produits et stock', prefixes: ['boutique.produit', 'boutique.stock'] },
  promos: { label: 'Codes promo', prefixes: ['boutique.promo'] },
  conseillers: { label: 'Conseillers', prefixes: ['conseiller.', 'candidature.', 'parrainage.code', 'grade.', 'plan.', 'remuneration.', 'atelier.', 'challenge.'] },
  equipe: { label: 'Équipe', prefixes: ['staff.'] },
}

const ROLE_LABELS: Record<AuditEntry['actorRole'], string> = {
  admin: 'Équipe',
  conseiller: 'Conseiller',
  client: 'Client',
  systeme: 'Automatique',
}

function shiftDay(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' ? String(value) : null

/** The page of the thing the entry is about, when it still has one. */
function hrefFor(entry: AuditEntry): string | null {
  // Some order entries are keyed by row id and name the order in details.
  const id = text(entry.details.reference) ?? entry.entityId
  if (!id) return entry.advisorName ? `/admin-r/conseillers/${entry.advisorId}` : null
  switch (entry.entityType) {
    case 'commande':
      return `/admin-r/livraisons/${encodeURIComponent(id)}`
    case 'order':
      return entry.action.startsWith('vente.')
        ? `/admin-r/bons-de-commande/${encodeURIComponent(id)}`
        : `/admin-r/livraisons/${encodeURIComponent(id)}`
    case 'devis':
      return `/admin-r/devis/${id}`
    case 'client':
      // Advisor client records are bare ids; the client page wants its prefix.
      return `/admin-r/clientele/${/^[atoc]-/.test(id) ? encodeURIComponent(id) : `c-${id}`}`
    case 'reclamation':
      return `/admin-r/reclamations/${id}`
    case 'sav':
      return `/admin-r/reclamations/sav/${id}`
    case 'produit':
      return entry.action === 'boutique.produit_supprime' ? null : `/admin-r/produits/${encodeURIComponent(id)}`
    case 'admin_user':
      return entry.memberName ? `/admin-r/equipe/${id}` : null
    case 'advisor':
      return `/admin-r/conseillers/${id}`
    default:
      return null
  }
}

/** What to call it: a number or name saved with the entry, else its id when readable. */
function subjectOf(entry: AuditEntry): string | null {
  const named = text(entry.details.objet) ?? text(entry.details.reference) ?? text(entry.details.client)
  if (named) return named
  if (entry.memberName) return entry.memberName
  if (entry.advisorName) return entry.advisorName
  const id = entry.entityId
  return id && !z.uuid().safeParse(id).success ? id : null
}

/** Every action by the team and the advisors: who, what, on what, when. */
export default async function HistoriquePage({
  searchParams,
}: {
  searchParams: Promise<{ membre?: string; type?: string; du?: string; au?: string }>
}) {
  await requireSuperAdminPage()
  const params = await searchParams
  const today = todayInTunis()
  const period = parsePeriod({ du: params.du ?? shiftDay(today, -29), au: params.au }, today)
  const memberId = z.uuid().safeParse(params.membre).success ? params.membre! : ''
  const type = params.type && Object.hasOwn(TYPES, params.type) ? params.type : ''

  const [entries, members] = await Promise.all([
    listAudit({
      actorId: memberId || undefined,
      prefixes: type ? TYPES[type].prefixes : undefined,
      from: `${period.from}T00:00:00+01:00`,
      to: `${shiftDay(period.to, 1)}T00:00:00+01:00`,
      limit: LIMIT,
    }),
    listStaff(),
  ])

  return (
    <div className="admin-page">
      <h1>Historique</h1>

      <form method="get" className="period-picker-range activity-filters">
        <label>
          Membre
          <select name="membre" defaultValue={memberId}>
            <option value="">Tous</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.fullName || member.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select name="type" defaultValue={type}>
            <option value="">Tout</option>
            {Object.entries(TYPES).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Du
          <input type="date" name="du" defaultValue={period.from} max={today} />
        </label>
        <label>
          Au
          <input type="date" name="au" defaultValue={period.to} max={today} />
        </label>
        <button type="submit" className="outline-button advisor-small-button">
          Filtrer
        </button>
      </form>

      {entries.length === LIMIT ? (
        <p className="admin-muted advisor-help">
          Les {LIMIT} actions les plus récentes sont affichées : réduisez la période pour voir le reste.
        </p>
      ) : null}

      {entries.length === 0 ? (
        <p className="admin-empty">Aucune action enregistrée sur cette période.</p>
      ) : (
        <div className="admin-table-scroll advisor-section-gap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Qui</th>
                <th>Action</th>
                <th>Concerne</th>
                <th>Détail</th>
              </tr>
            </thead>
            <PagedBody resetKey={`${memberId}|${type}|${period.from}|${period.to}`}>
              {entries.map((entry) => {
                const href = hrefFor(entry)
                const subject = subjectOf(entry)
                const detail = [text(entry.details.info), text(entry.details.motif)].filter(Boolean).join(' · ')
                return (
                  <tr key={entry.id}>
                    <td>{dateTimeFormatter.format(new Date(entry.createdAt))}</td>
                    <td>
                      <strong>{entry.actorName}</strong>
                      {entry.actorRole === 'admin' ? null : (
                        <div className="admin-muted">{ROLE_LABELS[entry.actorRole]}</div>
                      )}
                    </td>
                    <td>{activityLabel(entry.action)}</td>
                    <td>
                      {href ? (
                        <Link href={href} className="admin-table-link">
                          {subject ?? 'Ouvrir'}
                        </Link>
                      ) : (
                        (subject ?? '—')
                      )}
                    </td>
                    <td>{detail || '—'}</td>
                  </tr>
                )
              })}
            </PagedBody>
          </table>
        </div>
      )}
    </div>
  )
}
