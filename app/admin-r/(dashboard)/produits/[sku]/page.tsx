import { notFound } from 'next/navigation'
import { getProductAdminBySku } from '@/lib/admin/products'
import { ProductForm } from '@/components/admin/product-form'
import type { ProductFormValues } from '@/lib/admin/product-schema'
import { listUnits } from '@/lib/admin/units'
import { ProductUnitsManager } from '@/components/admin/product-units-manager'
import { requireStaffPage } from '@/lib/admin/guard'
import { can, hasFlag } from '@/lib/admin/permissions'
import { WriteArea } from '@/components/admin/write-area'

export async function generateMetadata({ params }: { params: Promise<{ sku: string }> }) {
  await requireStaffPage('produits')
  const { sku } = await params
  return { title: `Modifier ${sku}` }
}

export default async function EditProductPage({ params }: { params: Promise<{ sku: string }> }) {
  const staff = await requireStaffPage('produits')
  const canWrite = can(staff, 'produits', 'write')
  const { sku } = await params
  const product = await getProductAdminBySku(sku)

  if (!product) {
    notFound()
  }
  // The machines, by serial number, of a product stocked that way.
  const units = product.trackSerials ? await listUnits(product.sku) : []

  const initialValues: ProductFormValues = {
    sku: product.sku,
    slug: product.slug,
    name: product.name,
    invoiceName: product.invoiceName,
    category: product.category,
    priceHT: product.priceHT,
    tva: product.tva,
    priceTTC: product.priceTTC,
    shortDescription: product.shortDescription,
    description: product.description,
    features:
      product.features.length > 0 ? product.features.map((v) => ({ value: v })) : [{ value: '' }],
    included: product.included.map((v) => ({ value: v })),
    sourceUrl: product.sourceUrl,
    stockQuantity: product.stockQuantity,
    isFeatured: product.isFeatured,
    trackSerials: product.trackSerials,
    warrantyMonths: product.warrantyMonths,
    sortOrder: product.sortOrder,
  }

  return (
    <div className="admin-page">
      <WriteArea allowed={canWrite}>
      <h1>{product.name}</h1>
      <ProductForm
        // Remounted when the serial count moves, so the read-only stock field
        // shows the new count instead of the one the form was opened with.
        key={product.trackSerials ? `stock-${product.stockQuantity}` : product.sku}
        mode="edit"
        initialValues={initialValues}
        productId={product.id}
        images={product.images}
        canHardDelete={hasFlag(staff, 'hard_delete', 'produits', 'write')}
      />
      {product.trackSerials ? <ProductUnitsManager sku={product.sku} units={units} /> : null}
      </WriteArea>
    </div>
  )
}
