'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/admin/guard'
import { logShopAction } from '@/lib/admin/audit'
import { formatPrice } from '@/lib/product-format'
import {
  updateDeliveryStatus,
  updateEstimatedDelivery,
  updatePaymentStatus,
  uploadOrderInvoice,
  type DeliveryStatus,
} from '@/lib/admin/orders'
import { reassignWebOrder } from '@/lib/conseiller/affiliation'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { assignUnit, releaseUnit } from '@/lib/admin/units'
import { issueInvoice } from '@/lib/invoice/store'
import { setInstallation, type InstallationInput } from '@/lib/admin/installations'
import { cancelPayment, recordPayment, type PaymentInput } from '@/lib/admin/payments'
import { cashEffect, setEffectRejected } from '@/lib/admin/effects'

const MAX_INVOICE_SIZE_BYTES = 10 * 1024 * 1024

const DELIVERY_LABELS: Record<DeliveryStatus, string> = {
  en_preparation: 'En préparation',
  en_cours_de_livraison: 'En cours de livraison',
  livree: 'Livrée',
  annulee: 'Annulée',
}

export type UpdateDeliveryStatusState = { error?: string; success?: boolean }

export async function updateDeliveryStatusAction(
  reference: string,
  newStatus: DeliveryStatus,
): Promise<UpdateDeliveryStatusState> {
  try {
    const admin = await requireStaff('commandes')
    await updateDeliveryStatus(reference, newStatus, admin.id)
    await logShopAction(admin, 'boutique.livraison_modifiee', { type: 'commande', id: reference }, { info: DELIVERY_LABELS[newStatus] })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')
  // Cancelling a paid affiliated web order reverses its commission.
  revalidatePath('/admin-r/remuneration')
  revalidatePath('/conseiller/remuneration')

  return { success: true }
}

export type UpdatePaymentStatusState = { error?: string; success?: boolean }

export async function updatePaymentStatusAction(
  reference: string,
  paid: boolean,
): Promise<UpdatePaymentStatusState> {
  try {
    const admin = await requireStaff('commandes')
    await updatePaymentStatus(reference, paid, admin.id)
    await logShopAction(admin, 'boutique.paiement_modifie', { type: 'commande', id: reference }, { info: paid ? 'Payée' : 'Non payée' })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')
  // Paying an affiliated web order earns (or reverses) a commission.
  revalidatePath('/admin-r/remuneration')
  revalidatePath('/conseiller')
  revalidatePath('/conseiller/remuneration')

  return { success: true }
}

export type UploadOrderInvoiceState = { error?: string; success?: boolean }

export async function uploadOrderInvoiceAction(
  reference: string,
  formData: FormData,
): Promise<UploadOrderInvoiceState> {
  try {
    const admin = await requireStaff('commandes')

    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
      return { error: 'Fichier manquant.' }
    }
    if (file.type !== 'application/pdf') {
      return { error: 'La facture doit être un fichier PDF.' }
    }
    if (file.size > MAX_INVOICE_SIZE_BYTES) {
      return { error: 'Le fichier dépasse la taille maximale de 10 Mo.' }
    }

    await uploadOrderInvoice(reference, file)
    await logShopAction(admin, 'boutique.facture_ajoutee', { type: 'commande', id: reference })
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Échec de l'envoi." }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  return { success: true }
}

export type UpdateEstimatedDeliveryState = { error?: string; success?: boolean }

export async function updateEstimatedDeliveryAction(
  reference: string,
  estimatedDelivery: string,
): Promise<UpdateEstimatedDeliveryState> {
  try {
    const admin = await requireStaff('commandes')
    await updateEstimatedDelivery(reference, estimatedDelivery, admin.id)
    await logShopAction(admin, 'boutique.livraison_date', { type: 'commande', id: reference }, { info: estimatedDelivery })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')

  return { success: true }
}

export type ReassignOrderState = { error?: string; success?: boolean }

/** Attributes a web order to an advisor by hand, or detaches it (I9). */
export async function reassignOrderAdvisorAction(
  reference: string,
  advisorId: string,
): Promise<ReassignOrderState> {
  if (advisorId !== '' && !/^[0-9a-f-]{36}$/i.test(advisorId)) {
    return { error: 'Conseiller invalide.' }
  }

  try {
    const admin = await requireStaff('commandes')
    await reassignWebOrder(reference, advisorId || null, { id: admin.id, role: 'admin' })
    await logShopAction(admin, 'boutique.commande_conseiller', { type: 'commande', id: reference }, { info: advisorId ? '' : 'Conseiller retiré' })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')
  revalidatePath('/admin-r/remuneration')
  revalidatePath('/conseiller/parrainage')
  revalidatePath('/conseiller/remuneration')
  return { success: true }
}

// ---------- SERIAL NUMBERS ----------

export type SerialState = { error?: string; success?: boolean }

async function orderIdFor(reference: string): Promise<string> {
  const { data } = await createAdminClient()
    .from('orders')
    .select('id')
    .eq('reference', reference)
    .maybeSingle()
  if (!data) throw new Error('Commande introuvable.')
  return data.id
}

/** The serial number, for the history. */
async function serialOf(unitId: string): Promise<string | null> {
  const { data } = await createAdminClient().from('product_units').select('serial_number').eq('id', unitId).maybeSingle()
  return data?.serial_number ?? null
}

function revalidateSerialPaths(reference: string) {
  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')
  revalidatePath('/admin-r/produits', 'layout')
}

/** Sends one machine, by its serial, out on this order. */
export async function assignUnitAction(reference: string, unitId: string): Promise<SerialState> {
  if (!z.uuid().safeParse(unitId).success) return { error: 'Numéro invalide.' }
  try {
    const admin = await requireStaff('commandes')
    await assignUnit(await orderIdFor(reference), unitId)
    await logShopAction(admin, 'boutique.serie_attribuee', { type: 'commande', id: reference }, { info: await serialOf(unitId) })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidateSerialPaths(reference)
  return { success: true }
}

/** Takes a serial off this order and puts the machine back in stock. */
export async function releaseUnitAction(reference: string, unitId: string): Promise<SerialState> {
  if (!z.uuid().safeParse(unitId).success) return { error: 'Numéro invalide.' }
  try {
    const admin = await requireStaff('commandes')
    await releaseUnit(await orderIdFor(reference), unitId)
    await logShopAction(admin, 'boutique.serie_retiree', { type: 'commande', id: reference }, { info: await serialOf(unitId) })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidateSerialPaths(reference)
  return { success: true }
}

// ---------- INVOICE ----------

export type GenerateInvoiceState = { error?: string; number?: string }

/**
 * Issues the order's invoice: takes the next number of the year and
 * freezes everything printed on it. Final — there is one per order.
 */
export async function generateInvoiceAction(
  reference: string,
  discountTTC: number,
): Promise<GenerateInvoiceState> {
  let number: string
  try {
    const admin = await requireStaff('commandes')
    const discount = z.number().min(0).max(1_000_000).parse(discountTTC)
    // Millimes at most, like every amount on the invoice.
    const invoice = await issueInvoice(reference, Math.round(discount * 1000) / 1000, admin.id)
    number = invoice.number
    await logShopAction(admin, 'boutique.facture_emise', { type: 'commande', id: reference }, { info: `Facture N° ${number}` })
  } catch (error) {
    if (error instanceof z.ZodError) return { error: 'Remise invalide.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/compte', 'layout')
  return { number }
}

// ---------- INSTALLATION ----------

export type InstallationState = { error?: string; success?: boolean }

export async function setInstallationAction(
  reference: string,
  input: InstallationInput | null,
): Promise<InstallationState> {
  try {
    const admin = await requireStaff('commandes')
    await setInstallation(reference, input, admin.id)
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }

  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r/remuneration', 'layout')
  revalidatePath('/conseiller/remuneration')
  revalidatePath('/conseiller')
  return { success: true }
}

// ---------- PAYMENTS (précommandes) ----------

export type PaymentState = { error?: string; success?: boolean }

export async function recordPaymentAction(reference: string, input: PaymentInput): Promise<PaymentState> {
  try {
    const admin = await requireStaff('commandes')
    await recordPayment(reference, input, admin.id)
    await logShopAction(admin, 'boutique.versement_enregistre', { type: 'commande', id: reference }, { info: formatPrice(input.amount) })
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r')
  revalidatePath(`/compte/commandes/${reference}`)
  return { success: true }
}

export async function cancelPaymentAction(reference: string, paymentId: string, reason: string): Promise<PaymentState> {
  try {
    const admin = await requireStaff('commandes')
    await cancelPayment(reference, paymentId, reason, admin.id)
    await logShopAction(admin, 'boutique.versement_annule', { type: 'commande', id: reference }, { motif: reason })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r/echeances')
  revalidatePath('/admin-r')
  revalidatePath(`/compte/commandes/${reference}`)
  return { success: true }
}

// ---------- EFFECTS (vente par facilité) ----------

function revalidateEffects(reference: string) {
  revalidatePath(`/admin-r/livraisons/${reference}`)
  revalidatePath('/admin-r/echeances')
  revalidatePath('/admin-r')
  revalidatePath(`/compte/commandes/${reference}`)
}

export async function cashEffectAction(reference: string, effectId: string, paidOn: string): Promise<PaymentState> {
  try {
    const admin = await requireStaff('commandes')
    await cashEffect(reference, effectId, paidOn, admin.id)
    await logShopAction(admin, 'boutique.effet_encaisse', { type: 'commande', id: reference })
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Données invalides.' }
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidateEffects(reference)
  return { success: true }
}

export async function setEffectRejectedAction(reference: string, effectId: string, note: string | null): Promise<PaymentState> {
  try {
    const admin = await requireStaff('commandes')
    await setEffectRejected(reference, effectId, note)
    await logShopAction(admin, note === null ? 'boutique.effet_retabli' : 'boutique.effet_rejete', { type: 'commande', id: reference }, { motif: note })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Une erreur est survenue.' }
  }
  revalidateEffects(reference)
  return { success: true }
}
