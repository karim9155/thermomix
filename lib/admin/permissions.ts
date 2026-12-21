/**
 * Staff roles and per-person access for /admin-r.
 *
 * Pure code, no imports: it runs on the server (lib/admin/guard.ts) and in
 * the browser (access grid, sidebar, hiding write buttons). The browser
 * side is only for comfort — every page, action and route handler checks
 * again on the server through the guards.
 *
 * The model:
 *   - super_admin  → everything. Stored permissions are ignored.
 *   - admin / operator → exactly what `permissions` grants. The role is
 *     only the preset the person started from; the super admin can adjust
 *     each section and switch for them afterwards.
 *
 * Stored in admin_users.permissions (migration 0033) as
 *   { "sections": { "<section>": "none"|"read"|"write" },
 *     "flags":    { "<flag>": true } }
 * and ALWAYS read through normalizePermissions(), so a broken value can
 * only ever give less access, never more.
 *
 * Adding a section: add it to SECTIONS (in sidebar order), SECTION_LABELS,
 * SECTION_HREFS and both PRESETS. It then shows up in the access grid.
 *
 * Avoid enums / namespaces here: the tests run this file through Node's
 * type stripping, which only accepts erasable TypeScript.
 */

// ---------- ROLES & STATUS ----------

export const ROLES = ['super_admin', 'admin', 'operator'] as const
export type StaffRole = (typeof ROLES)[number]

export const ROLE_LABELS: Record<StaffRole, string> = {
  super_admin: 'Super admin',
  admin: 'Admin',
  operator: 'Opérateur',
}

export const STATUSES = ['invite', 'actif', 'suspendu'] as const
export type StaffStatus = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<StaffStatus, string> = {
  invite: 'Invité',
  actif: 'Actif',
  suspendu: 'Suspendu',
}

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export function isStaffStatus(value: unknown): value is StaffStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
}

// ---------- SECTIONS ----------

/** In sidebar order — firstAllowedHref() relies on it. */
export const SECTIONS = [
  'statistiques',
  'commandes',
  'clients',
  'devis',
  'echeances',
  'produits',
  'garanties',
  'reclamations',
  'promos',
  'conseillers',
  'bons_de_commande',
  'ateliers',
  'challenges',
  'remuneration',
  'plan',
] as const
export type Section = (typeof SECTIONS)[number]

export const SECTION_LABELS: Record<Section, string> = {
  statistiques: 'Statistiques',
  commandes: 'Commandes',
  clients: 'Clients',
  devis: 'Devis',
  echeances: 'Échéances',
  produits: 'Produits',
  garanties: 'Garanties',
  reclamations: 'Réclamations',
  promos: 'Codes promo',
  conseillers: 'Conseillers',
  bons_de_commande: 'Bons de commande',
  ateliers: 'Ateliers',
  challenges: 'Challenges',
  remuneration: 'Rémunération',
  plan: 'Plan de carrière (grades)',
}

/** The page each section opens on. */
export const SECTION_HREFS: Record<Section, string> = {
  statistiques: '/admin-r/statistiques',
  commandes: '/admin-r',
  clients: '/admin-r/clientele',
  devis: '/admin-r/devis',
  echeances: '/admin-r/echeances',
  produits: '/admin-r/produits',
  garanties: '/admin-r/garanties',
  reclamations: '/admin-r/reclamations',
  promos: '/admin-r/codes-promo',
  conseillers: '/admin-r/conseillers',
  bons_de_commande: '/admin-r/bons-de-commande',
  ateliers: '/admin-r/ateliers',
  challenges: '/admin-r/challenges',
  remuneration: '/admin-r/remuneration',
  plan: '/admin-r/conseillers/grades',
}

/** Visible only to super admins, never part of the grid. */
export const TEAM_HREF = '/admin-r/equipe'
export const ACCESS_DENIED_HREF = '/admin-r/acces-refuse'

export function isSection(value: unknown): value is Section {
  return typeof value === 'string' && (SECTIONS as readonly string[]).includes(value)
}

// ---------- LEVELS ----------

export const LEVELS = ['none', 'read', 'write'] as const
export type Level = (typeof LEVELS)[number]

export const LEVEL_LABELS: Record<Level, string> = {
  none: 'Aucun accès',
  read: 'Lecture',
  write: 'Écriture',
}

const LEVEL_RANK: Record<Level, number> = { none: 0, read: 1, write: 2 }

export function isLevel(value: unknown): value is Level {
  return typeof value === 'string' && (LEVELS as readonly string[]).includes(value)
}

/** `write` includes `read`; anything includes `none`. */
export function levelAtLeast(granted: Level, required: Level): boolean {
  return LEVEL_RANK[granted] >= LEVEL_RANK[required]
}

// ---------- SWITCHES (risky actions) ----------

/**
 * A switch on its own grants nothing: it only counts together with the
 * right level on the section concerned (see hasFlag()).
 */
export const FLAGS = ['access_links', 'exports', 'hard_delete'] as const
export type Flag = (typeof FLAGS)[number]

export const FLAG_LABELS: Record<Flag, string> = {
  access_links: "Liens d'accès conseillers",
  exports: 'Exports CSV',
  hard_delete: 'Suppression définitive',
}

export const FLAG_DESCRIPTIONS: Record<Flag, string> = {
  access_links:
    'Créer un conseiller, accepter une candidature, renvoyer une invitation, réinitialiser un mot de passe. Nécessite Écriture sur Conseillers.',
  exports: 'Télécharger les exports CSV. Nécessite Lecture sur la section concernée.',
  hard_delete:
    'Supprimer définitivement un produit ou un challenge brouillon. Nécessite Écriture sur la section concernée.',
}

export function isFlag(value: unknown): value is Flag {
  return typeof value === 'string' && (FLAGS as readonly string[]).includes(value)
}

// ---------- PERMISSIONS ----------

export type Permissions = {
  sections: Record<Section, Level>
  flags: Record<Flag, boolean>
}

/** The minimum a check needs to know about a staff member. */
export type StaffAccess = {
  role: StaffRole
  permissions: Permissions
}

export function emptyPermissions(): Permissions {
  const sections = {} as Record<Section, Level>
  for (const section of SECTIONS) sections[section] = 'none'
  const flags = {} as Record<Flag, boolean>
  for (const flag of FLAGS) flags[flag] = false
  return { sections, flags }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ownValue(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined
}

/**
 * Turns whatever is stored into a complete, valid Permissions object.
 * Only known keys are read; a missing or invalid level becomes 'none' and
 * a switch is on only if it is exactly `true`. So a broken value can only
 * ever give LESS access.
 */
export function normalizePermissions(raw: unknown): Permissions {
  const result = emptyPermissions()
  if (!isPlainObject(raw)) return result

  const sections = ownValue(raw, 'sections')
  if (isPlainObject(sections)) {
    for (const section of SECTIONS) {
      const level = ownValue(sections, section)
      if (isLevel(level)) result.sections[section] = level
    }
  }

  const flags = ownValue(raw, 'flags')
  if (isPlainObject(flags)) {
    for (const flag of FLAGS) {
      result.flags[flag] = ownValue(flags, flag) === true
    }
  }

  return result
}

/**
 * What gets written to admin_users.permissions. A super admin's grid is
 * ignored, so it is stored as {} rather than kept around looking
 * meaningful.
 */
export function permissionsForStorage(role: StaffRole, permissions: unknown): Record<string, unknown> {
  if (role === 'super_admin') return {}
  return normalizePermissions(permissions)
}

// ---------- PRESETS ----------

function preset(sections: Partial<Record<Section, Level>>, flags: Partial<Record<Flag, boolean>>): Permissions {
  const result = emptyPermissions()
  Object.assign(result.sections, sections)
  Object.assign(result.flags, flags)
  return result
}

function allSections(level: Level): Record<Section, Level> {
  const sections = {} as Record<Section, Level>
  for (const section of SECTIONS) sections[section] = level
  return sections
}

/** Starting points only — a fresh copy every call, safe to edit. */
export function presetFor(role: Exclude<StaffRole, 'super_admin'>): Permissions {
  if (role === 'admin') {
    // Write everywhere, every switch except permanent deletion.
    return preset(allSections('write'), { access_links: true, exports: true, hard_delete: false })
  }
  // Opérateur: handles orders, can look up what an order needs.
  return preset(
    {
      commandes: 'write',
      clients: 'read',
      produits: 'read',
      conseillers: 'read',
      ateliers: 'read',
      statistiques: 'read',
    },
    {},
  )
}

// ---------- CHECKS ----------

/** Super admin → always true. Otherwise the section's level must be at least `level`. */
export function can(staff: StaffAccess, section: Section, level: Level = 'read'): boolean {
  if (staff.role === 'super_admin') return true
  return levelAtLeast(staff.permissions.sections[section] ?? 'none', level)
}

/** The switch is on AND the section level is enough. Super admin → always true. */
export function hasFlag(staff: StaffAccess, flag: Flag, section: Section, level: Level): boolean {
  if (staff.role === 'super_admin') return true
  return staff.permissions.flags[flag] === true && can(staff, section, level)
}

/** Sections the person can at least read, in sidebar order. */
export function readableSections(staff: StaffAccess): Section[] {
  return SECTIONS.filter((section) => can(staff, section, 'read'))
}

/**
 * The first page this person may open, in sidebar order, or null when
 * they have no section at all (→ the access-denied page).
 */
export function firstAllowedHref(staff: StaffAccess): string | null {
  const [first] = readableSections(staff)
  return first ? SECTION_HREFS[first] : null
}
