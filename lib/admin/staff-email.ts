import 'server-only'
import { FROM, esc, getResend, shell } from '@/lib/email'

export type StaffEmailKind = 'invitation' | 'reinitialisation'

const SUBJECTS: Record<StaffEmailKind, string> = {
  invitation: "Votre accès à l'administration INOCASA",
  reinitialisation: 'Réinitialisez votre mot de passe — administration INOCASA',
}

function renderHtml(kind: StaffEmailKind, name: string, link: string): string {
  const intro =
    kind === 'invitation'
      ? "Vous avez été invité à rejoindre l'équipe d'administration INOCASA. Cliquez sur le bouton ci-dessous pour choisir votre mot de passe."
      : 'Un lien de réinitialisation de votre mot de passe a été demandé. Cliquez sur le bouton ci-dessous pour en choisir un nouveau.'

  return shell(`
    <h1 style="font-size:22px;margin:0 0 16px">Bonjour ${esc(name)},</h1>
    <p style="font-size:14px;line-height:1.6">${intro}</p>
    <p style="margin:28px 0">
      <a href="${esc(link)}" style="background:#00a758;color:#fff;padding:13px 22px;border-radius:999px;text-decoration:none;font-weight:bold;font-size:14px">
        ${kind === 'invitation' ? 'Activer mon accès' : 'Choisir un nouveau mot de passe'}
      </a>
    </p>
    <p style="font-size:12px;color:#6b7280;line-height:1.6">
      Ce lien est personnel et ne fonctionne qu'une seule fois. S'il a expiré,
      demandez-en un nouveau à un super admin.
    </p>`)
}

/**
 * Sends a staff invitation or password-reset link. Returns whether it was
 * actually sent. Without RESEND_API_KEY (local development) nothing goes
 * out and the link is logged; the Équipe panel shows it either way.
 */
export async function sendStaffAccessEmail(input: {
  kind: StaffEmailKind
  to: string
  name: string
  link: string
}): Promise<boolean> {
  const resend = getResend()

  if (!resend) {
    console.log(`[email] RESEND_API_KEY absente — lien équipe (${input.kind}) : ${input.link}`)
    return false
  }

  try {
    const { error } = await resend.emails.send({
      from: FROM,
      to: input.to,
      subject: SUBJECTS[input.kind],
      html: renderHtml(input.kind, input.name, input.link),
    })
    if (error) {
      console.error(`[email] Email équipe refusé (${input.kind}):`, error)
      return false
    }
    return true
  } catch (error) {
    console.error(`[email] Email équipe échoué (${input.kind}):`, error)
    return false
  }
}
