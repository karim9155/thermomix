import {
  BarChart3,
  CalendarClock,
  Coins,
  FileSignature,
  FileText,
  History,
  MessageSquareWarning,
  Package,
  Presentation,
  ShieldCheck,
  TicketPercent,
  Trophy,
  Truck,
  UserCog,
  UserRound,
  Users,
} from 'lucide-react'
import { logout } from '@/app/admin-r/(dashboard)/actions'
import { ConsoleShell, type ConsoleNavSection } from '@/components/console/console-shell'
import {
  ACCESS_DENIED_HREF,
  ROLE_LABELS,
  TEAM_HREF,
  can,
  firstAllowedHref,
  type Section,
  type StaffAccess,
} from '@/lib/admin/permissions'

const ICON = { size: 18, 'aria-hidden': true } as const

type NavItem = ConsoleNavSection['items'][number] & { section: Section }

// Grouped by what the admin is doing: running the shop, then running the
// advisor network. Icons are elements (not components) so they can be
// handed to the client-side shell. Each item names the section that
// gates it; items the person cannot read are left out.
const NAV: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { section: 'statistiques', href: '/admin-r/statistiques', label: 'Statistiques', icon: <BarChart3 {...ICON} /> },
    ],
  },
  {
    title: 'Boutique',
    items: [
      {
        section: 'commandes',
        href: '/admin-r',
        label: 'Commandes',
        icon: <Truck {...ICON} />,
        exact: true,
        alsoMatches: ['/admin-r/livraisons', '/admin-r/nouvelle-commande'],
      },
      { section: 'clients', href: '/admin-r/clientele', label: 'Clients', icon: <UserRound {...ICON} /> },
      { section: 'devis', href: '/admin-r/devis', label: 'Devis', icon: <FileSignature {...ICON} /> },
      { section: 'echeances', href: '/admin-r/echeances', label: 'Échéances', icon: <CalendarClock {...ICON} /> },
      { section: 'produits', href: '/admin-r/produits', label: 'Produits', icon: <Package {...ICON} /> },
      { section: 'garanties', href: '/admin-r/garanties', label: 'Garanties', icon: <ShieldCheck {...ICON} /> },
      {
        section: 'reclamations',
        href: '/admin-r/reclamations',
        label: 'Réclamations',
        icon: <MessageSquareWarning {...ICON} />,
      },
      { section: 'promos', href: '/admin-r/codes-promo', label: 'Codes promo', icon: <TicketPercent {...ICON} /> },
    ],
  },
  {
    title: 'Conseillers',
    items: [
      { section: 'conseillers', href: '/admin-r/conseillers', label: 'Conseillers', icon: <Users {...ICON} /> },
      {
        section: 'bons_de_commande',
        href: '/admin-r/bons-de-commande',
        label: 'Bons de commande',
        icon: <FileText {...ICON} />,
      },
      { section: 'ateliers', href: '/admin-r/ateliers', label: 'Ateliers', icon: <Presentation {...ICON} /> },
      { section: 'challenges', href: '/admin-r/challenges', label: 'Challenges', icon: <Trophy {...ICON} /> },
      { section: 'remuneration', href: '/admin-r/remuneration', label: 'Rémunération', icon: <Coins {...ICON} /> },
      // The grades page lives under /conseillers but has its own section.
      // Without Conseillers access it is the only way to reach it.
      {
        section: 'plan',
        href: '/admin-r/conseillers/grades',
        label: 'Plan de carrière',
        icon: <Trophy {...ICON} />,
      },
    ],
  },
]

/**
 * The sidebar lists only what the person can at least read. That is for
 * comfort only: every page, action and route checks access itself.
 */
function navFor(staff: StaffAccess): ConsoleNavSection[] {
  const hasConseillers = can(staff, 'conseillers', 'read')

  const groups: ConsoleNavSection[] = NAV.map((group) => ({
    title: group.title,
    items: group.items
      .filter((item) => can(staff, item.section, 'read'))
      // Someone with Conseillers already reaches the grades from there.
      .filter((item) => !(item.section === 'plan' && hasConseillers))
      .map(({ section: _section, ...item }) => item),
  })).filter((group) => group.items.length > 0)

  if (staff.role === 'super_admin') {
    groups.push({
      title: 'Administration',
      items: [
        { href: TEAM_HREF, label: 'Équipe', icon: <UserCog {...ICON} /> },
        { href: '/admin-r/historique', label: 'Historique', icon: <History {...ICON} /> },
      ],
    })
  }

  return groups
}

export function AdminShell({
  staff,
  children,
}: {
  staff: StaffAccess & { email: string; fullName: string | null }
  children: React.ReactNode
}) {
  const who = staff.fullName?.trim() || staff.email

  return (
    <ConsoleShell
      brandLabel="Admin"
      homeHref={firstAllowedHref(staff) ?? ACCESS_DENIED_HREF}
      sections={navFor(staff)}
      userLabel={`${who} · ${ROLE_LABELS[staff.role]}`}
      userName={who}
      logoutAction={logout}
    >
      {children}
    </ConsoleShell>
  )
}
