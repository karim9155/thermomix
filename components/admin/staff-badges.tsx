import { logout } from '@/app/admin-r/(dashboard)/actions'
import { RECENT_SIGN_IN_MINUTES } from '@/lib/admin/guard'
import { ROLE_LABELS, STATUS_LABELS, type StaffRole, type StaffStatus } from '@/lib/admin/permissions'

const STATUS_CLASS: Record<StaffStatus, string> = {
  invite: 'badge-amber',
  actif: 'badge-green',
  suspendu: 'badge-red',
}

export function StaffStatusBadge({ status }: { status: StaffStatus }) {
  return <span className={`admin-badge ${STATUS_CLASS[status]}`}>{STATUS_LABELS[status]}</span>
}

export function StaffRoleBadge({ role }: { role: StaffRole }) {
  return (
    <span className={`admin-badge ${role === 'super_admin' ? 'badge-amber' : 'badge-gray'}`}>
      {ROLE_LABELS[role]}
    </span>
  )
}

/**
 * Shown on the team pages when the super admin's sign-in is older than
 * the limit: the actions would be refused, so say so up front and offer
 * the way out (sign out, sign back in).
 */
export function RecentSignInNotice() {
  return (
    <div className="admin-status-confirm staff-reauth">
      <p>
        Par sécurité, modifier l&apos;équipe demande une connexion de moins de{' '}
        {RECENT_SIGN_IN_MINUTES} minutes. Reconnectez-vous pour continuer.
      </p>
      <form action={logout}>
        <button type="submit" className="outline-button">
          Se reconnecter
        </button>
      </form>
    </div>
  )
}
