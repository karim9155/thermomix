'use client'

import { useMemo, useState, useTransition } from 'react'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import { createShopSaleAction } from '@/app/admin-r/(dashboard)/clientele/actions'
import { formatPrice, governorates } from '@/lib/product-format'

export type ShopSaleProduct = {
  sku: string
  name: string
  priceTTC: number
  stockQuantity: number
}

export type ShopSaleClient = {
  /** a-<user id> for a customer account, '' otherwise. */
  clientId: string
  name: string
  prenom: string
  nom: string
  telephone: string
  email: string
  adresse: string
  ville: string
  gouvernorat: string
}

const EMPTY_CLIENT: ShopSaleClient = {
  clientId: '',
  name: '',
  prenom: '',
  nom: '',
  telephone: '',
  email: '',
  adresse: '',
  ville: '',
  gouvernorat: '',
}

/**
 * Sale entered by the admin. Prices here are a preview: the server sends
 * back nothing but a reference, having re-priced every line from the
 * catalog and added the delivery fee and stamp by the checkout rules.
 */
export function ShopSaleForm({
  client,
  products,
}: {
  client: ShopSaleClient | null
  products: ShopSaleProduct[]
}) {
  const [details, setDetails] = useState<ShopSaleClient>(client ?? EMPTY_CLIENT)
  const [lines, setLines] = useState<{ sku: string; quantity: number }[]>([])
  const [toAdd, setToAdd] = useState('')
  const [deliveryMethod, setDeliveryMethod] = useState<'boutique' | 'domicile'>('boutique')
  const [paymentMethod, setPaymentMethod] = useState<'comptant' | 'livraison'>('comptant')
  const [paid, setPaid] = useState(true)
  const [delivered, setDelivered] = useState(true)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const productBySku = useMemo(() => new Map(products.map((p) => [p.sku, p])), [products])
  const total = lines.reduce(
    (sum, line) => sum + (productBySku.get(line.sku)?.priceTTC ?? 0) * line.quantity,
    0,
  )

  const field = (key: keyof ShopSaleClient) => ({
    value: details[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDetails((current) => ({ ...current, [key]: event.target.value })),
  })

  function addProduct() {
    if (!toAdd) return
    setLines((current) =>
      current.some((line) => line.sku === toAdd)
        ? current.map((line) => (line.sku === toAdd ? { ...line, quantity: line.quantity + 1 } : line))
        : [...current, { sku: toAdd, quantity: 1 }],
    )
    setToAdd('')
  }

  function setQuantity(sku: string, quantity: number) {
    setLines((current) =>
      quantity <= 0
        ? current.filter((line) => line.sku !== sku)
        : current.map((line) => (line.sku === sku ? { ...line, quantity: Math.min(99, quantity) } : line)),
    )
  }

  // Picking home delivery usually means the goods haven't left yet, and
  // cash on delivery means they haven't been paid for.
  function changeDelivery(value: 'boutique' | 'domicile') {
    setDeliveryMethod(value)
    if (value === 'domicile') setDelivered(false)
    if (value === 'boutique' && paymentMethod === 'livraison') setPaymentMethod('comptant')
  }
  function changePayment(value: 'comptant' | 'livraison') {
    setPaymentMethod(value)
    if (value === 'livraison') setPaid(false)
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      // Success redirects to the client page; a result means an error.
      const result = await createShopSaleAction({
        clientId: details.clientId,
        prenom: details.prenom,
        nom: details.nom,
        telephone: details.telephone,
        email: details.email,
        adresse: details.adresse,
        ville: details.ville,
        gouvernorat: details.gouvernorat,
        deliveryMethod,
        paymentMethod,
        paid,
        delivered,
        notes,
        items: lines,
      })
      if (result?.error) setError(result.error)
    })
  }

  return (
    <form className="admin-detail-grid" onSubmit={submit}>
      <div className="admin-detail-main">
        <section className="admin-card">
          <h2>Client</h2>
          <div className="form-grid">
            <label>
              Prénom
              <input required autoFocus={!client} {...field('prenom')} />
            </label>
            <label>
              Nom
              <input required {...field('nom')} />
            </label>
            <label>
              Téléphone
              <input type="tel" required placeholder="+216 XX XXX XXX" {...field('telephone')} />
            </label>
            <label>
              Email (facultatif)
              <input type="email" {...field('email')} />
            </label>
            {/* An in-store sale records the shop as its address, like a
                pickup at checkout, so the client's own is only asked for
                a delivery. */}
            {deliveryMethod === 'domicile' ? (
              <>
                <label className="wide">
                  Adresse de livraison
                  <input required {...field('adresse')} />
                </label>
                <label>
                  Ville
                  <input required {...field('ville')} />
                </label>
                <label>
                  Gouvernorat
                  <select required {...field('gouvernorat')}>
                    <option value="">Choisir…</option>
                    {governorates.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
          </div>
          {details.clientId ? (
            <p className="admin-muted advisor-help">
              La vente sera rattachée au compte client de {details.name}.
            </p>
          ) : null}
        </section>

        <section className="admin-card">
          <h2>Produits</h2>
          <div className="advisor-inline-form advisor-add-product">
            <select value={toAdd} onChange={(event) => setToAdd(event.target.value)}>
              <option value="">Ajouter un produit…</option>
              {products.map((product) => (
                <option key={product.sku} value={product.sku} disabled={product.stockQuantity === 0}>
                  {product.name} — {formatPrice(product.priceTTC)}
                  {product.stockQuantity === 0 ? ' (rupture)' : ` (stock : ${product.stockQuantity})`}
                </option>
              ))}
            </select>
            <button type="button" className="outline-button" onClick={addProduct} disabled={!toAdd}>
              <Plus size={15} /> Ajouter
            </button>
          </div>

          {lines.length === 0 ? (
            <p className="admin-empty">Aucun produit pour le moment.</p>
          ) : (
            <ul className="advisor-lines">
              {lines.map((line) => {
                const product = productBySku.get(line.sku)
                return (
                  <li key={line.sku}>
                    <div>
                      <strong>{product?.name ?? line.sku}</strong>
                      <span className="admin-muted">
                        {product ? formatPrice(product.priceTTC) : '—'}
                        {product && line.quantity > product.stockQuantity
                          ? ` · stock : ${product.stockQuantity}`
                          : ''}
                      </span>
                    </div>
                    <div className="advisor-qty">
                      <button type="button" aria-label="Diminuer" onClick={() => setQuantity(line.sku, line.quantity - 1)}>
                        <Minus size={14} />
                      </button>
                      <span>{line.quantity}</span>
                      <button type="button" aria-label="Augmenter" onClick={() => setQuantity(line.sku, line.quantity + 1)}>
                        <Plus size={14} />
                      </button>
                    </div>
                    <strong>{product ? formatPrice(product.priceTTC * line.quantity) : '—'}</strong>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="admin-card">
          <h2>Livraison et paiement</h2>
          <div className="form-grid">
            <label>
              Mode de livraison
              <select
                value={deliveryMethod}
                onChange={(event) => changeDelivery(event.target.value as 'boutique' | 'domicile')}
              >
                <option value="boutique">Remise en boutique</option>
                <option value="domicile">Livraison à domicile</option>
              </select>
            </label>
            <label>
              Mode de paiement
              <select
                value={paymentMethod}
                onChange={(event) => changePayment(event.target.value as 'comptant' | 'livraison')}
              >
                <option value="comptant">Comptant</option>
                {deliveryMethod === 'domicile' ? <option value="livraison">À la livraison</option> : null}
              </select>
            </label>
            <label className="shop-sale-check">
              <input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)} />
              Payée
            </label>
            <label className="shop-sale-check">
              <input
                type="checkbox"
                checked={delivered}
                onChange={(event) => setDelivered(event.target.checked)}
              />
              {deliveryMethod === 'boutique' ? 'Remise au client' : 'Déjà livrée'}
            </label>
            <label className="wide">
              Notes (facultatif)
              <textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
          </div>
        </section>
      </div>

      <aside className="admin-detail-side">
        <section className="admin-card">
          <h2>Récapitulatif</h2>
          <div className="admin-totals advisor-totals-flush">
            <div>
              <span>Total produits TTC</span>
              <strong>{formatPrice(total)}</strong>
            </div>
          </div>
          <p className="admin-muted advisor-help">
            {deliveryMethod === 'domicile'
              ? 'Frais de livraison ajoutés à l’enregistrement. '
              : 'Aucun frais de livraison en boutique. '}
            {paymentMethod === 'livraison' ? 'Timbre fiscal ajouté (paiement à la livraison). ' : ''}
            {delivered ? 'Le stock est déduit dès maintenant.' : 'Le stock sera déduit à la livraison.'}
          </p>

          {error ? <p className="field-error">{error}</p> : null}

          <div className="advisor-editor-actions">
            <button type="submit" className="primary-button" disabled={pending || lines.length === 0}>
              <ShoppingBag size={15} /> {pending ? 'Enregistrement…' : 'Enregistrer la vente'}
            </button>
          </div>
        </section>
      </aside>
    </form>
  )
}
