import { ProductForm } from '@/components/admin/product-form'
import { emptyProductFormValues } from '@/lib/admin/product-schema'
import { requireStaffPage } from '@/lib/admin/guard'

export const metadata = { title: 'Nouveau produit' }

export default async function NewProductPage() {
  await requireStaffPage('produits', 'write')
  return (
    <div className="admin-page">
      <h1>Nouveau produit</h1>
      <ProductForm mode="create" initialValues={emptyProductFormValues} />
    </div>
  )
}
