// Client-safe types and labels for complaints (migration 0032).

export const COMPLAINT_CATEGORIES = ['panne', 'produit', 'livraison', 'facturation', 'service', 'autre'] as const
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number]

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  panne: 'Panne d’un appareil',
  produit: 'Produit défectueux ou incomplet',
  livraison: 'Livraison',
  facturation: 'Facturation ou paiement',
  service: 'Accueil et service',
  autre: 'Autre',
}

export const COMPLAINT_STATUSES = ['nouvelle', 'en_cours', 'resolue', 'rejetee'] as const
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number]

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  nouvelle: 'Nouvelle',
  en_cours: 'En cours',
  resolue: 'Résolue',
  rejetee: 'Non retenue',
}

export type ComplaintFiler = 'client' | 'conseiller' | 'admin'

export const COMPLAINT_FILER_LABELS: Record<ComplaintFiler, string> = {
  client: 'Client',
  conseiller: 'Conseiller',
  admin: 'Administration',
}

export function complaintNumber(seq: number): string {
  return `REC-${String(seq).padStart(5, '0')}`
}

export type ComplaintSummary = {
  id: string
  number: string
  filedBy: ComplaintFiler
  clientName: string
  telephone: string | null
  category: ComplaintCategory
  subject: string
  status: ComplaintStatus
  createdAt: string
  updatedAt: string
  orderReference: string | null
  serialNumber: string | null
  advisorName: string | null
}

export type ComplaintMessage = {
  id: string
  authorKind: ComplaintFiler
  authorName: string
  body: string
  internal: boolean
  createdAt: string
}

export type ComplaintDetail = ComplaintSummary & {
  messages: ComplaintMessage[]
  /** The machine concerned, to open an after-sales case on it. */
  unitId: string | null
  /** The machine's warranty, when a serial is attached. */
  warranty: { months: number; endsOn: string; status: 'active' | 'bientot' | 'expiree' } | null
}

/** What a filer can attach a complaint to: their orders and the machines on them. */
export type ComplaintOrderOption = {
  reference: string
  createdAt: string
  clientName: string
  units: { id: string; serialNumber: string; productName: string }[]
}
