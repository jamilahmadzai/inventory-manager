import { useState } from 'react'
import { money, unitPrice, whole, type Product, type Adjustment } from './inventory.ts'
import type { UI } from './shared.tsx'

export type BulkMode = 'add' | 'remove'

export function Amend({
  bulk,
  item,
  t,
  lang,
  save,
  saving,
  offline,
}: UI & {
  bulk?: BulkMode
  item: Product
  save: (a: Adjustment) => Promise<void>
  saving: boolean
  offline: boolean
}) {
  const [kind, setKind] = useState<'correction' | 'price'>(bulk ? 'correction' : 'price')
  const [text, setText] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  const price = kind === 'price'
  const units = whole(text)
  const removing = bulk === 'remove'
  // Convert the relative change to a counted balance. The server requires the
  // same starting count and price, so a concurrent sale triggers fresh review.
  const projected = units === null ? null : item.count + (removing ? -units : units)
  const value = bulk ? projected : price ? unitPrice(text) : text.trim() === '0' ? 0 : units
  const usable = value !== null && Number.isSafeInteger(value) && value >= 0
  const valid =
    !offline && usable && (price ? value !== item.cents : value !== item.count && !!reason.trim())
  const quantityLabel = removing
    ? t('Quantité à retirer', 'Units to remove')
    : t('Quantité à ajouter', 'Units to add')
  const action = removing ? t('Retirer', 'Remove') : t('Ajouter', 'Add')
  const unit = units === 1 ? t('unité', 'unit') : t('unités', 'units')
  return (
    <form
      className="entry"
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving || !valid || value === null) return
        const base = {
          key: crypto.randomUUID(),
          id: item.id,
          count: item.count,
          cents: item.cents,
          value,
        }
        try {
          await save(
            price ? { ...base, kind: 'price' } : { ...base, kind: 'correction', reason: reason.trim() },
          )
        } catch (e) {
          setError((e as Error).message)
        }
      }}
    >
      <fieldset disabled={saving}>
        <h2>{item.name}</h2>
        <p>
          {item.count} {t('en stock', 'in stock')} · {money(item.cents, lang)}
        </p>
        {!bulk && (
          <div className="pair">
            {(['price', 'correction'] as const).map((type) => (
              <button
                type="button"
                aria-pressed={kind === type}
                className={kind === type ? 'primary' : 'secondary'}
                key={type}
                onClick={() => {
                  setKind(type)
                  setText('')
                  setError('')
                }}
              >
                {type === 'price' ? t('Prix', 'Price') : t('Stock', 'Stock')}
              </button>
            ))}
          </div>
        )}
        <label>
          {bulk
            ? quantityLabel
            : price
              ? t('Nouveau prix unitaire (€)', 'New unit price (€)')
              : t('Quantité réelle', 'Actual count')}
          <input
            required
            inputMode={price ? 'decimal' : 'numeric'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {bulk && text && !usable && (
          <p role="alert" className="error">
            {value !== null && value < 0
              ? t(
                  'Stock insuffisant. Maximum autorisé : ' + item.count + '.',
                  'Insufficient stock. You can remove up to ' + item.count + ' units.',
                )
              : t('Saisissez un nombre entier positif valide.', 'Enter a valid positive whole number.')}
          </p>
        )}
        {!price && (
          <label>
            {t('Motif de la correction', 'Reason for correction')}
            <input required maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        {usable && (
          <div className="balance between" aria-live="polite" aria-atomic="true">
            <span>
              {bulk
                ? t('Nouveau stock', 'Stock after change')
                : price
                  ? t('Prix', 'Price')
                  : t('Stock', 'Stock')}
            </span>
            <strong>
              {price ? money(item.cents, lang) : item.count} → {price ? money(value, lang) : value}
            </strong>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error === 'changed'
              ? t(
                  'Stock ou prix modifié. Vérifiez les nouvelles valeurs puis confirmez à nouveau.',
                  'Stock or price changed. Review the new values and confirm again.',
                )
              : error === 'forbidden'
                ? t('Accès refusé.', 'Access denied.')
                : t(
                    'Vérifiez les données actuelles avant de réessayer.',
                    'Check the latest product details before trying again.',
                  )}
          </p>
        )}
      </fieldset>
      <footer>
        <button disabled={saving || !valid} className="primary">
          {saving
            ? t('Enregistrement…', 'Saving…')
            : bulk
              ? usable
                ? action + ' ' + units + ' ' + unit
                : action
              : price
                ? t('Modifier le prix', 'Update price')
                : t('Confirmer la correction', 'Confirm correction')}
        </button>
      </footer>
    </form>
  )
}
