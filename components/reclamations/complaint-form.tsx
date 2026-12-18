'use client'

import { useState, useTransition } from 'react'
import { Send } from 'lucide-react'
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_CATEGORY_LABELS,
  type ComplaintCategory,
  type ComplaintOrderOption,
} from '@/lib/reclamations/format'

type Input = {
  orderReference: string
  unitId: string
  category: ComplaintCategory
  subject: string
  message: string
  telephone: string
}

const dateFormatter = new Intl.DateTimeFormat('fr-TN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Tunis' })

/**
 * Filing a complaint: the order (and machine) it is about, its type, a
 * subject and the description. Shared by the client's account and the
 * advisor's space; `submit` is that area's server action, which redirects
 * to the new complaint on success.
 */
export function ComplaintForm({
  options,
  orderRequired,
  defaultOrder = '',
  submit,
  className = 'form-grid',
}: {
  options: ComplaintOrderOption[]
  /** Advisors file about one of their sales; clients may file without one. */
  orderRequired: boolean
  defaultOrder?: string
  submit: (input: Input) => Promise<{ error?: string } | void>
  className?: string
}) {
  const [orderReference, setOrderReference] = useState(
    options.some((option) => option.reference === defaultOrder) ? defaultOrder : '',
  )
  const [unitId, setUnitId] = useState('')
  const [category, setCategory] = useState<ComplaintCategory>('panne')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [telephone, setTelephone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const units = options.find((option) => option.reference === orderReference)?.units ?? []

  function send(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await submit({ orderReference, unitId, category, subject, message, telephone })
      if (result?.error) setError(result.error)
    })
  }

  return (
    <form className={`${className} complaint-form`} onSubmit={send}>
      <label className="wide">
        {orderRequired ? 'Vente concernée' : 'Commande concernée (facultatif)'}
        <select
          required={orderRequired}
          value={orderReference}
          onChange={(event) => {
            setOrderReference(event.target.value)
            setUnitId('')
          }}
        >
          <option value="">{orderRequired ? 'Choisir…' : 'Aucune commande en particulier'}</option>
          {options.map((option) => (
            <option key={option.reference} value={option.reference}>
              {option.reference} · {dateFormatter.format(new Date(option.createdAt))}
              {orderRequired && option.clientName ? ` · ${option.clientName}` : ''}
            </option>
          ))}
        </select>
      </label>
      {units.length > 0 ? (
        <label className="wide">
          Appareil concerné (facultatif)
          <select value={unitId} onChange={(event) => setUnitId(event.target.value)}>
            <option value="">Aucun en particulier</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.productName} · N° {unit.serialNumber}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="wide">
        Type de réclamation
        <select value={category} onChange={(event) => setCategory(event.target.value as ComplaintCategory)}>
          {COMPLAINT_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {COMPLAINT_CATEGORY_LABELS[item]}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Objet
        <input required minLength={3} maxLength={150} value={subject} onChange={(event) => setSubject(event.target.value)} />
      </label>
      <label className="wide">
        Description
        <textarea
          required
          minLength={10}
          maxLength={4000}
          rows={6}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Que s’est-il passé ? Depuis quand ? Un message d’erreur s’affiche-t-il ?"
        />
      </label>
      {!orderRequired && !orderReference ? (
        <label className="wide">
          Téléphone pour vous rappeler (facultatif)
          <input type="tel" maxLength={30} value={telephone} onChange={(event) => setTelephone(event.target.value)} />
        </label>
      ) : null}
      {error ? <p className="field-error wide">{error}</p> : null}
      <div className="wide">
        <button type="submit" className="primary-button" disabled={pending}>
          <Send size={15} /> {pending ? 'Envoi…' : 'Envoyer la réclamation'}
        </button>
      </div>
    </form>
  )
}
