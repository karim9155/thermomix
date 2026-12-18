'use client'

import { useMemo, useState, useTransition } from 'react'
import { Download, FilePlus2, Printer } from 'lucide-react'
import { generateInvoiceAction } from '@/app/admin-r/(dashboard)/livraisons/[reference]/actions'
import { computeInvoice, formatAmount, type InvoiceLineInput } from '@/lib/invoice/compute'

type Issued = { number: string; issuedAt: string; totalTTC: number }

const dateFormatter = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Africa/Tunis',
})

/**
 * The generated invoice of an order: once issued, links to print or save
 * it; before that, the optional discount and a live preview of the totals
 * the invoice will carry, then the button that issues it for good.
 */
export function InvoiceGenerator({
  reference,
  issued,
  lines,
  deliveryTTC,
  defaultDiscountTTC = 0,
  orderTotal,
  blocked,
}: {
  reference: string
  issued: Issued | null
  lines: InvoiceLineInput[]
  deliveryTTC: number
  /** The order's own discount, prefilled. */
  defaultDiscountTTC?: number
  orderTotal: number
  blocked: string | null
}) {
  const [discountText, setDiscountText] = useState(defaultDiscountTTC > 0 ? String(defaultDiscountTTC) : '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const discount = Number(discountText.replace(',', '.').replace(/\s/g, '') || '0')
  const discountValid = Number.isFinite(discount) && discount >= 0
  const preview = useMemo(
    () => computeInvoice({ lines, discountTTC: discountValid ? discount : 0, deliveryTTC }),
    [lines, discount, discountValid, deliveryTTC],
  )

  const pdfHref = `/admin-r/livraisons/${reference}/facture-pdf`

  if (issued) {
    return (
      <div className="invoice-generator">
        <p className="invoice-issued">
          Facture <strong>N° {issued.number}</strong>
          <span>
            du {dateFormatter.format(new Date(issued.issuedAt))} · {formatAmount(issued.totalTTC)} TND
          </span>
        </p>
        <a className="primary-button full center" href={pdfHref} target="_blank" rel="noreferrer">
          <Printer size={16} /> Voir / imprimer
        </a>
        <a className="outline-button full center" href={`${pdfHref}?download=1`} download>
          <Download size={16} /> Télécharger le PDF
        </a>
        <p className="admin-invoice-visibility">
          Imprimez en recto-verso : les conditions générales de vente sont au dos de chaque page.
        </p>
      </div>
    )
  }

  if (blocked) {
    return (
      <div className="invoice-generator">
        <p className="admin-empty">{blocked}</p>
      </div>
    )
  }

  const t = preview.totals
  const differs = Math.abs(t.totalTTC - orderTotal) >= 0.001

  function generate() {
    if (!discountValid) {
      setError('Remise invalide.')
      return
    }
    const confirmed = window.confirm(
      `Générer la facture pour ${formatAmount(t.totalTTC)} TND ?\n\nLe numéro est définitif : la facture ne pourra plus être modifiée.`,
    )
    if (!confirmed) return
    setError(null)
    startTransition(async () => {
      const result = await generateInvoiceAction(reference, discountValid ? discount : 0)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="invoice-generator">
      <label className="invoice-discount">
        <span>Remise TTC (facultatif)</span>
        <input
          type="text"
          inputMode="decimal"
          placeholder="0"
          value={discountText}
          onChange={(event) => setDiscountText(event.target.value)}
          disabled={pending}
        />
      </label>

      <dl className="invoice-preview">
        <div>
          <dt>Total HT</dt>
          <dd>{formatAmount(t.totalHT)}</dd>
        </div>
        {t.discountHT > 0 ? (
          <>
            <div>
              <dt>Remise HT</dt>
              <dd>- {formatAmount(t.discountHT)}</dd>
            </div>
            <div>
              <dt>HT après remise</dt>
              <dd>{formatAmount(t.htAfterDiscount)}</dd>
            </div>
          </>
        ) : null}
        {t.tva.map((tva) => (
          <div key={tva.rate}>
            <dt>TVA {Math.round(tva.rate * 100)} %</dt>
            <dd>{formatAmount(tva.amount)}</dd>
          </div>
        ))}
        {deliveryTTC > 0 ? (
          <div>
            <dt>Livraison (HT + TVA 7 %)</dt>
            <dd>
              {formatAmount(t.deliveryHT)} + {formatAmount(t.deliveryTVA)}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Timbre fiscal</dt>
          <dd>{formatAmount(t.timbre)}</dd>
        </div>
        <div className="invoice-preview-total">
          <dt>Total TTC</dt>
          <dd>{formatAmount(t.totalTTC)} TND</dd>
        </div>
      </dl>

      {differs ? (
        <p className="invoice-warning">
          La commande totalise {formatAmount(orderTotal)} TND : la facture sera de{' '}
          {formatAmount(t.totalTTC)} TND.
        </p>
      ) : null}

      {error ? <p className="field-error">{error}</p> : null}

      <button type="button" className="primary-button full center" onClick={generate} disabled={pending || !discountValid}>
        <FilePlus2 size={16} /> {pending ? 'Génération…' : 'Générer la facture'}
      </button>
    </div>
  )
}
