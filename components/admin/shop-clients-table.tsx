'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import type { ClientListItem } from '@/lib/admin/clients'
import { formatPrice } from '@/lib/product-format'

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

/**
 * The digits to look for in a phone number, with any Tunisian country
 * code dropped: "+216 22 333 444", "0021622333444" and "22333444" all
 * search for the same number. Returns the plain digits as well, since a
 * short query like "216" may be part of the number itself.
 */
function phoneNeedles(query: string): string[] {
  const digits = query.replace(/\D/g, '')
  if (digits.length < 2) return []
  const needles = [digits]
  if (digits.startsWith('00216')) needles.push(digits.slice(5))
  else if (digits.startsWith('216')) needles.push(digits.slice(3))
  return needles.filter((needle) => needle.length > 0)
}

function phoneDigits(telephone: string): string {
  // Last 8 digits: the number without whatever prefix it was typed with.
  return telephone.replace(/\D/g, '').slice(-8)
}

export function ShopClientsTable({ clients }: { clients: ClientListItem[] }) {
  const [query, setQuery] = useState('')

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return clients
    const needles = phoneNeedles(term)

    return clients.filter((client) => {
      if (client.name.toLowerCase().includes(term)) return true
      if (client.ville.toLowerCase().includes(term)) return true
      if (client.emails.some((email) => email.toLowerCase().includes(term))) return true
      return needles.length > 0 && client.telephones.some((phone) => {
        const digits = phoneDigits(phone)
        return needles.some((needle) => digits.includes(needle))
      })
    })
  }, [clients, query])

  return (
    <div>
      <div className="admin-filter-row">
        <p className="admin-muted">
          {visible.length} client{visible.length > 1 ? 's' : ''}
          {visible.length !== clients.length ? ` sur ${clients.length}` : ''}
        </p>
        <div className="admin-search">
          <Search size={16} />
          <input
            placeholder="Nom, téléphone, email ou ville"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="admin-empty">Aucun client ne correspond.</p>
      ) : (
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Client</th>
                <th>Téléphone</th>
                <th>Email</th>
                <th>Ville</th>
                <th>Commandes</th>
                <th>Total dépensé</th>
                <th>Dernière commande</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((client) => (
                <tr key={client.id}>
                  <td>
                    <Link
                      href={`/admin-r/clientele/${client.id}`}
                      className="admin-table-link admin-table-row-link"
                    >
                      {client.name}
                    </Link>
                    {client.hasAccount ? (
                      <span className="admin-badge badge-green order-source-tag">Compte client</span>
                    ) : null}
                  </td>
                  <td>{client.telephone || '—'}</td>
                  <td>{client.email ?? '—'}</td>
                  <td>{client.ville || '—'}</td>
                  <td>{client.orderCount}</td>
                  <td>{formatPrice(client.totalSpent)}</td>
                  <td>
                    {client.lastOrderAt ? dateFormatter.format(new Date(client.lastOrderAt)) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
