'use server'

import { revalidatePath } from 'next/cache'
import { requireFlag, requireStaff } from '@/lib/admin/guard'
import { productFormSchema, type ProductFormValues } from '@/lib/admin/product-schema'
import {
  createProduct,
  updateProduct,
  setProductArchived,
  hardDeleteProduct,
  addProductImage,
  deleteProductImage,
  reorderProductImages,
  getProductSlugBySku,
} from '@/lib/admin/products'
import { addUnits, deleteUnit, setUnitInvoice, setUnitOffSale } from '@/lib/admin/units'
import { logShopAction } from '@/lib/admin/audit'

export type ActionState = { error?: string; success?: boolean }

function revalidateStorefront(slugs: string[]) {
  revalidatePath('/')
  revalidatePath('/boutique')
  for (const slug of slugs) {
    if (slug) revalidatePath(`/boutique/${slug}`)
  }
}

/**
 * Everything an image change affects.
 *
 * The image actions used to revalidate only '/admin-r/produits' — the LIST
 * page — while the image manager itself lives on the DETAIL page, so the
 * page the admin was looking at was never invalidated and only the
 * component's router.refresh() made the change appear. They also never
 * touched the storefront, so a customer kept seeing the old photo until
 * the 5-minute ISR window lapsed. Both are fixed here.
 */
async function revalidateProductImagePaths(sku: string) {
  revalidatePath('/admin-r/produits')
  revalidatePath(`/admin-r/produits/${sku}`)

  const slug = await getProductSlugBySku(sku)
  revalidateStorefront(slug ? [slug] : [])
}

export async function createProductAction(values: ProductFormValues): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    const parsed = productFormSchema.safeParse(values)
    if (!parsed.success) {
      return { error: 'Le formulaire contient des erreurs.' }
    }
    await createProduct(parsed.data)
    await logShopAction(staff, 'boutique.produit_cree', { type: 'produit', id: parsed.data.sku }, { objet: parsed.data.name })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/produits')
  revalidateStorefront([values.slug])
  return { success: true }
}

export async function updateProductAction(
  sku: string,
  previousSlug: string,
  values: ProductFormValues,
): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    const parsed = productFormSchema.safeParse(values)
    if (!parsed.success) {
      return { error: 'Le formulaire contient des erreurs.' }
    }
    await updateProduct(sku, parsed.data)
    await logShopAction(staff, 'boutique.produit_modifie', { type: 'produit', id: parsed.data.sku }, { objet: parsed.data.name })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/produits')
  revalidatePath(`/admin-r/produits/${sku}`)
  revalidateStorefront([previousSlug, values.slug])
  return { success: true }
}

/**
 * No longer wired to a button — the Archiver action was removed from the
 * products table. Kept because is_archived still hides a product from the
 * storefront (lib/products.ts filters on it), so this is what a future
 * control would call, and deleting it would leave a product archived by
 * hand with no way back other than SQL.
 */
export async function setArchivedAction(
  sku: string,
  slug: string,
  archived: boolean,
): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    await setProductArchived(sku, archived)
    await logShopAction(staff, archived ? 'boutique.produit_archive' : 'boutique.produit_restaure', { type: 'produit', id: sku })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/produits')
  revalidateStorefront([slug])
  return { success: true }
}

export async function hardDeleteProductAction(sku: string, slug: string): Promise<ActionState> {
  try {
    const staff = await requireFlag('hard_delete', 'produits', 'write')
    await hardDeleteProduct(sku)
    await logShopAction(staff, 'boutique.produit_supprime', { type: 'produit', id: sku })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath('/admin-r/produits')
  revalidateStorefront([slug])
  return { success: true }
}

export type UploadImageState = { error?: string; success?: boolean }

export async function uploadProductImageAction(formData: FormData): Promise<UploadImageState> {
  try {
    const staff = await requireStaff('produits')
    const productId = String(formData.get('productId') ?? '')
    const sku = String(formData.get('sku') ?? '')
    const file = formData.get('file')

    if (!productId || !sku || !(file instanceof File) || file.size === 0) {
      return { error: 'Fichier manquant.' }
    }

    await addProductImage(productId, sku, file)
    await logShopAction(staff, 'boutique.produit_photos', { type: 'produit', id: sku }, { info: 'Photo ajoutée' })
    await revalidateProductImagePaths(sku)
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Échec de l'envoi." }
  }

  return { success: true }
}

export async function deleteProductImageAction(
  imageId: string,
  sku: string,
): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    await deleteProductImage(imageId)
    await logShopAction(staff, 'boutique.produit_photos', { type: 'produit', id: sku }, { info: 'Photo supprimée' })
    await revalidateProductImagePaths(sku)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  return { success: true }
}

export async function reorderProductImagesAction(
  productId: string,
  orderedImageIds: string[],
  sku: string,
): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    await reorderProductImages(productId, orderedImageIds)
    await logShopAction(staff, 'boutique.produit_photos', { type: 'produit', id: sku }, { info: 'Ordre modifié' })
    await revalidateProductImagePaths(sku)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  return { success: true }
}

// ---------- SERIAL NUMBERS ----------

export type AddUnitsState = {
  error?: string
  result?: { added: number; completed: number; duplicates: string[]; invalid: string[] }
}

/**
 * Puts serials on the shelf for a tracked product: one per line (commas
 * and semicolons work too), as pasted from the client's list.
 */
export async function addUnitsAction(
  sku: string,
  serialsText: string,
  receivedAt: string,
  vorwerkInvoice: string,
): Promise<AddUnitsState> {
  const supplierInvoice = vorwerkInvoice.trim()
  if (supplierInvoice.length > 60) return { error: 'Numéro de facture Vorwerk trop long.' }
  if (receivedAt && !/^\d{4}-\d{2}-\d{2}$/.test(receivedAt)) return { error: 'Date invalide.' }
  const serials = serialsText.split(/[\r\n,;]+/)
  if (serials.length > 2000) return { error: 'Pas plus de 2 000 numéros à la fois.' }

  let result: AddUnitsState['result']
  try {
    const staff = await requireStaff('produits')
    result = await addUnits(sku, serials, receivedAt || null, supplierInvoice || null)
    if (result.completed > 0) {
      await logShopAction(
        staff,
        'boutique.stock_facture',
        { type: 'produit', id: sku },
        { info: `${result.completed} numéro(s) · facture Vorwerk ${supplierInvoice}` },
      )
    }
    if (result.added > 0) {
      await logShopAction(
        staff,
        'boutique.stock_ajoute',
        { type: 'produit', id: sku },
        {
          info: `${result.added} numéro(s)${supplierInvoice ? ` · facture Vorwerk ${supplierInvoice}` : ''}`,
        },
      )
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  await revalidateProductImagePaths(sku)
  return { result }
}

export async function setUnitInvoiceAction(
  sku: string,
  unitId: string,
  vorwerkInvoice: string,
): Promise<ActionState> {
  const invoice = vorwerkInvoice.trim()
  if (invoice.length > 60) return { error: 'Numéro de facture Vorwerk trop long.' }

  try {
    const staff = await requireStaff('produits')
    const { serialNumber } = await setUnitInvoice(sku, unitId, invoice || null)
    await logShopAction(
      staff,
      'boutique.stock_facture_modifiee',
      { type: 'produit', id: sku },
      { info: `${serialNumber} · ${invoice ? `facture Vorwerk ${invoice}` : 'facture Vorwerk retirée'}` },
    )
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/produits/${sku}`)
  return { success: true }
}

/** Off sale with a reason, or (null) back on the shelf. */
export async function setUnitOffSaleAction(
  sku: string,
  unitId: string,
  reason: string | null,
): Promise<ActionState> {
  const note = reason?.trim() ?? null
  if (note === '') return { error: 'Indiquez pourquoi cet appareil n’est pas à vendre.' }
  if (note && note.length > 200) return { error: 'Motif trop long.' }

  try {
    const staff = await requireStaff('produits')
    const { serialNumber } = await setUnitOffSale(sku, unitId, note)
    await logShopAction(
      staff,
      note ? 'boutique.stock_hors_vente' : 'boutique.stock_remis_en_vente',
      { type: 'produit', id: sku },
      { info: note ? `${serialNumber} · ${note}` : serialNumber },
    )
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  await revalidateProductImagePaths(sku)
  return { success: true }
}

export async function deleteUnitAction(sku: string, unitId: string): Promise<ActionState> {
  try {
    const staff = await requireStaff('produits')
    const { serialNumber } = await deleteUnit(unitId)
    await logShopAction(staff, 'boutique.stock_supprime', { type: 'produit', id: sku }, { info: serialNumber })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  await revalidateProductImagePaths(sku)
  return { success: true }
}
