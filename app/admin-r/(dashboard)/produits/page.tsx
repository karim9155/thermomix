import Link from 'next/link'
import { Plus } from 'lucide-react'
import { listProductsAdmin } from '@/lib/admin/products'
import { ProduitsTable } from '@/components/admin/produits-table'
import { requireStaffPage } from '@/lib/admin/guard'
import { can } from '@/lib/admin/permissions'

export const metadata = { title: 'Produits' }

export default async function ProduitsPage() {
  const staff = await requireStaffPage('produits')
  const products = await listProductsAdmin()

  return (
    <div className="admin-page">
      <div className="admin-section-heading">
        <h1>Produits</h1>
        {can(staff, 'produits', 'write') ? (
          <Link href="/admin-r/produits/nouveau" className="primary-button">
            <Plus size={17} /> Nouveau produit
          </Link>
        ) : null}
      </div>
      <ProduitsTable products={products} />
    </div>
  )
}
