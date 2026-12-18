import { redirect } from 'next/navigation'

/**
 * The advisors' clients now live in the one Clients page, with an advisor
 * column and filter. Kept so old links and bookmarks still land there.
 */
export default function ClientsPage() {
  redirect('/admin-r/clientele')
}
