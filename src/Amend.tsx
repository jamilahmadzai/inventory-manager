import { limits } from './limits.ts'
import { Feedback } from './Feedback.tsx'
import { useState } from 'react'
import { errorCode, money, unitPrice, whole, type Product, type Adjustment } from './inventory.ts'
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
  function validationMessage() {
    if (!text) return ''
    if (price) {
      if (!usable)
        return t(
          'Saisissez un prix positif avec deux décimales au maximum, par exemple 6,50 €.',
          'Enter a positive price with up to two decimals, for example 6.50.',
        )
      return value === item.cents
        ? t('Ce prix est déjà appliqué.', 'This is already the current price.')
        : ''
    }
    if (value !== null && value < 0)
      return t(
        'Stock insuffisant. Maximum autorisé : ' + item.count + '.',
        'Insufficient stock. You can remove up to ' + item.count + ' units.',
      )
    if (!usable)
      return bulk
        ? t('Saisissez un nombre entier positif valide.', 'Enter a valid positive whole number.')
        : t('Saisissez un nombre entier positif ou zéro.', 'Enter a whole number or zero.')
    return value === item.count
      ? t('Le stock est déjà à ce niveau.', 'The stock count is unchanged.')
      : ''
  }
  const problem = validationMessage()
  const quantityLabel = removing
    ? t('Quantité à retirer', 'Units to remove')
    : t('Quantité à ajouter', 'Units to add')
  const action = removing ? t('Retirer', 'Remove') : t('Ajouter', 'Add')
  const unit = units === 1 ? t('unité', 'unit') : t('unités', 'units')
  return (
    <form
      className="entry"
      data-dirty={!!(text || reason)}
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
          setError(errorCode(e))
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
            aria-invalid={!!problem}
            aria-describedby={problem ? 'value-problem' : undefined}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
          />
        </label>
        {problem && (
          <p id="value-problem" className="error" role="alert">
            {problem}
          </p>
        )}
        {!price && (
          <label>
            {t('Motif de la correction', 'Reason for correction')}
            <input
              required
              maxLength={limits.reason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        )}
        {usable && !problem && (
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
          <Feedback>
            {error === 'changed'
              ? t(
                  'Stock ou prix modifié. Vérifiez les nouvelles valeurs puis confirmez à nouveau.',
                  'Stock or price changed. Review the new values and confirm again.',
                )
              : error === 'storage'
                ? t(
                    'Stockage du site indisponible. Libérez de l’espace puis réessayez.',
                    'Site storage unavailable. Free up space and try again.',
                  )
                : error === 'offline'
                  ? t(
                      'Enregistrement impossible. Vérifiez la connexion puis réessayez.',
                      'Could not prepare the change. Check your connection and try again.',
                    )
                  : error === 'forbidden'
                    ? t('Accès refusé.', 'Access denied.')
                    : t(
                        'Vérifiez les données actuelles avant de réessayer.',
                        'Check the latest product details before trying again.',
                      )}
          </Feedback>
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
