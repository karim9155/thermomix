'use client'

import { useMemo, useState, useTransition } from 'react'
import { FileSignature, Minus, Plus } from 'lucide-react'
import { createDevisAction } from '@/app/admin-r/(dashboard)/devis/actions'
import { calculateDeliveryFee, formatPrice, governorates, type ProductCategory } from '@/lib/product-format'
import { INVOICE_TIMBRE, formatAmount } from '@/lib/invoice/compute'
import type { ShopSaleClient } from '@/components/admin/shop-sale-form'

export type DevisProduct = {
  sku: string
  name: string
  priceTTC: number
  category: ProductCategory
}

const EMPTY_CLIENT: ShopSaleClient = {
  clientId: '',
  name: '',
  prenom: '',
  nom: '',
  telephone: '',
  email: '',
  cinMf: '',
  adresse: '',
  ville: '',
  gouvernorat: '',
  codePostal: '',
  advisorId: '',
}

/**
 * A devis typed by the admin. Totals here are a preview: the server prices
 * every line from the catalogue again and works out the HT and TVA.
 * Stock doesn't limit a devis: it is a price, not a reservation.
 */
export function DevisForm({
  client,
  products,
  defaultValidityDays,
}: {
  client: ShopSaleClient | null
  products: DevisProduct[]
  defaultValidityDays: number
}) {
  const [details, setDetails] = useState<ShopSaleClient>(client ?? EMPTY_CLIENT)
  const [lines, setLines] = useState<{ sku: string; quantity: number }[]>([])
  const [toAdd, setToAdd] = useState('')
  const [deliveryMethod, setDeliveryMethod] = useState<'boutique' | 'domicile'>('boutique')
  const [discountText, setDiscountText] = useState('')
  const [validityDays, setValidityDays] = useState(String(defaultValidityDays))
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const productBySku = useMemo(() => new Map(products.map((p) => [p.sku, p])), [products])
  const productsTotal = lines.reduce(
    (sum, line) => sum + (productBySku.get(line.sku)?.priceTTC ?? 0) * line.quantity,
    0,
  )
  const discount = Number(discountText.replace(',', '.').replace(/\s/g, '') || '0')
  const discountValid = Number.isFinite(discount) && discount >= 0 && (lines.length === 0 || discount < productsTotal)
  const deliveryFee = calculateDeliveryFee(
    lines.map((line) => ({ category: productBySku.get(line.sku)?.category })),
    deliveryMethod,
  )
  const total = productsTotal - (discountValid ? discount : 0) + deliveryFee + (lines.length ? INVOICE_TIMBRE : 0)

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

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!discountValid) {
      setError('Remise invalide : elle doit rester inférieure au total des produits.')
      return
    }
    setError(null)
    startTransition(async () => {
      // Success opens the devis; a result means an error.
      const result = await createDevisAction({
        clientId: details.clientId,
        prenom: details.prenom,
        nom: details.nom,
        telephone: details.telephone,
        email: details.email,
        cinMf: details.cinMf,
        adresse: details.adresse,
        ville: details.ville,
        gouvernorat: details.gouvernorat,
        deliveryMethod,
        items: lines,
        discountTTC: discount,
        validityDays: Number(validityDays) || 0,
        notes,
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
            <label>
              CIN ou MF (facultatif)
              <input placeholder="CIN (8 chiffres) ou matricule fiscal" maxLength={20} {...field('cinMf')} />
            </label>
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
        </section>

        <section className="admin-card">
          <h2>Produits</h2>
          <div className="advisor-inline-form advisor-add-product">
            <select value={toAdd} onChange={(event) => setToAdd(event.target.value)}>
              <option value="">Ajouter un produit…</option>
              {products.map((product) => (
                <option key={product.sku} value={product.sku}>
                  {product.name} — {formatPrice(product.priceTTC)}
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
                      <span className="admin-muted">{product ? formatPrice(product.priceTTC) : '—'}</span>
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
          <h2>Conditions</h2>
          <div className="form-grid">
            <label>
              Mode de livraison
              <select
                value={deliveryMethod}
                onChange={(event) => setDeliveryMethod(event.target.value as 'boutique' | 'domicile')}
              >
                <option value="boutique">Retrait en boutique</option>
                <option value="domicile">Livraison à domicile</option>
              </select>
            </label>
            <label>
              Remise TTC (facultatif)
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={discountText}
                onChange={(event) => setDiscountText(event.target.value)}
              />
            </label>
            <label>
              Valable (jours)
              <input
                type="number"
                min={1}
                max={365}
                required
                value={validityDays}
                onChange={(event) => setValidityDays(event.target.value)}
              />
            </label>
            <label className="wide">
              Notes (facultatif, imprimées sur le devis)
              <textarea rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
          </div>
        </section>
      </div>

      <aside className="admin-detail-side">
        <section className="admin-card">
          <h2>Récapitulatif</h2>
          <dl className="invoice-preview">
            <div>
              <dt>Produits TTC</dt>
              <dd>{formatAmount(productsTotal)}</dd>
            </div>
            {discountValid && discount > 0 ? (
              <div>
                <dt>Remise TTC</dt>
                <dd>- {formatAmount(discount)}</dd>
              </div>
            ) : null}
            {deliveryFee > 0 ? (
              <div>
                <dt>Livraison TTC</dt>
                <dd>{formatAmount(deliveryFee)}</dd>
              </div>
            ) : null}
            {lines.length ? (
              <div>
                <dt>Timbre fiscal</dt>
                <dd>{formatAmount(INVOICE_TIMBRE)}</dd>
              </div>
            ) : null}
            <div className="invoice-preview-total">
              <dt>Total TTC</dt>
              <dd>{formatAmount(lines.length ? total : 0)} TND</dd>
            </div>
          </dl>
          <p className="admin-muted advisor-help">
            Le numéro du devis est définitif. Pour le modifier, faites-en un nouveau.
          </p>

          {error ? <p className="field-error">{error}</p> : null}

          <div className="advisor-editor-actions">
            <button type="submit" className="primary-button" disabled={pending || lines.length === 0}>
              <FileSignature size={15} /> {pending ? 'Émission…' : 'Émettre le devis'}
            </button>
          </div>
        </section>
      </aside>
    </form>
  )
}
