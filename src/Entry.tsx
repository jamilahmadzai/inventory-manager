import { useRef, useState, type FormEvent } from 'react'
import { readImage } from './photos.ts'
import { Camera, ArrowRight, Minus, Plus, Package } from 'lucide-react'
import {
  codeKey,
  findCode,
  isShared,
  normalized,
  similarNames,
  type Product,
  InventoryError,
  money,
  unitPrice,
  whole,
  type Change,
  type Mode,
} from './inventory.ts'
import { ProductRow, type UI, type Selection } from './shared.tsx'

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
  useExisting: (p: Product) => void
  selection: Selection
  saving: boolean
  offline: boolean
  save: (change: Change) => Promise<void>
  cancel: () => void
}) {
  const { item, input } = selection
  const sell = mode === 'sell'
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState(sell ? '1' : '')
  const [code, setCode] = useState(input?.code ?? '')
  const [byCase, setByCase] = useState(!!selection.carton)
  const [caseCode, setCaseCode] = useState('')
  const casePicker = useRef<HTMLInputElement>(null)
  const [readingCase, setReadingCase] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const [size, setSize] = useState('')
  const [error, setError] = useState('')
  const [previous, setPrevious] = useState(item)
  const locked = useRef(false)

  const cents = item?.cents ?? unitPrice(price)
  const unitCode = item?.code ?? code.trim()
  const caseSize = whole(size)
  const linking = Boolean(size || caseCode.trim())
  const validCase =
    !linking ||
    (caseSize &&
      caseSize >= 2 &&
      unitCode &&
      caseCode.trim() &&
      codeKey(unitCode) !== codeKey(caseCode.trim()))
  const pack = item?.carton?.units ?? (validCase ? caseSize : null)
  const perCase = byCase ? (pack ?? 0) : 1
  const count = whole(qty)
  const quantity = (count ?? 0) * perCase
  const base = item?.count ?? 0
  const after = base + (sell ? -quantity : quantity)
  const claimed =
    !item && (findCode(items, code.trim()) ?? items.find((p) => normalized(p.name) === normalized(name)))
  const blockedCode =
    (!item && code.trim() && isShared(items, code.trim())) ||
    (caseCode.trim() && (isShared(items, caseCode.trim()) || findCode(items, caseCode.trim())))
  const matches = item ? [] : claimed ? [claimed] : similarNames(items, name)
  function changeUnit(next: boolean) {
    if (next !== byCase) {
      setQty('')
      setByCase(next)
    }
  }
  const validQuantity =
    count && quantity > 0 && Number.isSafeInteger(quantity) && Number.isSafeInteger(after) && after >= 0
  const valid =
    !readingCase &&
    !unreadable &&
    validQuantity &&
    cents &&
    Number.isSafeInteger(quantity * cents) &&
    validCase &&
    !blockedCode &&
    !claimed &&
    (item || name.trim())
  const photo = item?.photo ?? input?.photo
  const units = quantity === 1 ? t('unité', 'unit') : t('unités', 'units')
  async function readCase(file: File) {
    setReadingCase(true)
    setUnreadable(false)
    changeUnit(false)
    setCaseCode('')
    try {
      const data = await readImage(file)
      if (data.code) setCaseCode(data.code)
      else setUnreadable(true)
    } catch {
      setUnreadable(true)
    } finally {
      setReadingCase(false)
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (locked.current || offline || saving || !valid || !cents || error === 'reference') return
    locked.current = true
    const carton = caseSize ? { code: caseCode.trim(), units: caseSize } : undefined
    const target = item
      ? {
          id: item.id,
          cents,
          expectedCount: base,
          referenceVersion: item.referenceVersion,
          linkCarton: carton,
        }
      : { create: { ...input, code: code.trim() || undefined, name: name.trim(), cents, carton } }
    try {
      await save({
        key: crypto.randomUUID(),
        mode,
        target,
        quantity,
        cases: byCase ? count! : undefined,
      })
    } catch (e) {
      setPrevious(item)
      locked.current = false
      setError(e instanceof InventoryError ? e.message : 'storage')
    }
  }
  return (
    <form
      className={sell ? 'entry' : 'entry receipt'}
      onSubmit={submit}
      onChange={() => {
        if (error && error !== 'reference' && error !== 'changed') setError('')
      }}
    >
      <fieldset disabled={saving || readingCase}>
        <div className={!sell && !photo ? 'hero compact' : 'hero'}>
          {photo ? <img src={photo} alt={item?.name ?? name} /> : <Package size={sell ? 52 : 32} />}
          <button type="button" className="replace" onClick={cancel}>
            {t('Changer', 'Change')}
          </button>
        </div>
        {(input?.code || item?.code) && (
          <small className="code">
            {selection.carton ? item?.carton?.code : (item?.code ?? input?.code)}
          </small>
        )}
        {input?.code && code && (
          <small>
            {t(
              'Ce code doit identifier un seul format. S’il est partagé, effacez-le dans les codes ci-dessous.',
              'Only use a code unique to this size. Clear a shared code in the optional fields below.',
            )}
          </small>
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
              maxLength={120}
              placeholder={t('Huile d’olive 500 ml', 'Olive oil 500 ml')}
            />
          </label>
        )}
        {matches.length > 0 && (
          <section className="matches">
            <small>
              {claimed
                ? t(
                    'Produit existant. Sélectionnez-le pour le réapprovisionner.',
                    'This product already exists. Select it to receive more.',
                  )
                : t('Produit similaire. Vérifiez le format.', 'Similar product. Check the size.')}
            </small>
            {matches.map((p) => (
              <ProductRow key={p.id} t={t} lang={lang} item={p} choose={() => useExisting(p)} />
            ))}
          </section>
        )}
        {!sell && !item?.carton && (!item || item.code) && (
          <details>
            <summary>
              {item
                ? t('Associer un carton', 'Link a case')
                : t('Codes et carton (facultatif)', 'Unit and case codes (optional)')}
            </summary>
            {!item && (
              <label>
                {t('Code unitaire', 'Individual code')}
                <input
                  value={code}
                  maxLength={1024}
                  onChange={(e) => {
                    setCode(e.target.value)
                    changeUnit(false)
                  }}
                />
              </label>
            )}
            <div className="pair">
              <label>
                {t('Code carton', 'Case code')}
                <input
                  maxLength={1024}
                  value={caseCode}
                  onChange={(e) => {
                    setUnreadable(false)
                    setCaseCode(e.target.value)
                    changeUnit(false)
                  }}
                />
              </label>
              <label>
                {t('Unités par carton', 'Units per case')}
                <input
                  inputMode="numeric"
                  value={size}
                  onChange={(e) => {
                    setSize(e.target.value)
                    changeUnit(false)
                  }}
                />
              </label>
            </div>
            <input
              ref={casePicker}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void readCase(file)
              }}
            />
            <button type="button" className="link" onClick={() => casePicker.current?.click()}>
              <Camera size={19} />
              {readingCase
                ? t('Lecture…', 'Reading…')
                : t('Photo du code carton', 'Read case code from photo')}
            </button>
            {unreadable && (
              <p role="alert" className="error">
                {t(
                  'Code illisible. Saisissez-le ou effacez le carton.',
                  'No readable code. Type it or clear case details.',
                )}
              </p>
            )}
            <small>
              {t(
                'Format inconnu ? Laissez les deux champs du carton vides et comptez les unités.',
                'Unknown pack size? Leave both case fields blank and enter individual units.',
              )}
            </small>
            {(linking || unreadable) && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setUnreadable(false)
                  setSize('')
                  setCaseCode('')
                  changeUnit(false)
                }}
              >
                {t('Effacer le carton', 'Clear case details')}
              </button>
            )}
          </details>
        )}
        {blockedCode ? (
          <p className="error" role="alert">
            {t(
              'Code partagé ou déjà attribué. Vérifiez le produit.',
              'Shared or assigned code. Check the product.',
            )}
          </p>
        ) : (
          !validCase && (
            <p className="error" role="alert">
              {t(
                'Indiquez deux codes différents et au moins 2 unités par carton.',
                'Use two distinct codes and at least 2 units per case.',
              )}
            </p>
          )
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
        {!sell && valid && <small>Total · {money(cents! * quantity, lang)}</small>}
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
        {error && !(error === 'changed' && qty && !validQuantity) && (
          <p role="alert" className="error">
            {error === 'changed'
              ? previous && item && previous.cents !== item.cents
                ? t(
                    'Le prix est passé de ' +
                      money(previous.cents, lang) +
                      ' à ' +
                      money(item.cents, lang) +
                      '. Vérifiez le total puis confirmez à nouveau.',
                    'Price changed from ' +
                      money(previous.cents, lang) +
                      ' to ' +
                      money(item.cents, lang) +
                      '. Review the total and confirm again.',
                  )
                : t(
                    'Stock modifié. Il reste ' + base + ' en stock. Vérifiez puis confirmez à nouveau.',
                    'Stock changed. ' + base + ' now available. Review and confirm again.',
                  )
              : error === 'reference'
                ? t(
                    'Référence modifiée. Identifiez à nouveau le produit.',
                    'The reference changed. Identify the product again.',
                  )
                : error === 'duplicate'
                  ? t(
                      'Nom ou code déjà utilisé. Vérifiez le produit.',
                      'Name or code already in use. Check the product.',
                    )
                  : error === 'storage' || error === 'offline'
                    ? t(
                        'Enregistrement impossible. Vérifiez la connexion et le stockage du navigateur puis réessayez.',
                        'Could not prepare this change. Check your connection and browser storage, then retry.',
                      )
                    : t(
                        'Stock modifié ou saisie invalide. Revenez à l’inventaire et vérifiez.',
                        'Stock changed or input invalid. Return to inventory and check.',
                      )}
          </p>
        )}
      </fieldset>
      <footer>
        <button className="primary" disabled={!valid || offline || saving || error === 'reference'}>
          {saving
            ? t('Enregistrement…', 'Saving…')
            : !valid
              ? t('Confirmer', 'Confirm')
              : sell
                ? (error === 'changed'
                    ? t('Confirmer la vente de', 'Confirm sale of')
                    : t('Vendre', 'Sell')) +
                  ' ' +
                  quantity +
                  ' ' +
                  units +
                  ' · ' +
                  money(cents! * quantity, lang)
                : (error === 'changed' ? t('Confirmer', 'Confirm') : t('Ajouter', 'Add')) +
                  ' ' +
                  quantity +
                  ' ' +
                  units}
        </button>
      </footer>
    </form>
  )
}
