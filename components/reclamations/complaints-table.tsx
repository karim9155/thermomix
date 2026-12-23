'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { COMPLAINT_CATEGORIES, COMPLAINT_CATEGORY_LABELS, COMPLAINT_FILER_LABELS, type ComplaintSummary } from '@/lib/reclamations/format'
import { ComplaintStatusBadge, formatDateTime } from '@/components/reclamations/status-badge'
import { PagedBody } from '@/components/console/paged'

/** The console list of complaints (admin and advisor). */
export function ComplaintsTable({
  complaints,
  hrefBase,
  showFiler = false,
}: {
  complaints: ComplaintSummary[]
  hrefBase: string
  showFiler?: boolean
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    return complaints.filter(
      (item) =>
        (!category || item.category === category) &&
        (!term ||
          [item.number, item.subject, item.clientName, item.telephone, item.orderReference, item.serialNumber, item.advisorName]
            .join('|')
            .toLowerCase()
            .includes(term)),
    )
  }, [complaints, query, category])

  return (
    <div>
      <div className="admin-filter-row">
        <div className="admin-search">
          <Search size={16} />
          <input placeholder="N°, objet, client, commande ou série" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <div className="client-filters">
          <select aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Toutes les catégories</option>
            {COMPLAINT_CATEGORIES.map((value) => (<option key={value} value={value}>{COMPLAINT_CATEGORY_LABELS[value]}</option>))}
          </select>
        </div>
      </div>
      {visible.length === 0 ? <p className="admin-empty">Aucune réclamation ne correspond.</p> : null}
    <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th>N°</th>
            <th>Objet</th>
            <th>Client</th>
            <th>Commande</th>
            {showFiler ? <th>Déposée par</th> : null}
            <th>Mise à jour</th>
            <th>Statut</th>
          </tr>
        </thead>
        <PagedBody resetKey={[query, category, complaints.length].join('|')}>
          {visible.map((complaint) => (
            <tr key={complaint.id}>
              <td>
                <Link href={`${hrefBase}/${complaint.id}`} className="admin-table-link">
                  {complaint.number}
                </Link>
              </td>
              <td>
                {complaint.subject}
                <span className="admin-muted devis-phone">{COMPLAINT_CATEGORY_LABELS[complaint.category]}</span>
              </td>
              <td>
                {complaint.clientName}
                {complaint.telephone ? <span className="admin-muted devis-phone">{complaint.telephone}</span> : null}
              </td>
              <td>
                {complaint.orderReference ?? '—'}
                {complaint.serialNumber ? (
                  <span className="admin-muted devis-phone">N° {complaint.serialNumber}</span>
                ) : null}
              </td>
              {showFiler ? (
                <td>
                  {COMPLAINT_FILER_LABELS[complaint.filedBy]}
                  {complaint.advisorName ? <span className="admin-muted devis-phone">{complaint.advisorName}</span> : null}
                </td>
              ) : null}
              <td>{formatDateTime(complaint.updatedAt)}</td>
              <td>
                <ComplaintStatusBadge status={complaint.status} />
              </td>
            </tr>
          ))}
        </PagedBody>
      </table>
    </div>
    </div>
  )
}
