import { limits } from '../limits.ts'
import { useLabel } from '../photos/useLabel.ts'
import { Capture } from '../photos/Capture.tsx'
import { CategoryField } from './Catalogue.tsx'
import { Feedback, type UI } from '../ui.tsx'
import { useState, type FormEvent } from 'react'
import { ArrowRight, Camera, Minus, Plus, Package } from 'lucide-react'
import {
  cleanText,
  findCode,
  isShared,
  findName,
  similarNames,
  type Product,
  errorCode,
  money,
  unitPrice,
  whole,
  type Change,
  type Mode,
} from '../inventory.ts'
import { ProductRow } from './ProductRow.tsx'
import type { Selection } from '../navigation.ts'

export function Entry({
  t,
  lang,
  mode,
  selection,
  items,
  useExisting,
  saving,
  offline,
  save,
  cancel,
}: UI & {
  mode: Mode
  items: Product[]
  useExisting: (p: Product, quantity: string) => void
  selection: Selection
  saving: boolean
  offline: boolean
  save: (change: Change) => Promise<void>
  cancel: () => void
}) {
  const { item, input } = selection
  const sell = mode === 'sell'
  const [name, setName] = useState(selection.name ?? '')
  const [category, setCategory] = useState('')
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState(selection.quantity ?? (sell ? '1' : ''))
  const [picture, setPicture] = useState(input)
  const { reading, name: labelName } = useLabel(!item ? picture?.photo : undefined)
  const [takingPhoto, setTakingPhoto] = useState(false)
  const [code, setCode] = useState(input?.code ?? '')
  const [byCase, setByCase] = useState(!!selection.carton)
  const [error, setError] = useState('')
  const [previousCents, setPreviousCents] = useState(item?.cents)

  const cents = item?.cents ?? unitPrice(price)
  const pack = item?.carton?.units
  const perCase = byCase ? (pack ?? 0) : 1
  const count = whole(qty)
  const quantity = (count ?? 0) * perCase
  const base = item?.count ?? 0
  const after = base + (sell ? -quantity : quantity)
  const unitCode = code.trim()
  const claimed = item ? undefined : (findCode(items, unitCode) ?? findName(items, name))
  const blockedCode = !item && !!unitCode && isShared(items, unitCode)
  const matches = item
    ? []
    : claimed
      ? [claimed]
      : similarNames(
          items.filter((p) => !p.archived),
          name,
        )
  function changeUnit(next: boolean) {
    if (next !== byCase) {
      setQty('')
      setByCase(next)
    }
  }
  const validQuantity =
    quantity > 0 && Number.isSafeInteger(quantity) && Number.isSafeInteger(after) && after >= 0
  const total = cents && validQuantity ? cents * quantity : null
  const valid =
    !takingPhoto &&
    !reading &&
    total !== null &&
    Number.isSafeInteger(total) &&
    !blockedCode &&
    !claimed &&
    !!(item || name.trim())
  const photo = item?.photo ?? picture?.photo
  const units = quantity === 1 ? t('unité', 'unit') : t('unités', 'units')
  function submitLabel() {
    if (saving) return t('Enregistrement…', 'Saving…')
    if (!valid) return t('Confirmer', 'Confirm')
    const reconfirm = error === 'changed'
    const amount = `${quantity} ${units}`
    if (!sell) return (reconfirm ? t('Confirmer', 'Confirm') : t('Ajouter', 'Add')) + ' ' + amount
    const action = reconfirm ? t('Confirmer la vente de', 'Confirm sale of') : t('Vendre', 'Sell')
    return `${action} ${amount} · ${money(total, lang)}`
  }
  function saveError() {
    if (error === 'changed') {
      if (previousCents && item && previousCents !== item.cents) {
        const from = money(previousCents, lang)
        const to = money(item.cents, lang)
        return t(
          `Le prix est passé de ${from} à ${to}. Vérifiez le total puis confirmez à nouveau.`,
          `Price changed from ${from} to ${to}. Review the total and confirm again.`,
        )
      }
      return t(
        `Stock modifié. Il reste ${base} en stock. Vérifiez puis confirmez à nouveau.`,
        `Stock changed. ${base} now available. Review and confirm again.`,
      )
    }
    if (error === 'reference')
      return t(
        'Référence modifiée. Identifiez à nouveau le produit.',
        'The reference changed. Identify the product again.',
      )
    if (error === 'duplicate')
      return t(
        'Nom ou code déjà utilisé. Vérifiez le produit.',
        'Name or code already in use. Check the product.',
      )
    if (error === 'storage')
      return t(
        'Stock inchangé. Autorisez le stockage du site ou libérez de l’espace, puis réessayez.',
        'Stock unchanged. Allow site storage or free up space, then try again.',
      )
    if (error === 'offline')
      return t(
        'Enregistrement impossible. Vérifiez la connexion et le stockage du navigateur puis réessayez.',
        'Could not prepare this change. Check your connection and browser storage, then retry.',
      )
    return t(
      'Stock modifié ou saisie invalide. Revenez à l’inventaire et vérifiez.',
      'Stock changed or input invalid. Return to inventory and check.',
    )
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (offline || saving || !valid || !cents || error === 'reference') return
    const target = item
      ? {
          id: item.id,
          cents,
          expectedCount: base,
          referenceVersion: item.referenceVersion,
        }
      : {
          create: {
            photo: picture?.photo,
            signature: picture?.signature,
            labelName,
            code: unitCode || undefined,
            name: name.trim(),
            category: cleanText(category) || undefined,
            cents,
          },
        }
    try {
      await save({
        key: crypto.randomUUID(),
        mode,
        target,
        quantity,
        cases: byCase && count ? count : undefined,
      })
    } catch (e) {
      setPreviousCents(item?.cents)
      setError(errorCode(e))
    }
  }
  return (
    <form
      className={sell ? 'entry' : 'entry receipt'}
      data-dirty={
        !!(
          name ||
          category ||
          price ||
          qty !== (sell ? '1' : '') ||
          code !== (input?.code ?? '') ||
          picture?.photo
        )
      }
      onSubmit={submit}
      onChange={() => {
        if (error && error !== 'reference' && error !== 'changed') setError('')
      }}
    >
      <fieldset disabled={saving}>
        {takingPhoto ? (
          <>
            <Capture
              t={t}
              photoOnly
              retake={!!photo}
              onResult={(data) => {
                setPicture(data)
                setTakingPhoto(false)
              }}
            />
            <button type="button" className="link" onClick={() => setTakingPhoto(false)}>
              {t('Annuler', 'Cancel')}
            </button>
          </>
        ) : (
          <>
            <div className={!photo ? 'hero compact' : 'hero'}>
              {photo ? <img src={photo} alt={item?.name ?? name} /> : <Package size={32} />}
              <button type="button" className="replace" onClick={cancel}>
                {t('Changer', 'Change')}
              </button>
            </div>
            {!item && (
              <button type="button" className="link" onClick={() => setTakingPhoto(true)}>
                <Camera size={18} />
                {photo ? t('Reprendre', 'Retake photo') : t('Ajouter une photo', 'Add photo')}
              </button>
            )}
          </>
        )}
        {selection.scannedCode && (code || item) && (
          <small className="scan-result" role="status">
            {t('Code lu', 'Code scanned')}
          </small>
        )}
        {(code || item?.code || selection.carton) && (
          <div className="between">
            <small className="code">
              {selection.carton ? item?.carton?.code : (item?.code ?? code)}
            </small>
            {!item && code && (
              <button type="button" className="link" onClick={() => setCode('')}>
                {t('Retirer le code', 'Remove code')}
              </button>
            )}
          </div>
        )}
        {item ? (
          <>
            <h2>{item.name}</h2>
            <p>
              {money(item.cents, lang)} {t('l’unité', 'per item')}
              {' · ' + base + ' ' + t('en stock', 'in stock')}
            </p>
          </>
        ) : (
          <label>
            {t('Nom du produit', 'Product name')}
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={limits.productName}
              placeholder={t('Huile d’olive 500 ml', 'Olive oil 500 ml')}
            />
          </label>
        )}
        {reading && <small role="status">{t('Lecture de l’étiquette…', 'Reading label…')}</small>}
        {(item?.labelName || labelName) && (
          <small>
            {t('Sur l’étiquette', 'On the label')} · {item?.labelName ?? labelName}
          </small>
        )}
        {matches.length > 0 && (
          <section className="matches">
            <small>
              {claimed?.archived
                ? t(
                    'Produit archivé. Restaurez-le avant de continuer.',
                    'Archived product. Restore it before continuing.',
                  )
                : claimed
                  ? t(
                      'Produit existant. Sélectionnez-le pour le réapprovisionner.',
                      'This product already exists. Select it to receive more.',
                    )
                  : t('Produit similaire. Vérifiez le format.', 'Similar product. Check the size.')}
            </small>
            {matches.map((p) => (
              <ProductRow
                key={p.id}
                t={t}
                lang={lang}
                item={p}
                disabled={p.archived}
                choose={() => useExisting(p, qty)}
              />
            ))}
          </section>
        )}
        {!item && <CategoryField items={items} value={category} change={setCategory} t={t} />}
        {blockedCode && (
          <p className="error" role="alert">
            {t(
              'Code partagé ou déjà attribué. Vérifiez le produit.',
              'Shared or assigned code. Check the product.',
            )}
          </p>
        )}
        {!sell && !!pack && (
          <div className="pair">
            {[false, true].map((cases) => (
              <button
                type="button"
                key={String(cases)}
                aria-pressed={byCase === cases}
                className={byCase === cases ? 'primary' : 'secondary'}
                onClick={() => changeUnit(cases)}
              >
                {cases ? t('Cartons', 'Cases') + ' × ' + pack : t('Unités', 'Units')}
              </button>
            ))}
          </div>
        )}
        {sell ? (
          <div className="between quantity">
            <label htmlFor="qty">{t('Quantité', 'Quantity')}</label>
            <div className="stepper">
              <button
                type="button"
                aria-label={t('Diminuer', 'Decrease')}
                disabled={quantity <= 1}
                onClick={() => setQty(String(quantity - 1))}
              >
                <Minus />
              </button>
              <input id="qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
              <button
                type="button"
                aria-label={t('Augmenter', 'Increase')}
                disabled={quantity >= base}
                onClick={() => setQty(String(quantity + 1))}
              >
                <Plus />
              </button>
            </div>
          </div>
        ) : (
          <div className={item ? '' : 'pair'}>
            <label>
              {byCase ? t('Cartons reçus', 'Cases received') : t('Quantité reçue', 'Units received')}
              <input
                required
                inputMode="numeric"
                value={qty}
                autoFocus={!!item}
                placeholder="0"
                onChange={(e) => setQty(e.target.value)}
              />
            </label>
            {!item && (
              <label>
                {t('Prix unitaire (€)', 'Unit price (€)')}
                <input
                  required
                  inputMode="decimal"
                  value={price}
                  placeholder={t('0,00', '0.00')}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
            )}
          </div>
        )}
        {byCase && validQuantity && (
          <p>
            {count} × {perCase} = {quantity} {units}
          </p>
        )}
        {!item && price && !cents && (
          <p role="alert" className="error">
            {t(
              'Prix positif, deux décimales maximum.',
              'Enter a positive price with up to two decimals.',
            )}
          </p>
        )}
        {qty && !validQuantity && (
          <p className="error" role="alert">
            {after < 0
              ? t('Stock insuffisant.', 'Insufficient stock.')
              : t('Saisissez un nombre entier positif.', 'Enter a positive whole number.')}
          </p>
        )}
        {!sell && valid && <small>Total · {money(total, lang)}</small>}
        {!claimed && (
          <div className="balance between" aria-live="polite" aria-atomic="true">
            <span>
              {sell
                ? t('Stock après vente', 'After sale')
                : t('Stock après réception', 'After delivery')}
            </span>
            <span>
              <span className="current">{base}</span>{' '}
              <ArrowRight size={18} aria-label={t('puis', 'then')} />
              <b>{validQuantity ? after : '—'}</b>
            </span>
          </div>
        )}
        {error && !(error === 'changed' && qty && !validQuantity) && <Feedback>{saveError()}</Feedback>}
      </fieldset>
      <footer>
        <button className="primary" disabled={!valid || offline || saving || error === 'reference'}>
          {submitLabel()}
        </button>
      </footer>
    </form>
  )
}
