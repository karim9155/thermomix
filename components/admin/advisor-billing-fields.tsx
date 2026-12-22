import type { AdvisorBilling } from '@/lib/conseiller/format'

/**
 * Patente, tax and bank inputs for the edit form. All optional, and not
 * asked for at creation: an advisor can join before having a patente or a
 * RIB. Must be rendered inside a `.form-grid`.
 */
export function AdvisorBillingFields({ values }: { values: AdvisorBilling }) {
  return (
    <>
      <label className="wide">
        Patente (au nom de)
        <input
          name="patente"
          defaultValue={values.patente ?? ''}
          maxLength={120}
          placeholder="Société ou personne, facultatif"
        />
      </label>
      <label>
        Matricule fiscal (MF)
        <input
          name="mf"
          defaultValue={values.mf ?? ''}
          maxLength={20}
          placeholder="Ex. 1922072D/B/M/000"
        />
      </label>
      <label>
        R.N.E
        <input name="rne" defaultValue={values.rne ?? ''} maxLength={20} placeholder="Ex. 1922072D" />
      </label>
      <label>
        RIB
        {/* No maxLength: a RIB pasted with spaces is longer than 20
            characters, and the server strips them (ribField). */}
        <input
          name="rib"
          defaultValue={values.rib ?? ''}
          inputMode="numeric"
          autoComplete="off"
          placeholder="20 chiffres"
          title="20 chiffres"
        />
      </label>
      <label>
        Banque
        <input name="banque" defaultValue={values.banque ?? ''} maxLength={80} placeholder="Ex. BIAT" />
      </label>
    </>
  )
}
