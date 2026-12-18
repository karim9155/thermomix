'use client'

import { useState, useTransition } from 'react'
import { Send } from 'lucide-react'
import { COMPLAINT_FILER_LABELS, type ComplaintMessage } from '@/lib/reclamations/format'

const dateTime = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Tunis',
})

/**
 * The messages of a complaint, oldest first, and the reply box. For the
 * admin (`canNote`), a reply can be an internal note, shown only to the
 * team and marked as such.
 */
export function ComplaintThread({
  messages,
  viewerKind,
  reply,
  canNote = false,
}: {
  messages: ComplaintMessage[]
  viewerKind: 'client' | 'conseiller' | 'admin'
  reply: (body: string, internal: boolean) => Promise<{ error?: string }>
  canNote?: boolean
}) {
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function send(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await reply(body, internal)
      if (result.error) setError(result.error)
      else {
        setBody('')
        setInternal(false)
      }
    })
  }

  return (
    <div className="complaint-thread">
      <ol>
        {messages.map((message) => (
          <li
            key={message.id}
            className={[
              'complaint-message',
              message.authorKind === viewerKind ? 'mine' : '',
              message.internal ? 'internal' : '',
            ].join(' ')}
          >
            <div className="complaint-message-head">
              <strong>{message.authorName}</strong>
              <span>
                {viewerKind === 'admin' ? `${COMPLAINT_FILER_LABELS[message.authorKind]} · ` : ''}
                {dateTime.format(new Date(message.createdAt))}
                {message.internal ? ' · Note interne' : ''}
              </span>
            </div>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
      <form className="complaint-reply" onSubmit={send}>
        <textarea
          required
          rows={3}
          maxLength={4000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={internal ? 'Note pour l’équipe (non visible du client)…' : 'Votre message…'}
        />
        <div className="complaint-reply-actions">
          {canNote ? (
            <label className="admin-checkbox">
              <input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} />
              Note interne
            </label>
          ) : (
            <span />
          )}
          <button type="submit" className="primary-button" disabled={pending || !body.trim()}>
            <Send size={15} /> {pending ? 'Envoi…' : internal ? 'Ajouter la note' : 'Envoyer'}
          </button>
        </div>
        {error ? <p className="field-error">{error}</p> : null}
      </form>
    </div>
  )
}
