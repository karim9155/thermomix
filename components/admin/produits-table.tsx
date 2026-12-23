'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ExternalLink, Pencil } from 'lucide-react'
import type { AdminProductListItem } from '@/lib/admin/products'
import { formatPrice, isPlaceholderImage } from '@/lib/product-format'
import { PagedBody } from '@/components/console/paged'

const CATEGORY_LABELS: Record<string, string> = {
  robot: 'Thermomix® TM7',
  accessoire: 'Accessoire',
}

export function ProduitsTable({ products }: { products: AdminProductListItem[] }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [stock, setStock] = useState('')
  const [state, setState] = useState('')
  const term = query.trim().toLowerCase()
  const visible = products.filter(
    (p) =>
      (!category || p.category === category) &&
      (!stock || p.inStock === (stock === 'oui')) &&
      (!state || p.isArchived === (state === 'archive')) &&
      (!term || p.name.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term)),
  )

  return (
    <div>
      <div className="admin-filter-row">
      <div className="admin-search">
        <input
          placeholder="Rechercher par nom ou Réf."
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="client-filters">
        <select aria-label="Catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Toutes les catégories</option>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (<option key={value} value={value}>{label}</option>))}
        </select>
        <select aria-label="Stock" value={stock} onChange={(event) => setStock(event.target.value)}>
          <option value="">Tous les stocks</option>
          <option value="oui">En stock</option>
          <option value="non">En rupture</option>
        </select>
        <select aria-label="Statut" value={state} onChange={(event) => setState(event.target.value)}>
          <option value="">Tous les statuts</option>
          <option value="actif">Actifs</option>
          <option value="archive">Archivés</option>
        </select>
      </div>
      </div>

      {visible.length === 0 ? <p className="admin-empty">Aucun produit ne correspond.</p> : null}
      <div className="admin-table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th />
            <th>Réf.</th>
            <th>Nom</th>
            <th>Catégorie</th>
            <th>Prix TTC</th>
            <th>Stock</th>
            <th>Images</th>
            <th>Statut</th>
            <th>Actions</th>
          </tr>
        </thead>
        <PagedBody resetKey={[query, category, stock, state].join('|')}>
          {visible.map((product) => (
            <tr key={product.sku} className={product.isArchived ? 'admin-row-muted' : ''}>
              <td>
                <div className="admin-thumb">
                  <Image
                    src={product.heroImage ?? '/placeholder.svg'}
                    alt={product.name}
                    width={64}
                    height={64}
                    unoptimized={isPlaceholderImage(product.heroImage ?? '/placeholder.svg')}
                  />
                </div>
              </td>
              <td>{product.sku}</td>
              <td>{product.name}</td>
              <td>{CATEGORY_LABELS[product.category]}</td>
              <td>{formatPrice(product.priceTTC)}</td>
              <td>
                <span className={`admin-badge ${product.inStock ? 'badge-green' : 'badge-red'}`}>
                  {product.inStock ? `En stock · ${product.stockQuantity}` : 'Rupture'}
                </span>
              </td>
              <td>{product.imageCount}</td>
              <td>
                {product.isArchived ? (
                  <span className="admin-badge badge-gray">Archivé</span>
                ) : (
                  <span className="admin-badge badge-green">Actif</span>
                )}
              </td>
              <td>
                <div className="admin-row-actions">
                  <a
                    href={`/boutique/${product.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-table-link"
                  >
                    <ExternalLink size={14} /> Voir
                  </a>
                  <Link href={`/admin-r/produits/${product.sku}`} className="admin-table-link">
                    <Pencil size={14} /> Modifier
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </PagedBody>
      </table>
      </div>
    </div>
  )
}
