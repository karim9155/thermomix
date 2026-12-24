'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import type { AdminOrderListItem } from '@/lib/admin/orders'
import {
  DELIVERY_STATUSES,
  formatEstimatedDelivery,
  type DeliveryStatus,
} from '@/lib/admin/order-format'
import { PaymentStatusBadge, paymentMethodLabel } from '@/components/admin/badges'
import { DeliveryStatusControl } from '@/components/admin/delivery-status-control'
import { formatPrice } from '@/lib/product-format'
import { PagedBody } from '@/components/console/paged'

type Tab = 'toutes' | DeliveryStatus

/** Advisor filter: the shop's own sales. */
const SHOP = '(boutique)'

const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' })
/** YYYY-MM-DD in Tunis, comparable with a date input. */
const tunisDay = (iso: string) => dayFormatter.format(new Date(iso))

const TAB_LABELS: Record<Tab, string> = {
  toutes: 'Toutes',
  en_preparation: 'En préparation',
  en_cours_de_livraison: 'En cours de livraison',
  livree: 'Livrées',
  annulee: 'Annulées',
}

const TABS: Tab[] = ['toutes', ...DELIVERY_STATUSES]

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

export function LivraisonsTable({ orders }: { orders: AdminOrderListItem[] }) {
  const [tab, setTab] = useState<Tab>('toutes')
  const [query, setQuery] = useState('')
  const [payment, setPayment] = useState('')
  const [method, setMethod] = useState('')
  const [advisor, setAdvisor] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const advisors = useMemo(
    () => [...new Set(orders.map((item) => item.advisorName).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, 'fr')),
    [orders],
  )
  const methods = useMemo(
    () => [...new Set(orders.map((item) => item.paymentMethod).filter(Boolean))].sort((a, b) => paymentMethodLabel(a).localeCompare(paymentMethodLabel(b), "fr")),
    [orders],
  )

  // Everything but the delivery tab, so the tab counts follow the filters.
  const matching = useMemo(() => {
    const term = query.trim().toLowerCase()
    return orders.filter((order) => {
      if (payment && order.status !== payment) return false
      if (method && order.paymentMethod !== method) return false
      if (advisor === SHOP ? order.advisorName : advisor && order.advisorName !== advisor) return false
      if (from || to) {
        const day = tunisDay(order.createdAt)
        if ((from && day < from) || (to && day > to)) return false
      }
      return (
        !term ||
        [order.reference, `${order.prenom} ${order.nom}`, `${order.nom} ${order.prenom}`, order.telephone]
          .join('|')
          .toLowerCase()
          .includes(term)
      )
    })
  }, [orders, query, payment, method, advisor, from, to])

  const counts = useMemo(() => {
    const counts: Record<Tab, number> = {
      toutes: matching.length,
      en_preparation: 0,
      en_cours_de_livraison: 0,
      livree: 0,
      annulee: 0,
    }
    for (const order of matching) {
      counts[order.deliveryStatus]++
    }
    return counts
  }, [matching])

  const visible = useMemo(
    () => (tab === 'toutes' ? matching : matching.filter((order) => order.deliveryStatus === tab)),
    [matching, tab],
  )


  return (
    <div>
      <div className="admin-filter-row">
        <div className="admin-tabs">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              className={t === tab ? 'admin-tab active' : 'admin-tab'}
              onClick={() => setTab(t)}
            >
              {TAB_LABELS[t]} <span className="admin-tab-count">{counts[t]}</span>
            </button>
          ))}
        </div>
        <div className="admin-search">
          <Search size={16} />
          <input
            placeholder="Référence, nom ou téléphone"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      <div className="client-filters list-filters">
        <select aria-label="Statut du paiement" value={payment} onChange={(event) => setPayment(event.target.value)}>
          <option value="">Tous les paiements</option>
          <option value="payee">Payées</option>
          <option value="en_attente">En attente de paiement</option>
          <option value="annulee">Paiement annulé</option>
        </select>
        <select aria-label="Mode de paiement" value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="">Tous les modes</option>
          {methods.map((value) => (<option key={value} value={value}>{paymentMethodLabel(value)}</option>))}
        </select>
        <select aria-label="Conseiller" value={advisor} onChange={(event) => setAdvisor(event.target.value)}>
          <option value="">Tous les conseillers</option>
          <option value={SHOP}>InoCasa (sans conseiller)</option>
          {advisors.map((value) => (<option key={value}>{value}</option>))}
        </select>
        <label className="list-date">
          Du <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="list-date">
          au <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </label>
          {payment || method || advisor || from || to ? (
            <button type="button" className="list-reset" onClick={() => { setPayment(''); setMethod(''); setAdvisor(''); setFrom(''); setTo('') }}>
              Effacer les filtres
            </button>
          ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="admin-empty">Aucune commande ne correspond.</p>
      ) : (
        /* Wrapper, not the table itself: a table cannot scroll on its own,
           so on a narrow screen nine columns simply overflowed the page.
           The wrapper scrolls and the table keeps its layout. */
        <div className="admin-table-scroll">
          <table className="admin-table">
          <thead>
            <tr>
              <th>Référence</th>
              <th>Date</th>
              <th>Client</th>
              <th>Téléphone</th>
              <th>Ville</th>
              <th>Total TTC</th>
              <th>Paiement</th>
              <th>Livraison</th>
              <th>Délai estimé</th>
              <th>Actions</th>
            </tr>
          </thead>
          <PagedBody resetKey={[tab, query, payment, method, advisor, from, to].join('|')}>
            {visible.map((order) => (
              <tr key={order.reference}>
                <td>
                  <Link
                    href={`/admin-r/livraisons/${order.reference}`}
                    className="admin-table-link admin-table-row-link"
                  >
                    {order.reference}
                  </Link>
                  {order.source === 'conseiller' ? (
                    <span className="admin-badge badge-blue order-source-tag">
                      Conseiller{order.advisorName ? ` · ${order.advisorName}` : ''}
                    </span>
                  ) : order.advisorName ? (
                    <span className="admin-badge badge-gray order-source-tag">
                      {order.attributionSource === 'admin' ? 'Attribuée' : 'Lien'} · {order.advisorName}
                    </span>
                  ) : null}
                </td>
                <td>{dateFormatter.format(new Date(order.createdAt))}</td>
                <td>
                  {order.prenom} {order.nom}
                </td>
                <td>{order.telephone}</td>
                <td>{order.ville}</td>
                <td>{formatPrice(order.amountDue)}</td>
                <td>
                  <div className="admin-payment-cell">
                    <span>{paymentMethodLabel(order.paymentMethod)}</span>
                    <PaymentStatusBadge status={order.status} />
                  </div>
                </td>
                <td>
                  <DeliveryStatusControl
                    reference={order.reference}
                    currentStatus={order.deliveryStatus}
                    hideLabel
                  />
                </td>
                <td>
                  {formatEstimatedDelivery(order.estimatedDelivery) ?? (
                    <span className="admin-muted">—</span>
                  )}
                </td>
                <td>
                  <Link href={`/admin-r/livraisons/${order.reference}`} className="admin-table-link">
                    Voir
                  </Link>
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
