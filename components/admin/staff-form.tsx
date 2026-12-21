'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import {
  createStaffAction,
  updateStaffAction,
  type StaffActionState,
} from '@/app/admin-r/(dashboard)/equipe/actions'
import { AccessLinkNotice } from '@/components/admin/access-link-notice'
import {
  FLAGS,
  FLAG_DESCRIPTIONS,
  FLAG_LABELS,
  LEVELS,
  LEVEL_LABELS,
  ROLES,
  ROLE_LABELS,
  SECTIONS,
  SECTION_LABELS,
  normalizePermissions,
  presetFor,
  type Flag,
  type Level,
  type Permissions,
  type Section,
  type StaffRole,
} from '@/lib/admin/permissions'

const initialState: StaffActionState = {}

type Props =
  | {
      mode: 'create'
    }
  | {
      mode: 'edit'
      memberId: string
      initial: { fullName: string; email: string; role: StaffRole; permissions: Permissions }
      /** Editing yourself: name only, the server refuses role/access changes anyway. */
      isSelf: boolean
    }

/**
 * Add or edit a staff member: name, role and the per-section access grid.
 *
 * The role is a starting point: picking Admin or Opérateur loads that
 * preset, and each section and switch can then be adjusted on its own.
 * A super admin has everything, so the grid is hidden for that role.
 *
 * What is shown here is only a convenience: the server normalizes and
 * checks everything again (lib/admin/staff.ts, equipe/actions.ts).
 */
export function StaffForm(props: Props) {
  const action =
    props.mode === 'create' ? createStaffAction : updateStaffAction.bind(null, props.memberId)
  const [state, formAction, pending] = useActionState(action, initialState)

  const startRole: StaffRole = props.mode === 'edit' ? props.initial.role : 'operator'
  const [role, setRole] = useState<StaffRole>(startRole)
  const [permissions, setPermissions] = useState<Permissions>(() =>
    props.mode === 'edit' && props.initial.role !== 'super_admin'
      ? normalizePermissions(props.initial.permissions)
      : presetFor(startRole === 'super_admin' ? 'admin' : startRole),
  )

  const locked = props.mode === 'edit' && props.isSelf

  function changeRole(next: StaffRole) {
    setRole(next)
    if (next !== 'super_admin') setPermissions(presetFor(next))
  }

  function setLevel(section: Section, level: Level) {
    setPermissions((current) => ({ ...current, sections: { ...current.sections, [section]: level } }))
  }

  function setFlag(flag: Flag, on: boolean) {
    setPermissions((current) => ({ ...current, flags: { ...current.flags, [flag]: on } }))
  }

  if (props.mode === 'create' && state.success && state.memberId) {
    return (
      <section className="admin-card">
        <h2>Membre invité</h2>
        {state.access ? <AccessLinkNotice access={state.access} recipient="membre" /> : null}
        <div className="hero-actions advisor-after-create">
          <Link href={`/admin-r/equipe/${state.memberId}`} className="primary-button">
            Voir le membre
          </Link>
          <Link href="/admin-r/equipe" className="outline-button">
            Retour à l&apos;équipe
          </Link>
        </div>
      </section>
    )
  }

  return (
    <form action={formAction} className="admin-card staff-form">
      <div className="form-grid">
        <label>
          Nom complet
          <input
            name="fullName"
            defaultValue={props.mode === 'edit' ? props.initial.fullName : ''}
            required
            minLength={2}
            maxLength={120}
          />
        </label>
        <label>
          Email
          {props.mode === 'create' ? (
            <input type="email" name="email" placeholder="prenom@inocasa.tn" required />
          ) : (
            <input type="email" value={props.initial.email} disabled readOnly />
          )}
        </label>
        <label className="wide">
          Rôle
          <select
            name="role"
            value={role}
            disabled={locked}
            onChange={(event) => changeRole(event.target.value as StaffRole)}
          >
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
          {locked ? <input type="hidden" name="role" value={role} /> : null}
        </label>
      </div>

      {locked ? (
        <p className="admin-muted staff-form-note">
          Vous ne pouvez pas modifier votre propre rôle ni vos propres accès.
        </p>
      ) : null}

      {role === 'super_admin' ? (
        <p className="admin-muted staff-form-note">
          Accès complet à toutes les sections, y compris la gestion de l&apos;équipe.
        </p>
      ) : (
        <fieldset className="staff-access" disabled={locked}>
          <div className="staff-access-heading">
            <h2>Accès par section</h2>
            <button
              type="button"
              className="outline-button"
              onClick={() => setPermissions(presetFor(role === 'admin' ? 'admin' : 'operator'))}
            >
              Rétablir le préréglage {ROLE_LABELS[role]}
            </button>
          </div>
          <p className="admin-muted">
            Le rôle n&apos;est qu&apos;un point de départ : chaque section s&apos;ajuste séparément.
            Écriture inclut Lecture.
          </p>

          <div className="admin-table-scroll">
            <table className="admin-table staff-access-table">
              <thead>
                <tr>
                  <th>Section</th>
                  {LEVELS.map((level) => (
                    <th key={level}>{LEVEL_LABELS[level]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SECTIONS.map((section) => (
                  <tr key={section}>
                    <td>{SECTION_LABELS[section]}</td>
                    {LEVELS.map((level) => (
                      <td key={level}>
                        <input
                          type="radio"
                          aria-label={`${SECTION_LABELS[section]} : ${LEVEL_LABELS[level]}`}
                          name={`level-${section}`}
                          checked={permissions.sections[section] === level}
                          onChange={() => setLevel(section, level)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2>Actions sensibles</h2>
          <p className="admin-muted">
            Un interrupteur seul ne donne rien : il faut aussi le niveau requis sur la section
            concernée.
          </p>
          <div className="staff-flags">
            {FLAGS.map((flag) => (
              <label key={flag} className="staff-flag">
                <input
                  type="checkbox"
                  checked={permissions.flags[flag]}
                  onChange={(event) => setFlag(flag, event.target.checked)}
                />
                <span>
                  <strong>{FLAG_LABELS[flag]}</strong>
                  <small>{FLAG_DESCRIPTIONS[flag]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <input type="hidden" name="permissions" value={JSON.stringify(permissions)} />

      {state.error ? <p className="form-error advisor-form-error">{state.error}</p> : null}

      <div className="admin-form-actions advisor-form-actions">
        {props.mode === 'create' ? (
          <small className="admin-muted">
            Une invitation est envoyée par email ; la personne choisit son mot de passe.
          </small>
        ) : state.success ? (
          <p className="admin-saved-message">Modifications enregistrées.</p>
        ) : (
          <span />
        )}
        <button type="submit" className="primary-button" disabled={pending}>
          {pending
            ? 'Enregistrement…'
            : props.mode === 'create'
              ? 'Inviter le membre'
              : 'Enregistrer'}
        </button>
      </div>
    </form>
  )
}
