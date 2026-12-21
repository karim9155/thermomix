import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { ShieldOff } from 'lucide-react'
import { requireAdminPage } from '@/lib/admin/guard'
import { firstAllowedHref } from '@/lib/admin/permissions'

export const metadata: Metadata = { title: 'Accès refusé' }

/**
 * Where an active staff member lands when they cannot open ANY section.
 * Only needs requireAdminPage(), never a section, so it cannot loop. If
 * access has since been granted, it sends them on to it.
 */
export default async function AccessDeniedPage() {
  const staff = await requireAdminPage()

  const home = firstAllowedHref(staff)
  if (home) redirect(home)

  return (
    <section className="admin-page">
      <h1>
        <ShieldOff size={24} aria-hidden /> Aucun accès pour le moment
      </h1>
      <p className="admin-empty">
        Votre compte est actif, mais aucune section du tableau de bord ne vous a encore été
        ouverte. Demandez à un super admin de vous donner les accès nécessaires.
      </p>
    </section>
  )
}
