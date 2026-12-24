'use client'

import { useMemo, useState, useTransition } from 'react'
import { Minus, Plus, ShoppingBag } from 'lucide-react'
import { createShopSaleAction } from '@/app/admin-r/(dashboard)/clientele/actions'
import { formatPrice, governorates } from '@/lib/product-format'
import { DIRECT_PAYMENT_METHODS } from '@/lib/admin/order-format'
import { paymentMethodLabel } from '@/components/admin/badges'
import {
  FaciliteSchedule,
  defaultFirstDue,
  parseAmount,
  type FaciliteDraft,
} from '@/components/admin/facilite-schedule'

export type ShopSaleProduct = {
  sku: string
  name: string
  priceTTC: number
  stockQuantity: number
  /** Serials on the shelf when the product is stocked by serial number. */
  serials?: { id: string; serialNumber: string }[]
}

export type ShopSaleClient = {
  /** a-<user id> for a customer account, '' otherwise. */
  clientId: string
  name: string
  prenom: string
  nom: string
  telephone: string
  email: string
  cinMf: string
  adresse: string
  ville: string
  gouvernorat: string
  codePostal: string
  /** Advisor credited with the sale, '' for none. */
  advisorId: string
}

/** A devis being turned into this sale. */
export type ShopSaleDevis = {
  id: string
  number: string
  /** Still valid: its prices and discount hold. */
  valid: boolean
  deliveryMethod: 'boutique' | 'domicile'
  items: { sku: string; quantity: number }[]
  discountTTC: number
  /** Unit prices TTC from the devis, by SKU (empty once expired). */
  prices: Record<string, number>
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
 * Sale entered by the admin. Prices here are a preview: the server sends
 * back nothing but a reference, having re-priced every line from the
 * catalog and added the delivery fee and stamp by the checkout rules.
 */
type PaymentChoice = 'comptant' | (typeof DIRECT_PAYMENT_METHODS)[number] | 'livraison' | 'precommande' | 'facilite'

export function ShopSaleForm({
  client,
  products,
  advisors,
  devis = null,
}: {
  client: ShopSaleClient | null
  products: ShopSaleProduct[]
  advisors: { id: string; code: string; name: string }[]
  devis?: ShopSaleDevis | null
}) {
  const [details, setDetails] = useState<ShopSaleClient>(client ?? EMPTY_CLIENT)
  const [lines, setLines] = useState<{ sku: string; quantity: number }[]>(devis?.items ?? [])
  // Serial picked for each machine of a tracked product, by SKU.
  const [serials, setSerials] = useState<Record<string, string[]>>({})
  const [toAdd, setToAdd] = useState('')
  const [deliveryMethod, setDeliveryMethod] = useState<'boutique' | 'domicile'>(devis?.deliveryMethod ?? 'boutique')
  const [paymentMethod, setPaymentMethod] = useState<PaymentChoice>('comptant')
  const [paid, setPaid] = useState(true)
  const [delivered, setDelivered] = useState(devis?.deliveryMethod !== 'domicile')
  const [notes, setNotes] = useState('')
  const [facilite, setFacilite] = useState<FaciliteDraft>(() => ({
    downPayment: '',
    downPaymentMethod: 'especes',
    downPaymentReference: '',
    count: 6,
    firstDue: defaultFirstDue(),
    effects: [],
  }))
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const productBySku = useMemo(() => new Map(products.map((p) => [p.sku, p])), [products])
  // A valid devis holds its own prices; anything else is at catalogue price.
  const priceOf = (sku: string) => devis?.prices[sku] ?? productBySku.get(sku)?.priceTTC ?? 0
  const discount = devis?.discountTTC ?? 0
  const total = lines.reduce((sum, line) => sum + priceOf(line.sku) * line.quantity, 0) - discount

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
    // Facilité is showroom only.
    if (value === 'domicile' && paymentMethod === 'facilite') setPaymentMethod('comptant')
  }
  function changePayment(value: PaymentChoice) {
    setPaymentMethod(value)
    if (value === 'livraison') setPaid(false)
    // Paid by transfers later, handed over once paid in full.
    if (value === 'precommande') {
      setPaid(false)
      setDelivered(false)
    }
    // Facilité: the client leaves with the goods and pays by the effects.
    if (value === 'facilite') {
      setPaid(false)
      setDelivered(true)
    }
  }
  const isPrecommande = paymentMethod === 'precommande'
  const isFacilite = paymentMethod === 'facilite'
  // What the client owes on a showroom sale: products plus the stamp.
  const amountDue = Math.round((total + 1) * 1000) / 1000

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
        cinMf: details.cinMf,
        adresse: details.adresse,
        ville: details.ville,
        gouvernorat: details.gouvernorat,
        codePostal: details.codePostal,
        advisorId: details.advisorId,
        deliveryMethod,
        paymentMethod,
        paid: isPrecommande || isFacilite ? false : paid,
        delivered: isFacilite ? true : isPrecommande ? false : delivered,
        ...(isFacilite
          ? {
              facilite: {
                downPayment: parseAmount(facilite.downPayment),
                downPaymentMethod: facilite.downPaymentMethod,
                downPaymentReference: facilite.downPaymentReference,
                effects: facilite.effects.map((effect) => ({
                  effectNumber: effect.effectNumber,
                  amount: parseAmount(effect.amount),
                  dueDate: effect.dueDate,
                })),
              },
            }
          : {}),
        notes,
        items: lines,
        devisId: devis?.id ?? '',
        unitIds: lines.flatMap((line) =>
          !isPrecommande && productBySku.get(line.sku)?.serials
            ? (serials[line.sku] ?? []).slice(0, line.quantity).filter(Boolean)
            : [],
        ),
      })
      if (result?.error) setError(result.error)
    })
  }

  return (
    <form className="admin-detail-grid" onSubmit={submit}>
      <div className="admin-detail-main">
        {devis ? (
          <p className={devis.valid ? 'sale-devis-note' : 'sale-devis-note expired'}>
            {devis.valid
              ? `Vente du devis N° ${devis.number} : ses prix${devis.discountTTC > 0 ? ' et sa remise' : ''} sont repris.`
              : `Le devis N° ${devis.number} a expiré : prix actuels du catalogue, sans remise.`}
          </p>
        ) : null}
        <section className="admin-card">
          <h2>Client</h2>
          <div className="form-grid">
            <label className="wide">
              Code conseiller (facultatif)
              <select {...field('advisorId')}>
                <option value="">Aucun — vente InoCasa</option>
                {advisors.map((advisor) => (
                  <option key={advisor.id} value={advisor.id}>
                    {advisor.code} — {advisor.name}
                  </option>
                ))}
              </select>
            </label>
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
              <input
                placeholder="CIN (8 chiffres) ou matricule fiscal"
                maxLength={20}
                {...field('cinMf')}
              />
            </label>
            {/* The client's own address, kept for statistics. Only a delivery
                needs it, so a counter sale can be saved without. */}
            <label className="wide">
              {deliveryMethod === 'domicile' ? 'Adresse de livraison (rue)' : 'Adresse (rue, facultatif)'}
              <input
                required={deliveryMethod === 'domicile'}
                maxLength={200}
                placeholder="Ex. RDC de l'immeuble Villa Jade, C3 avenue du Stade"
                {...field('adresse')}
              />
            </label>
            <label>
              Ville
              <input required={deliveryMethod === 'domicile'} maxLength={80} placeholder="Ex. La Marsa" {...field('ville')} />
            </label>
            <label>
              Région
              <select required={deliveryMethod === 'domicile'} {...field('gouvernorat')}>
                <option value="">Choisir…</option>
                {governorates.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Code postal (facultatif)
              <input
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                placeholder="4 chiffres"
                title="4 chiffres"
                {...field('codePostal')}
              />
            </label>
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
                <option key={product.sku} value={product.sku} disabled={product.stockQuantity === 0 && !isPrecommande}>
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
                        {product ? formatPrice(priceOf(line.sku)) : '—'}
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
                    <strong>{product ? formatPrice(priceOf(line.sku) * line.quantity) : '—'}</strong>
                    {product?.serials && !isPrecommande ? (
                      <div className="sale-serials">
                        {Array.from({ length: line.quantity }, (_, index) => {
                          const picked = serials[line.sku] ?? []
                          // A serial chosen for one machine isn't offered for another.
                          const taken = new Set(picked.filter((id, i) => i !== index && id))
                          return (
                            <select
                              key={index}
                              aria-label={`Numéro de série ${index + 1}`}
                              required={delivered}
                              value={picked[index] ?? ''}
                              onChange={(event) =>
                                setSerials((current) => {
                                  const next = [...(current[line.sku] ?? [])]
                                  next[index] = event.target.value
                                  return { ...current, [line.sku]: next }
                                })
                              }
                            >
                              <option value="">
                                {delivered ? 'N° de série…' : 'N° de série (ou plus tard)…'}
                              </option>
                              {product.serials!
                                .filter((unit) => !taken.has(unit.id))
                                .map((unit) => (
                                  <option key={unit.id} value={unit.id}>
                                    {unit.serialNumber}
                                  </option>
                                ))}
                            </select>
                          )
                        })}
                      </div>
                    ) : null}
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
                onChange={(event) => changePayment(event.target.value as PaymentChoice)}
              >
                <option value="comptant">Comptant</option>
                {DIRECT_PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {paymentMethodLabel(method)}
                  </option>
                ))}
                {deliveryMethod === 'domicile' ? <option value="livraison">À la livraison</option> : null}
                <option value="precommande">Précommande (virements)</option>
                {deliveryMethod === 'boutique' ? <option value="facilite">Facilité (effets, showroom)</option> : null}
              </select>
            </label>
            {isFacilite ? (
              <FaciliteSchedule due={amountDue} value={facilite} onChange={setFacilite} />
            ) : null}
            {isPrecommande ? (
              <p className="admin-muted advisor-help wide">
                Le client paie par versements, enregistrés sur la commande avec un reçu pour chacun. La
                facture et la marchandise se remettent une fois tout payé ; les numéros de série se
                choisissent à ce moment-là.
              </p>
            ) : null}
            <label className={isPrecommande || isFacilite ? 'shop-sale-check hidden' : 'shop-sale-check'}>
              <input type="checkbox" checked={paid} onChange={(event) => setPaid(event.target.checked)} />
              Payée
            </label>
            <label className={isPrecommande || isFacilite ? 'shop-sale-check hidden' : 'shop-sale-check'}>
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
            {discount > 0 ? (
              <div>
                <span>Remise du devis</span>
                <strong>- {formatPrice(discount)}</strong>
              </div>
            ) : null}
            <div>
              <span>Total produits TTC</span>
              <strong>{formatPrice(total)}</strong>
            </div>
          </div>
          <p className="admin-muted advisor-help">
            {deliveryMethod === 'domicile'
              ? 'Frais de livraison ajoutés à l’enregistrement. '
              : 'Aucun frais de livraison en boutique. '}
            {'Timbre fiscal (1 TND) ajouté, comme sur la facture. '}
            {delivered && !isPrecommande ? 'Le stock est déduit dès maintenant.' : 'Le stock sera déduit à la livraison.'}
          </p>

          {error ? <p className="field-error">{error}</p> : null}

          <div className="advisor-editor-actions">
            <button type="submit" className="primary-button" disabled={pending || lines.length === 0}>
              <ShoppingBag size={15} /> {pending ? 'Enregistrement…' : isPrecommande ? 'Enregistrer la précommande' : isFacilite ? 'Enregistrer la vente par facilité' : 'Enregistrer la vente'}
            </button>
          </div>
        </section>
      </aside>
    </form>
  )
}
