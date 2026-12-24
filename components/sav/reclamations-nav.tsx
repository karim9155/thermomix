import Link from 'next/link'

const VIEWS = [
  { key: 'reclamations', href: '/admin-r/reclamations', label: 'Réclamations' },
  { key: 'sav', href: '/admin-r/reclamations/sav', label: 'Suivi SAV Thermomix' },
] as const

/** The two halves of the section: what people report, and the machines being repaired. */
export function ReclamationsNav({ current }: { current: (typeof VIEWS)[number]['key'] }) {
  return (
    <nav className="admin-tabs sav-nav" aria-label="Réclamations et SAV">
      {VIEWS.map((view) => (
        <Link
          key={view.key}
          href={view.href}
          className={view.key === current ? 'admin-tab active' : 'admin-tab'}
          aria-current={view.key === current ? 'page' : undefined}
        >
          {view.label}
        </Link>
      ))}
    </nav>
  )
}
