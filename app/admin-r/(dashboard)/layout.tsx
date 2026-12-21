import { requireAdminPage } from '@/lib/admin/guard'
import { AdminShell } from '@/components/admin/admin-shell'

export const dynamic = 'force-dynamic'

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Display only (which sidebar items to show). Not a security check: a
  // layout is not re-run on every client navigation, so each page guards
  // itself with requireStaffPage() and friends.
  const staff = await requireAdminPage()

  return <AdminShell staff={staff}>{children}</AdminShell>
}
