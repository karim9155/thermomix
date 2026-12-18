'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Search, UserPlus } from 'lucide-react'

export type PickerClient = {
  id: string
  name: string
  telephone: string
  ville: string
  advisorName: string | null
  orderCount: number
  /** Name, phones and emails, lowercased, for the search box. */
  search: string
}

const SALE = '/admin-r/clientele/nouvelle-vente'
const SHOWN = 50

/**
 * Who a new order is for: search an existing client by name, phone or
 * email, or start one for a new client, whose details are entered with
 * the order and who joins the client list when it is saved.
 */
export function OrderClientPicker({ clients }: { clients: PickerClient[] }) {
  const [query, setQuery] = useState('')

  const matches = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    const digits = query.replace(/\D/g, '')
    return clients.filter(
      (client) =>
        terms.every((term) => client.search.includes(term)) ||
        (digits.length >= 3 && client.search.replace(/\D/g, '').includes(digits)),
    )
  }, [clients, query])

  return (
    <div className="order-client-picker">
      <Link href={SALE} className="admin-card order-client-new">
        <UserPlus size={22} />
        <span>
          <strong>Nouveau client</strong>
          <span className="admin-muted">Saisir ses coordonnées avec la commande</span>
        </span>
      </Link>

      <section className="admin-card">
        <h2>Client existant</h2>
        <label className="order-client-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nom, téléphone ou e-mail"
            aria-label="Rechercher un client"
          />
        </label>
        {matches.length === 0 ? (
          <p className="admin-empty">
            Aucun client trouvé.{' '}
            <Link href={SALE} className="admin-table-link">
              Créer un nouveau client
            </Link>
          </p>
        ) : (
          <ul className="order-client-list">
            {matches.slice(0, SHOWN).map((client) => (
              <li key={client.id}>
                <Link href={`${SALE}?client=${encodeURIComponent(client.id)}`}>
                  <span>
                    <strong>{client.name}</strong>
                    <span className="admin-muted">
                      {[client.telephone, client.ville, client.advisorName && `Conseiller : ${client.advisorName}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="admin-muted">
                    {client.orderCount === 0
                      ? 'Aucune commande'
                      : `${client.orderCount} commande${client.orderCount > 1 ? 's' : ''}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {matches.length > SHOWN ? (
          <p className="admin-muted">
            {matches.length - SHOWN} autres clients : affinez la recherche.
          </p>
        ) : null}
      </section>
    </div>
  )
}
