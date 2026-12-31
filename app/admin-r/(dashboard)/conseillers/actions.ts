'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireFlag, requireStaff } from '@/lib/admin/guard'
import {
  acceptApplication,
  changeAdvisorGrade,
  changeAdvisorSponsor,
  createAdvisorAccount,
  refuseApplication,
  resendInvitation,
  sendPasswordReset,
  setAdvisorSuspended,
  updateAdvisorIdentity,
  type AccessLinkResult,
} from '@/lib/conseiller/accounts'
import {
  cinField,
  createAdvisorSchema,
  matriculeField,
  updateAdvisorSchema,
} from '@/lib/conseiller/format'
import { closeEarningProgram } from '@/lib/conseiller/earning-programs'
import { confirmDemotion, confirmPromotion } from '@/lib/conseiller/promotions'
import { regenerateAffiliateCode, setAffiliateCodeActive } from '@/lib/conseiller/affiliation'

export type ActionState = { error?: string; success?: boolean }

/** Returned when an action produced a one-time access link for the admin. */
export type AccessActionState = ActionState & {
  access?: AccessLinkResult
  advisorId?: string
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Une erreur est survenue.'
}

function revalidateAdvisor(advisorId?: string) {
  revalidatePath('/admin-r/conseillers')
  revalidatePath('/admin-r/conseillers/reseau')
  if (advisorId) revalidatePath(`/admin-r/conseillers/${advisorId}`)
}

const adminActor = async () => {
  const admin = await requireStaff('conseillers')
  return { id: admin.id, role: 'admin' as const }
}

// Anything that mints a sign-in link for an advisor (new account,
// accepted application, re-sent invitation, password reset) also needs
// the access_links switch.
const accessLinkActor = async () => {
  const admin = await requireFlag('access_links', 'conseillers', 'write')
  return { id: admin.id, role: 'admin' as const }
}

const reasonSchema = z.string().trim().min(3, 'Indiquez un motif (3 caractères minimum).').max(500)

// ---------- CREATE ----------

export async function createAdvisorAction(
  _prevState: AccessActionState,
  formData: FormData,
): Promise<AccessActionState> {
  const parsed = createAdvisorSchema.safeParse({
    prenom: formData.get('prenom'),
    nom: formData.get('nom'),
    email: formData.get('email'),
    telephone: formData.get('telephone'),
    matricule: formData.get('matricule'),
    cin: formData.get('cin'),
    adresse: formData.get('adresse'),
    ville: formData.get('ville'),
    codePostal: formData.get('codePostal'),
    region: formData.get('region'),
    gradeId: formData.get('gradeId'),
    sponsorId: formData.get('sponsorId') ?? '',
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Le formulaire contient des erreurs.' }
  }

  try {
    const actor = await accessLinkActor()
    const { advisorId, ...access } = await createAdvisorAccount(
      { ...parsed.data, sponsorId: parsed.data.sponsorId || null },
      actor,
    )
    revalidateAdvisor(advisorId)
    return { success: true, advisorId, access }
  } catch (error) {
    return { error: message(error) }
  }
}

// ---------- ACCOUNT ----------

export async function resendInvitationAction(advisorId: string): Promise<AccessActionState> {
  try {
    const access = await resendInvitation(advisorId, await accessLinkActor())
    revalidateAdvisor(advisorId)
    return { success: true, access }
  } catch (error) {
    return { error: message(error) }
  }
}

export async function sendPasswordResetAction(advisorId: string): Promise<AccessActionState> {
  try {
    const access = await sendPasswordReset(advisorId, await accessLinkActor())
    revalidateAdvisor(advisorId)
    return { success: true, access }
  } catch (error) {
    return { error: message(error) }
  }
}

export async function setSuspendedAction(
  advisorId: string,
  suspended: boolean,
): Promise<ActionState> {
  try {
    await setAdvisorSuspended(advisorId, suspended, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  return { success: true }
}

export async function updateAdvisorAction(
  advisorId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = updateAdvisorSchema.safeParse({
    prenom: formData.get('prenom'),
    nom: formData.get('nom'),
    telephone: formData.get('telephone'),
    cin: formData.get('cin') ?? '',
    adresse: formData.get('adresse') ?? '',
    ville: formData.get('ville') ?? '',
    codePostal: formData.get('codePostal') ?? '',
    patente: formData.get('patente') ?? '',
    mf: formData.get('mf') ?? '',
    rne: formData.get('rne') ?? '',
    rib: formData.get('rib') ?? '',
    banque: formData.get('banque') ?? '',
    region: formData.get('region'),
  })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Le formulaire contient des erreurs.' }
  }

  try {
    await updateAdvisorIdentity(advisorId, parsed.data, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  return { success: true }
}

export async function changeGradeAction(
  advisorId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({ gradeId: z.uuid('Veuillez choisir un grade.'), reason: reasonSchema })
    .safeParse({ gradeId: formData.get('gradeId'), reason: formData.get('reason') })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Données invalides.' }
  }

  try {
    await changeAdvisorGrade(advisorId, parsed.data.gradeId, parsed.data.reason, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  return { success: true }
}

export async function closeEarningProgramAction(
  advisorId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({
      outcome: z.enum(['gagne', 'achat', 'abandon'], { message: 'Choisissez une issue.' }),
      reference: z.string().trim().max(40, 'Référence trop longue.'),
    })
    .safeParse({ outcome: formData.get('outcome'), reference: formData.get('reference') ?? '' })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Données invalides.' }
  }

  const { outcome, reference } = parsed.data
  try {
    await closeEarningProgram(advisorId, outcome, reference || null, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  revalidatePath('/admin-r/conseillers/earning-program')
  revalidatePath('/admin-r/remuneration', 'layout')
  return { success: true }
}

function revalidatePromotion(advisorId: string) {
  revalidateAdvisor(advisorId)
  revalidatePath('/admin-r/conseillers/promotions')
  revalidatePath('/admin-r/remuneration', 'layout')
}

export async function confirmPromotionAction(
  advisorId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .iso.date("Indiquez la date de la lettre d'intention signée.")
    .nullable()
    .safeParse(formData.get('letterSignedOn'))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Données invalides.' }

  try {
    await confirmPromotion(advisorId, parsed.data, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePromotion(advisorId)
  return { success: true }
}

export async function confirmDemotionAction(advisorId: string): Promise<ActionState> {
  try {
    await confirmDemotion(advisorId, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePromotion(advisorId)
  return { success: true }
}

export async function changeSponsorAction(
  advisorId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = z
    .object({ sponsorId: z.uuid().or(z.literal('')), reason: reasonSchema })
    .safeParse({ sponsorId: formData.get('sponsorId') ?? '', reason: formData.get('reason') })

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Données invalides.' }
  }

  try {
    await changeAdvisorSponsor(
      advisorId,
      parsed.data.sponsorId || null,
      parsed.data.reason,
      await adminActor(),
    )
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  return { success: true }
}

// ---------- APPLICATIONS ----------

export async function acceptApplicationAction(
  applicationId: string,
  _prevState: AccessActionState,
  formData: FormData,
): Promise<AccessActionState> {
  const gradeId = z.uuid().safeParse(formData.get('gradeId'))
  if (!gradeId.success) {
    return { error: 'Veuillez choisir un grade.' }
  }

  const matricule = matriculeField.safeParse(formData.get('matricule'))
  if (!matricule.success) {
    return { error: matricule.error.issues[0]?.message ?? 'Matricule invalide.' }
  }

  const cin = cinField.safeParse(formData.get('cin'))
  if (!cin.success) {
    return { error: cin.error.issues[0]?.message ?? 'Numéro de CIN invalide.' }
  }

  try {
    const { advisorId, ...access } = await acceptApplication(
      applicationId,
      gradeId.data,
      matricule.data,
      cin.data,
      await accessLinkActor(),
    )
    revalidatePath('/admin-r/conseillers/candidatures')
    revalidateAdvisor(advisorId)
    return { success: true, advisorId, access }
  } catch (error) {
    return { error: message(error) }
  }
}

export async function refuseApplicationAction(
  applicationId: string,
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const reason = reasonSchema.safeParse(formData.get('reason'))
  if (!reason.success) {
    return { error: reason.error.issues[0]?.message ?? 'Motif invalide.' }
  }

  try {
    await refuseApplication(applicationId, reason.data, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidatePath('/admin-r/conseillers/candidatures')
  return { success: true }
}

// ---------- AFFILIATE CODE (I10) ----------

export async function regenerateCodeAction(advisorId: string): Promise<ActionState> {
  try {
    await regenerateAffiliateCode(advisorId, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  revalidatePath('/conseiller/parrainage')
  return { success: true }
}

export async function setCodeActiveAction(advisorId: string, active: boolean): Promise<ActionState> {
  try {
    await setAffiliateCodeActive(advisorId, active, await adminActor())
  } catch (error) {
    return { error: message(error) }
  }
  revalidateAdvisor(advisorId)
  revalidatePath('/conseiller/parrainage')
  return { success: true }
}
