import { useState } from 'react'
import { Search, Plus } from 'lucide-react'
import { codeKey, findCode, isShared, normalized, type Mode, type Product } from './inventory.ts'
import { candidates, type Input } from './photos.ts'
import { Capture } from './Capture.tsx'
import { ProductRow, type UI, type Selection } from './shared.tsx'

export function Identify({
  t,
  lang,
  mode,
  items,
  select,
  examples,
  previousCode,
}: UI & {
  items: Product[]
  mode: Mode
  select: (s: Selection) => void
  examples?: boolean
  previousCode?: string
}) {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Input>()
  const [error, setError] = useState<'shared' | 'carton' | 'unknown' | 'empty'>()
  const [query, setQuery] = useState('')
  const sell = mode === 'sell'
  function identify(input: Input, live = false) {
    setError(undefined)
    setPending(undefined)
    setQuery('')
    if (input.code) {
      if (isShared(items, input.code)) {
        setError('shared')
        return
      }
      const item = findCode(items, input.code)
      const carton = codeKey(item?.carton?.code) === codeKey(input.code)
      if (carton && sell) {
        setError('carton')
        return
      }
      if (item) {
        if (sell && !item.count) {
          setError('empty')
          return
        }
        select({ item, carton, scannedCode: live ? input.code : undefined })
        return
      }
      if (sell) {
        setError('unknown')
        return
      }
      select({ input })
    } else if (!sell && !items.length) select({ input })
    else setPending(input)
  }
  const results = query.trim()
    ? items.filter(
        (p) =>
          normalized(p.name).includes(normalized(query)) || codeKey(p.code) === codeKey(query.trim()),
      )
    : pending?.signature
      ? candidates(items, pending.signature)
      : items
  return (
    <>
      <Capture
        t={t}
        examples={examples}
        onResult={identify}
        previousCode={previousCode}
        onBusy={(v) => {
          setBusy(v)
          if (v) {
            setPending(undefined)
            setError(undefined)
          }
        }}
      />
      {error && (
        <p className="error" role="alert">
          {
            {
              empty: t('Produit épuisé. Aucun article vendu.', 'Sold out. No sale recorded.'),
              shared: t(
                'Code partagé. Recherchez le produit par nom ou utilisez une autre photo.',
                'Shared code. Search by name or use a different picture.',
              ),
              carton: t(
                'Code carton. Scannez une seule unité pour la vente.',
                'Case code. Scan one individual item for a sale.',
              ),
              unknown: t(
                'Code inconnu. Recherchez le produit ou scannez une autre unité.',
                'Unknown code. Search for the item or scan another unit.',
              ),
            }[error]
          }
        </p>
      )}
      {pending && (
        <div className="review">
          <img src={pending.photo} alt="" />
          <strong>
            {t(
              'Vérifiez le produit et le format avant de choisir.',
              'Check product and size before selecting.',
            )}
          </strong>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (query.trim()) identify({ code: query.trim() })
        }}
      >
        <label className="search">
          <Search />
          <input
            disabled={busy}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Nom ou code', 'Name or code')}
            aria-label={t('Nom ou code', 'Name or code')}
          />
        </label>
        {query.trim() && (
          <button className="link" disabled={busy}>
            {t('Utiliser comme code', 'Use as code')}
          </button>
        )}
      </form>
      {pending && !query.trim() && (
        <h3>
          {results.length
            ? t('Correspondances possibles', 'Possible matches')
            : t('Aucune suggestion', 'No suggestions')}
        </h3>
      )}
      {pending && !query.trim() && !results.length && (
        <p>
          {t(
            'Essayez une photo de face, un code ou le nom du produit.',
            'Try a front view, a code or the product name.',
          )}
        </p>
      )}
      {results.map((item) => (
        <ProductRow
          key={item.id}
          item={item}
          t={t}
          lang={lang}
          disabled={busy || (sell && !item.count)}
          choose={() => select({ item })}
        />
      ))}
      {pending && (
        <button
          className="link"
          onClick={() => {
            setPending(undefined)
            setQuery('')
          }}
        >
          {t('Aucun de ces produits', 'None of these')}
        </button>
      )}
      {!sell && (
        <button className="link" disabled={busy} onClick={() => select({ input: pending })}>
          <Plus />
          {t('Nouveau produit', 'New product')}
        </button>
      )}
    </>
  )
}
