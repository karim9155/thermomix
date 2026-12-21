import Image from 'next/image'
import type { Metadata } from 'next'
import { StaffActivationForm } from '@/components/admin/staff-access-forms'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Activation',
  robots: { index: false, follow: false },
}

/**
 * Where staff invitation and password-reset emails land. Public (see
 * PUBLIC_PATHS in proxy.ts): the visitor has no session yet.
 *
 * The page itself does nothing with the token: it is verified when the
 * person presses the button (activateStaffAccess), so a mail scanner that
 * opens the link in advance cannot use up the one-time token.
 */
export default async function StaffActivationPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string }>
}) {
  const { token_hash: tokenHash = '', type = 'invite' } = await searchParams
  const isInvite = type === 'invite'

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
        <h1>{isInvite ? 'Bienvenue' : 'Nouveau mot de passe'}</h1>
        <p className="advisor-login-intro">
          {isInvite
            ? "Vous avez été invité à rejoindre l'équipe. Continuez pour choisir votre mot de passe."
            : 'Continuez pour choisir un nouveau mot de passe.'}
        </p>
        {tokenHash ? (
          <StaffActivationForm tokenHash={tokenHash} type={isInvite ? 'invite' : 'recovery'} />
        ) : (
          <p className="form-error">Lien incomplet. Utilisez le lien reçu par email.</p>
        )}
      </div>
    </div>
  )
}
