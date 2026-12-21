import Image from 'next/image'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getStaff, homeHrefFor } from '@/lib/admin/guard'
import { LoginForm } from '@/components/admin/login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Connexion — Administration INOCASA',
  robots: { index: false, follow: false },
}

export default async function AdminLoginPage() {
  // Only an ACTIVE member is sent on into the dashboard. A suspended one
  // must see the form: the dashboard would send them straight back here,
  // and redirecting both ways would loop.
  const staff = await getStaff()
  if (staff?.status === 'actif') redirect(homeHrefFor(staff))
  if (staff?.status === 'invite') redirect('/admin-r/mot-de-passe')

  return (
    <div className="admin-login-page">
      <div className="admin-login-card">
        <Image
          className="login-logo"
          src="/inocasa-vertical.png"
          alt="INOCASA"
          width={8001}
          height={7915}
          sizes="112px"
          priority
        />
        <p className="eyebrow">INOCASA · ADMINISTRATION</p>
        <h1>Connexion</h1>
        <LoginForm />
      </div>
    </div>
  )
}
