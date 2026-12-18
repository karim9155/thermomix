import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { logActivity } from '@/lib/conseiller/activity'
import { reconcileInstallationPay } from '@/lib/conseiller/remuneration'

// Who installed an order's machine, and what it pays them (migration
// 0028). The pay itself is written to the remuneration ledger by the
// database (reconcile_installation_pay), from what is recorded here.

export const installationSchema = z.object({
  installerId: z.uuid('Choisissez le conseiller installateur.'),
  fee: z.number().positive('Le montant doit être positif.').max(100_000),
  installedOn: z.iso.date('Date invalide.'),
})

export type InstallationInput = z.input<typeof installationSchema>

/**
 * Records (or, with null, removes) the installation of an order, then
 * brings the installer's pay in line: a new installer, amount or removal
 * adds the correcting lines to the ledger.
 */
export async function setInstallation(
  reference: string,
  input: InstallationInput | null,
  adminUserId: string,
): Promise<void> {
  const installation = input ? installationSchema.parse(input) : null
  const supabase = createAdminClient()

  const { data: order, error } = await supabase
    .from('orders')
    .select('id, delivery_status, sale_status, installer_id')
    .eq('reference', reference)
    .maybeSingle()
  if (error || !order) throw new Error('Commande introuvable.')
  if (installation && (order.delivery_status === 'annulee' || order.sale_status === 'annule')) {
    throw new Error('Commande annulée : pas d’installation à enregistrer.')
  }

  if (installation) {
    const { data: advisor } = await supabase
      .from('advisors')
      .select('user_id')
      .eq('user_id', installation.installerId)
      .maybeSingle()
    if (!advisor) throw new Error('Conseiller introuvable.')
  }

  const { error: updateError } = await supabase
    .from('orders')
    .update({
      installer_id: installation?.installerId ?? null,
      installation_fee: installation?.fee ?? null,
      installed_on: installation?.installedOn ?? null,
    })
    .eq('id', order.id)
  if (updateError) throw new Error(`Impossible d’enregistrer l’installation : ${updateError.message}`)

  await reconcileInstallationPay(order.id, adminUserId)

  await logActivity({
    actorId: adminUserId,
    actorRole: 'admin',
    advisorId: installation?.installerId ?? order.installer_id ?? null,
    action: installation ? 'installation.enregistree' : 'installation.retiree',
    entityType: 'order',
    entityId: order.id,
    details: installation
      ? { reference, montant: installation.fee, date: installation.installedOn }
      : { reference },
  })
}
