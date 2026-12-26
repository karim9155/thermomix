import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { invoicedSales, nextDay, parsePeriod, soldRobots, startOf, type Period } from '@/lib/conseiller/stats'
import {
  clicksIn,
  commissionsIn,
  currentAdvisors,
  owedInstallments,
  recruitsIn,
} from '@/lib/conseiller/stats-details'
import { listWorkshops } from '@/lib/conseiller/workshops'
import { todayInTunis } from '@/lib/conseiller/sales'
import {
  ADVISOR_STATUS_CLASS,
  ADVISOR_STATUS_LABELS,
  COMMISSION_KIND_LABELS,
  formatAmount,
} from '@/lib/conseiller/format'
import { formatDay } from '@/components/conseiller/sale-summary'
import { PeriodPicker } from '@/components/conseiller/period-picker'
import { PagedBody } from '@/components/console/paged'
import { requireStaffPage } from '@/lib/admin/guard'
import { can, type StaffAccess } from '@/lib/admin/permissions'

// What is behind each card of the statistics page: the rows its figure is
// made of, over the same period.

type Context = { period: Period; today: string; staff: StaffAccess }
type Detail = {
  title: string
  help: string
  /** False for the "right now" figures, which no period applies to. */
  dated: boolean
  render: (context: Context) => Promise<ReactNode>
}

const tunisDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' })
/** An instant, shown as its calendar day in Tunis. */
const dayOf = (instant: string) => formatDay(tunisDate.format(new Date(instant)))

/** A sale's reference, a link only for staff who may open the order. */
function OrderRef({ reference, staff }: { reference: string; staff: StaffAccess }) {
  if (!can(staff, 'commandes')) return <>{reference}</>
  return (
    <Link href={`/admin-r/livraisons/${reference}`} className="admin-table-link">
      {reference}
    </Link>
  )
}

function AdvisorRef({ id, name, staff }: { id: string; name: string; staff: StaffAccess }) {
  if (!can(staff, 'conseillers')) return <>{name}</>
  return (
    <Link href={`/admin-r/conseillers/${id}`} className="admin-table-link">
      {name}
    </Link>
  )
}

function Table({ head, rows, foot }: { head: ReactNode; rows: ReactNode[]; foot?: ReactNode }) {
  if (rows.length === 0) return <p className="admin-empty">Rien à afficher.</p>
  return (
    <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>{head}</tr>
        </thead>
        <PagedBody>{rows}</PagedBody>
        {foot ? <tfoot>{foot}</tfoot> : null}
      </table>
    </div>
  )
}

async function Sales({ period, staff }: Context) {
  const sales = await invoicedSales(period.from, period.to)
  // Client names belong to the orders section: the statistics alone don't show them.
  const showClient = can(staff, 'commandes')
  const span = showClient ? 6 : 5
  const revenue = sales.reduce((sum, sale) => sum + sale.revenue, 0)
  const products = sales.reduce((sum, sale) => sum + sale.productsTTC, 0)
  return (
    <Table
      head={
        <>
          <th>Date facture</th>
          <th>N° facture</th>
          <th>Commande</th>
          {showClient ? <th>Client</th> : null}
          <th>Conseiller</th>
          <th>Paiement</th>
          <th className="advisor-num">Produits TTC</th>
          <th className="advisor-num">Total facture</th>
        </>
      }
      rows={sales.map((sale) => (
        <tr key={sale.invoiceNumber}>
          <td>{dayOf(sale.issuedAt)}</td>
          <td>{sale.invoiceNumber}</td>
          <td>
            <OrderRef reference={sale.reference} staff={staff} />
          </td>
          {showClient ? <td>{sale.clientName || '—'}</td> : null}
          <td>{sale.advisorName ?? 'Sans conseiller'}</td>
          <td>
            {sale.paidAt ? (
              <span className="admin-badge badge-green">Payée le {dayOf(sale.paidAt)}</span>
            ) : (
              <span className="admin-badge badge-amber">Pas encore soldée</span>
            )}
          </td>
          <td className="advisor-num">{formatAmount(sale.productsTTC)}</td>
          <td className="advisor-num">{formatAmount(sale.revenue)}</td>
        </tr>
      ))}
      foot={
        <tr>
          <td colSpan={span}>Total · {sales.length} vente(s)</td>
          <td className="advisor-num">
            <strong>{formatAmount(products)}</strong>
          </td>
          <td className="advisor-num">
            <strong>{formatAmount(revenue)}</strong>
          </td>
        </tr>
      }
    />
  )
}

async function Robots({ period, staff }: Context) {
  const robots = await soldRobots(period.from, period.to)
  const showClient = can(staff, 'commandes')
  return (
    <Table
      head={
        <>
          <th>Sortie du stock</th>
          <th>Produit</th>
          <th>N° de série</th>
          <th>Commande</th>
          {showClient ? <th>Client</th> : null}
          <th>Conseiller</th>
          <th>Paiement</th>
        </>
      }
      rows={robots.map(({ id, productName, serialNumber, soldAt, order }) => (
        <tr key={id}>
          <td>{dayOf(soldAt)}</td>
          <td>{productName}</td>
          <td>{serialNumber}</td>
          <td>{order ? <OrderRef reference={order.reference} staff={staff} /> : '—'}</td>
          {showClient ? <td>{order ? `${order.prenom ?? ''} ${order.nom ?? ''}`.trim() || '—' : '—'}</td> : null}
          <td>{order?.advisor ? `${order.advisor.prenom} ${order.advisor.nom}` : 'Sans conseiller'}</td>
          <td>{order?.payment_method === 'facilite' ? 'Avec effets' : 'Sans effets'}</td>
        </tr>
      ))}
    />
  )
}

async function Commissions({ period }: Context) {
  const lines = await commissionsIn(period)
  return (
    <Table
      head={
        <>
          <th>Date</th>
          <th>Conseiller</th>
          <th>Type</th>
          <th>Libellé</th>
          <th className="advisor-num">Montant</th>
        </>
      }
      rows={lines.map((line) => (
        <tr key={line.id}>
          <td>{formatDay(line.date)}</td>
          <td>{line.advisorName}</td>
          <td>{COMMISSION_KIND_LABELS[line.kind]}</td>
          <td>{line.label}</td>
          <td className="advisor-num">{formatAmount(line.amount)}</td>
        </tr>
      ))}
      foot={
        <tr>
          <td colSpan={4}>Total</td>
          <td className="advisor-num">
            <strong>{formatAmount(lines.reduce((sum, line) => sum + line.amount, 0))}</strong>
          </td>
        </tr>
      }
    />
  )
}

async function Advisors({ staff }: Context) {
  const advisors = await currentAdvisors()
  return (
    <Table
      head={
        <>
          <th>Conseiller</th>
          <th>Région</th>
          <th>Grade</th>
          <th>Parrain</th>
          <th>Activé le</th>
          <th>Statut</th>
        </>
      }
      rows={advisors.map((row) => (
        <tr key={row.id}>
          <td>
            <AdvisorRef id={row.id} name={row.name} staff={staff} />
          </td>
          <td>{row.region}</td>
          <td>{row.grade}</td>
          <td>{row.sponsorName ?? '—'}</td>
          <td>{row.activatedAt ? dayOf(row.activatedAt) : '—'}</td>
          <td>
            <span className={`admin-badge ${ADVISOR_STATUS_CLASS[row.status]}`}>
              {ADVISOR_STATUS_LABELS[row.status]}
            </span>
          </td>
        </tr>
      ))}
    />
  )
}

async function Recruits({ period, staff }: Context) {
  const recruits = await recruitsIn(period)
  return (
    <Table
      head={
        <>
          <th>Activée le</th>
          <th>Recrue</th>
          <th>Parrain</th>
          <th>Région</th>
          <th>Grade</th>
        </>
      }
      rows={recruits.map((row) => (
        <tr key={row.id}>
          <td>{dayOf(row.activatedAt!)}</td>
          <td>
            <AdvisorRef id={row.id} name={row.name} staff={staff} />
          </td>
          <td>{row.sponsorName}</td>
          <td>{row.region}</td>
          <td>{row.grade}</td>
        </tr>
      ))}
    />
  )
}

async function Workshops({ period, staff }: Context) {
  const workshops = await listWorkshops({ from: startOf(period.from), to: startOf(nextDay(period.to)) })
  const canOpen = can(staff, 'ateliers')
  return (
    <Table
      head={
        <>
          <th>Date</th>
          <th>Conseiller</th>
          <th>Lieu</th>
          <th className="advisor-num">Invités</th>
          <th className="advisor-num">Présents</th>
          <th className="advisor-num">Ventes</th>
        </>
      }
      rows={workshops
        .filter((workshop) => workshop.status === 'effectue')
        .map((workshop) => (
          <tr key={workshop.id}>
            <td>
              {canOpen ? (
                <Link href={`/admin-r/ateliers/${workshop.id}`} className="admin-table-link">
                  {dayOf(workshop.scheduledAt)}
                </Link>
              ) : (
                dayOf(workshop.scheduledAt)
              )}
            </td>
            <td>{workshop.advisorName}</td>
            <td>
              {workshop.location}, {workshop.gouvernorat}
            </td>
            <td className="advisor-num">{workshop.invitedCount}</td>
            <td className="advisor-num">{workshop.attendeesCount ?? '—'}</td>
            <td className="advisor-num">{workshop.salesCount}</td>
          </tr>
        ))}
    />
  )
}

async function Clicks({ period, staff }: Context) {
  const rows = await clicksIn(period)
  return (
    <Table
      head={
        <>
          <th>Conseiller</th>
          <th className="advisor-num">Clics</th>
          <th className="advisor-num">Visiteurs différents</th>
          <th className="advisor-num">Nouveaux clients</th>
        </>
      }
      rows={rows.map((row) => (
        <tr key={row.advisorId}>
          <td>
            <AdvisorRef id={row.advisorId} name={row.name} staff={staff} />
          </td>
          <td className="advisor-num">{row.clicks}</td>
          <td className="advisor-num">{row.visitors}</td>
          <td className="advisor-num">{row.newClients}</td>
        </tr>
      ))}
    />
  )
}

async function Owed({ today, staff }: Context) {
  const rows = await owedInstallments()
  const showClient = can(staff, 'commandes')
  return (
    <Table
      head={
        <>
          <th>Échéance</th>
          <th>Commande</th>
          {showClient ? <th>Client</th> : null}
          <th>Conseiller</th>
          <th className="advisor-num">Montant</th>
        </>
      }
      rows={rows.map((row) => (
        <tr key={row.id}>
          <td>
            {formatDay(row.dueDate)}{' '}
            {row.dueDate < today ? <span className="admin-badge badge-red">En retard</span> : null}
          </td>
          <td>
            <OrderRef reference={row.reference} staff={staff} />
          </td>
          {showClient ? <td>{row.clientName}</td> : null}
          <td>{row.advisorName}</td>
          <td className="advisor-num">{formatAmount(row.amount)}</td>
        </tr>
      ))}
      foot={
        <tr>
          <td colSpan={showClient ? 4 : 3}>Total</td>
          <td className="advisor-num">
            <strong>{formatAmount(rows.reduce((sum, row) => sum + row.amount, 0))}</strong>
          </td>
        </tr>
      }
    />
  )
}

const DETAILS = new Map<string, Detail>([
  [
    'ventes',
    {
      title: 'Ventes facturées',
      help: "Une vente compte à la date de sa facture, payée ou non. Le chiffre d'affaires est le total des factures, livraison et timbre fiscal compris.",
      dated: true,
      render: Sales,
    },
  ],
  [
    'thermomix',
    {
      title: 'Thermomix vendus',
      help: 'Chaque machine compte le jour de sa sortie du stock, même payée par effets.',
      dated: true,
      render: Robots,
    },
  ],
  [
    'primes',
    {
      title: 'Primes générées',
      help: 'Les primes suivent la date de paiement des ventes, pas celle des factures.',
      dated: true,
      render: Commissions,
    },
  ],
  [
    'conseillers',
    {
      title: 'Conseillers actifs et invités',
      help: "Situation d'aujourd'hui, quelle que soit la période choisie.",
      dated: false,
      render: Advisors,
    },
  ],
  [
    'recrues',
    {
      title: 'Recrues activées',
      help: 'Conseillers parrainés dont le compte a été activé sur la période.',
      dated: true,
      render: Recruits,
    },
  ],
  [
    'ateliers',
    { title: 'Ateliers effectués', help: 'Ateliers tenus sur la période.', dated: true, render: Workshops },
  ],
  [
    'clics',
    {
      title: 'Clics et nouveaux clients',
      help: 'Clics sur les liens des conseillers et fiches clients créées sur la période.',
      dated: true,
      render: Clicks,
    },
  ],
  [
    'encaissements',
    {
      title: 'Reste à encaisser',
      help: "Tranches impayées des ventes conseillers en cours, à ce jour.",
      dated: false,
      render: Owed,
    },
  ],
])

export const metadata = { title: 'Détail des statistiques' }

export default async function StatistiqueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ detail: string }>
  searchParams: Promise<{ du?: string; au?: string }>
}) {
  const staff = await requireStaffPage('statistiques')
  const { detail: key } = await params
  const detail = DETAILS.get(key)
  if (!detail) notFound()

  const today = todayInTunis()
  const period = parsePeriod(await searchParams, today)

  return (
    <div className="admin-page">
      <Link href={`/admin-r/statistiques?du=${period.from}&au=${period.to}`} className="back-link">
        <ArrowLeft size={16} /> Retour aux statistiques
      </Link>
      <h1>{detail.title}</h1>
      {detail.dated ? (
        <PeriodPicker period={period} today={today} basePath={`/admin-r/statistiques/${key}`} />
      ) : null}
      <p className="admin-muted advisor-help">
        {detail.dated ? `Du ${formatDay(period.from)} au ${formatDay(period.to)}. ` : ''}
        {detail.help}
      </p>
      {await detail.render({ period, today, staff })}
    </div>
  )
}
