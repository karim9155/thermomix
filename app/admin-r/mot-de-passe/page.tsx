import Image from 'next/image'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getStaff } from '@/lib/admin/guard'
import { StaffPasswordForm } from '@/components/admin/staff-access-forms'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mot de passe',
  robots: { index: false, follow: false },
}

/**
 * Outside the (dashboard) group on purpose: an invited member has no
 * password yet, and requireAdminPage() sends them here — inside the
 * group, its layout would send them straight back. Accepts `invite` and
 * `actif` (after a reset link), nothing else.
 */
export default async function StaffPasswordPage() {
  const staff = await getStaff()

  if (!staff || staff.status === 'suspendu') redirect('/admin-r/login')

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
        <h1>Choisissez votre mot de passe</h1>
        <p className="advisor-login-intro">
          {staff.fullName ? `${staff.fullName}, vous` : 'Vous'} vous connecterez ensuite avec{' '}
          {staff.email}.
        </p>
        <StaffPasswordForm />
      </div>
    </div>
  )
}
