import { listPromoCodes } from '@/lib/promo/codes'
import { todayInTunis } from '@/lib/conseiller/sales'
import { PromoCodesManager } from '@/components/admin/promo-codes-manager'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'

export const metadata = { title: 'Codes promo' }

export default async function CodesPromoPage() {
  const staff = await requireStaffPage('promos')
  const canWrite = can(staff, 'promos', 'write')
  const codes = await listPromoCodes()
  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <h1>Codes promo</h1>
      <p className="admin-muted advisor-help">
        Codes à saisir par les clients au moment de commander sur le site. La remise porte sur les
        produits, jamais sur la livraison ni le timbre.
      </p>
      <PromoCodesManager codes={codes} today={todayInTunis()} />
      </WriteArea>
    </div>
  )
}
