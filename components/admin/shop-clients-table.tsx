'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import type { ClientListItem } from '@/lib/admin/clients'
import { formatPrice } from '@/lib/product-format'
import { PagedBody } from '@/components/console/paged'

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

/** Advisor filter: everyone, the shop's own clients, or one advisor's. */
const ALL = ''
const SHOP = 'inocasa'

export function ShopClientsTable({ clients }: { clients: ClientListItem[] }) {
  const [query, setQuery] = useState('')
  const [advisorFilter, setAdvisorFilter] = useState(ALL)
  const [kind, setKind] = useState<'' | 'clients' | 'prospects'>('')

  // Only the advisors who actually follow someone, by name.
  const advisors = useMemo(() => {
    const byId = new Map<string, string>()
    for (const client of clients) if (client.advisor) byId.set(client.advisor.id, client.advisor.name)
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }, [clients])
  const prospectCount = useMemo(() => clients.filter((client) => client.isProspect).length, [clients])

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    const needles = phoneNeedles(term)

    return clients.filter((client) => {
      if (advisorFilter === SHOP && client.advisor) return false
      if (advisorFilter !== ALL && advisorFilter !== SHOP && client.advisor?.id !== advisorFilter) return false
      if (kind === 'clients' && client.isProspect) return false
      if (kind === 'prospects' && !client.isProspect) return false

      if (!term) return true
      if (client.name.toLowerCase().includes(term)) return true
      if (client.advisor?.name.toLowerCase().includes(term)) return true
      if (client.ville.toLowerCase().includes(term)) return true
      if (client.emails.some((email) => email.toLowerCase().includes(term))) return true
      return needles.length > 0 && client.telephones.some((phone) => {
        const digits = phoneDigits(phone)
        return needles.some((needle) => digits.includes(needle))
      })
    })
  }, [clients, query, advisorFilter, kind])

  return (
    <div>
      <div className="admin-filter-row">
        <p className="admin-muted">
          {visible.length} client{visible.length > 1 ? 's' : ''}
          {visible.length !== clients.length ? ` sur ${clients.length}` : ''}
        </p>
        <div className="client-filters">
          <select
            aria-label="Filtrer par conseiller"
            value={advisorFilter}
            onChange={(event) => setAdvisorFilter(event.target.value)}
          >
            <option value={ALL}>Tous les conseillers</option>
            <option value={SHOP}>InoCasa (sans conseiller)</option>
            {advisors.map((advisor) => (
              <option key={advisor.id} value={advisor.id}>
                {advisor.name}
              </option>
            ))}
          </select>
          {prospectCount > 0 ? (
            <select
              aria-label="Clients ou prospects"
              value={kind}
              onChange={(event) => setKind(event.target.value as typeof kind)}
            >
              <option value="">Clients et prospects</option>
              <option value="clients">Clients</option>
              <option value="prospects">Prospects ({prospectCount})</option>
            </select>
          ) : null}
        </div>
        <div className="admin-search">
          <Search size={16} />
          <input
            placeholder="Nom, téléphone, email, ville ou conseiller"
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
                <th>Conseiller</th>
                <th>Commandes</th>
                <th>Total dépensé</th>
                <th>Dernière commande</th>
              </tr>
            </thead>
            <PagedBody resetKey={[query, advisorFilter, kind].join('|')}>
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
                    {client.isProspect ? (
                      <span className="admin-badge badge-gray order-source-tag">Prospect</span>
                    ) : null}
                  </td>
                  <td>{client.telephone || '—'}</td>
                  <td>{client.email ?? '—'}</td>
                  <td>{client.ville || '—'}</td>
                  <td>{client.advisor ? client.advisor.name : <span className="admin-muted">InoCasa</span>}</td>
                  <td>{client.orderCount}</td>
                  <td>{formatPrice(client.totalSpent)}</td>
                  <td>
                    {client.lastOrderAt ? dateFormatter.format(new Date(client.lastOrderAt)) : '—'}
                  </td>
                </tr>
              ))}
            </PagedBody>
          </table>
        </div>
      )}
    </div>
  )
}
