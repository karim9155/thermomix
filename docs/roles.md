# Roles and access in the INOCASA dashboard

Who can sign in where, and how staff access to the dashboard (`/admin-r`) is controlled.

---

## 1. Three kinds of accounts, three separate areas

Everyone who signs in has a Supabase Auth account (`auth.users`). What they may open depends on which **membership table** has a row for them:

| Area | Who it's for | Needs | Guard |
|---|---|---|---|
| `/admin-r` | Staff (dashboard) | a session **and** an `admin_users` row | `lib/admin/guard.ts` |
| `/conseiller` | Advisors | a session **and** an `advisors` row | `lib/conseiller/guard.ts` |
| `/compte` | Customers | a session only | `lib/compte/guard.ts` |

The areas are kept apart on purpose:

- An `admin_users` row gives no access to `/conseiller`, and an `advisors` row gives none to `/admin-r`.
- **Staff and advisors never share a login.** An advisor's email can't be invited to the team, a staff email can't become an advisor, and no advisor invitation or reset link is ever minted for a login that is on the team. So whoever manages one kind of account can't hand out sign-in links for the other.
- A **customer** account can be invited onto the team. It is linked, not duplicated, and signing in with the customer's existing password activates it.

### Layers of protection

```
Request
  │
  ├─ proxy.ts            → quick check: is there a session? (reads the cookie only)
  │
  ├─ layout              → display only (sidebar). NOT a security check
  │
  └─ each page / action  → the real check: requireStaffPage(), requireStaff(), requireFlag()...
```

`proxy.ts` and the layouts are **never** the security boundary. Every page, `generateMetadata`, server action and route handler checks access itself: a layout is not re-run on every client navigation.

---

## 2. Staff roles

Stored in `admin_users.role`:

| Role | Label | What it can do |
|---|---|---|
| `super_admin` | Super admin | **Everything.** Its stored permissions are ignored (kept as `{}`). Only role that manages the team (`/admin-r/equipe`). |
| `admin` | Admin | Whatever its grid grants. Starts from the "Admin" preset. |
| `operator` | Opérateur | Whatever its grid grants. Starts from the "Opérateur" preset. |

**Admin and Opérateur are only starting points.** Once someone is created, the super admin can adjust each section and switch for them individually.

### Account status

`admin_users.status`:

- `invite`: invited, hasn't chosen a password yet. Every dashboard page sends them to `/admin-r/mot-de-passe`.
- `actif`: normal access.
- `suspendu`: refused everywhere, with the same message as a wrong password at login.

`admin_users.activated_at` records when they activated. Reactivating a suspended member puts them back to `actif` if it is set, to `invite` if they never activated.

---

## 3. The permission model

`lib/admin/permissions.ts`: pure code (no imports) used on the server (guards) and in the browser (sidebar, access grid, hiding buttons).

### Sections, each with a level: `none` / `read` / `write`

In sidebar order (`firstAllowedHref()` relies on it):

| Section | Pages |
|---|---|
| `statistiques` | `/admin-r/statistiques` |
| `commandes` | `/admin-r`, `/admin-r/livraisons/*`, `/admin-r/nouvelle-commande`, shop sales (`/admin-r/clientele/nouvelle-vente`) |
| `clients` | `/admin-r/clientele`, `/admin-r/clientele/[id]` |
| `devis` | `/admin-r/devis/*` |
| `echeances` | `/admin-r/echeances` |
| `produits` | `/admin-r/produits/*` |
| `garanties` | `/admin-r/garanties` |
| `reclamations` | `/admin-r/reclamations/*` |
| `promos` | `/admin-r/codes-promo` |
| `conseillers` | `/admin-r/conseillers/*` (activité, candidatures, réseau, promotions, journal) |
| `bons_de_commande` | `/admin-r/bons-de-commande/*` |
| `ateliers` | `/admin-r/ateliers/*` |
| `challenges` | `/admin-r/challenges/*` |
| `remuneration` | `/admin-r/remuneration/*` |
| `plan` | `/admin-r/conseillers/grades` (editing grades; promoting an advisor is `conseillers`) |

`write` includes `read`.

### Three switches for risky actions

| Switch | Lets them | Only counts with |
|---|---|---|
| `access_links` | Create an advisor, accept an application, resend an advisor invitation, send an advisor password reset | `write` on Conseillers |
| `exports` | Download the CSV exports (statistiques, rémunération) | `read` on that section |
| `hard_delete` | Permanently delete a product or a draft challenge | `write` on that section |

A switch **on its own grants nothing**. It only works together with the right level on its section (`hasFlag()`).

### Presets

| | Admin | Opérateur |
|---|---|---|
| Sections | `write` on all | `commandes: write`; `statistiques`, `clients`, `produits`, `conseillers`, `ateliers`: `read`; rest `none` |
| Switches | all on **except** `hard_delete` | all off |

### How it's stored

`admin_users.permissions` (jsonb):

```json
{
  "sections": { "commandes": "write", "produits": "read" },
  "flags": { "exports": true }
}
```

It always goes through `normalizePermissions()` before use: unknown keys are dropped, and missing or invalid values become `none` / `false`. **A broken value can only ever give less access, never more.**

### The core checks

```ts
can(staff, section, level)            // super admin → always true
hasFlag(staff, flag, section, level)  // switch AND section level
firstAllowedHref(staff)               // first page they may open (sidebar order), or null
```

---

## 4. Guards

`lib/admin/guard.ts`. The caller's own `admin_users` row is read **fresh on every request** (cached for the length of one request only), so a permission change, suspension or removal applies on their very next click. A failed lookup counts as "not staff".

**Pages** (redirect when refused):

| Guard | Use |
|---|---|
| `requireAdminPage()` | any active staff member |
| `requireStaffPage(section, level = 'read')` | a section page (also in its `generateMetadata`) |
| `requireFlagPage(flag, section, level)` | a page that needs a switch (`conseillers/nouveau`) |
| `requireSuperAdminPage()` | team pages |

Refused → the first section they **can** open, or `/admin-r/acces-refuse` if none (this never loops: landing pages only require `read`). Signed out, not staff or suspended → `/admin-r/login`. Still invited → `/admin-r/mot-de-passe`.

**Server actions and route handlers** (throw; route handlers answer 403):

| Guard | Use |
|---|---|
| `requireAdmin()` | any active staff member |
| `requireStaff(section, level = 'write')` | a normal action |
| `requireFlag(flag, section, level)` | a risky action |
| `requireSuperAdmin()` | super admin only |
| `requireRecentSuperAdmin()` | every team change (see below) |

Call the guard as the first thing **inside** the action's `try`, so a refusal comes back as a readable French message.

**UI** (comfort only, the server guard is what enforces it):

- The sidebar (`components/admin/admin-shell.tsx`) lists only sections the person can read.
- "Nouveau…" links and switch-gated buttons are hidden with `can()` / `hasFlag()`.
- Detail pages wrap their controls in `<WriteArea allowed={can(staff, section, 'write')}>` (`components/admin/write-area.tsx`): without write access everything stays visible but every button and field is disabled.

---

## 5. Managing the team (`/admin-r/equipe`)

Super admins only. Every team action also requires the super admin to have **signed in within the last 30 minutes** (from the access token's `amr` claim, which token refreshes don't move). Otherwise the pages show a "Se reconnecter" banner.

- **Add a member**: name, email, role, access grid. They receive an **email invitation** (the one-time link is also shown, for when email isn't configured) and choose their own password through `/admin-r/activation` → `/admin-r/mot-de-passe`. The token is only verified when they press "Continuer", so mail scanners can't burn it.
- **Edit**: name, role, access grid section by section.
- **Suspend / reactivate**, **resend invitation**, **send password reset**.
- **Remove**: deletes the `admin_users` row only. The login stays (it may also be a customer's), and they can be invited again later.

Safety rules:

- You can't change your own role or access, or suspend, reset or remove yourself.
- A **database trigger** (`admin_users_keep_a_super_admin`, migration `0033`) refuses any change that would leave **no active super admin**, wherever it comes from (app, SQL editor, deleting the auth user).
- Writes to `admin_users` go through the service-role key only. A signed-in user can read their own row and nothing else (RLS).

Every team change is written to `activity_log` with `actor_role = 'admin'` and the actor's exact role in `details.staff_role`: `staff.cree`, `staff.invitation_envoyee`, `staff.acces_modifie` (with `avant` / `apres`), `staff.nom_modifie`, `staff.suspendu`, `staff.reactive`, `staff.reinitialisation_envoyee`, `staff.retire`, plus `staff.mot_de_passe_defini` and `staff.active` from the member themselves.

---

## 6. Adding something new: checklist

- **New admin page**: `await requireStaffPage('<section>')` at the top, and in its `generateMetadata` if it loads data. Pass `'write'` for create pages.
- **New server action**: `requireStaff('<section>')` (defaults to `write`), or `requireFlag(...)` if it's risky (deleting for good, exporting, minting sign-in links). First line inside the `try`.
- **New route handler**: `requireStaff('<section>', 'read')` or `requireFlag(...)`, answering 403 on refusal.
- **New section**: add it to `SECTIONS` (sidebar order), `SECTION_LABELS`, `SECTION_HREFS`, the presets in `presetFor()`, and the `NAV` list in `admin-shell.tsx`. It then appears in the Équipe access grid automatically. Guard its landing page with `read`.
- **Write controls**: hide or wrap them (`can()`, `WriteArea`), but **still** guard the action on the server.
- **Activity log**: use `staffActor(staff)` and put `staffRole` in the entry's details when it matters.

Tests for the model: `npm test` (Node's built-in runner, `lib/**/*.test.ts`).

---

## Key files

| File | What |
|---|---|
| `lib/admin/permissions.ts` | Roles, sections, levels, switches, presets, `can()` / `hasFlag()` |
| `lib/admin/permissions.test.ts` | Tests for the model |
| `lib/admin/guard.ts` | `getStaff()`, all `require*` guards, recent sign-in check, `staffActor()` |
| `lib/admin/staff.ts` | Team data layer (invite, edit, suspend, reset, remove, activate) |
| `lib/admin/staff-email.ts` | Invitation and reset emails |
| `app/admin-r/(dashboard)/equipe/` | Team pages and actions |
| `app/admin-r/activation/`, `app/admin-r/mot-de-passe/` | Accepting an invitation, choosing a password |
| `app/admin-r/(dashboard)/acces-refuse/` | For an active member with no section |
| `components/admin/staff-form.tsx` | The access grid |
| `components/admin/staff-account-controls.tsx` | Suspend, reset, resend, remove |
| `components/admin/admin-shell.tsx` | Sidebar filtered by access |
| `components/admin/write-area.tsx` | Read-only view of a detail page |
| `proxy.ts` | First-pass session check per area |
| `lib/conseiller/accounts.ts` | Refuses staff logins as advisors |
| `supabase/migrations/0033_staff_roles.sql` | Columns, constraints, "keep a super admin" trigger |
| `supabase/migrations/0034_staff_activated_at.sql` | `activated_at` |
