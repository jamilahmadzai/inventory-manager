import { Fragment, useMemo, useState } from 'react'
import { limits } from '../limits.ts'
import { Search, Plus } from 'lucide-react'
import {
  codeKey,
  findCode,
  isShared,
  searchName,
  productNames,
  searchProducts,
  type Mode,
  type Product,
} from '../inventory.ts'
import type { Input } from '../photos/camera.ts'
import { candidates, nearWord, refine, strongMatch, withLabel } from '../photos/matching.ts'
import { useVision } from '../photos/useVision.ts'
import { useLabel } from '../photos/useLabel.ts'
import { Capture } from '../photos/Capture.tsx'
import { ProductRow } from './ProductRow.tsx'
import type { Selection } from '../navigation.ts'
import type { UI } from '../ui.tsx'

// Prefer exact name, label and code results. Fuzzy results always need a tap.
function searchSuggestions(items: Product[], text: string) {
  const results = searchProducts(items, text)
  if (results.length || text.length < 5) return results
  const terms = searchName(text).split(' ')
  return items.filter((item) =>
    productNames(item).some((name) => {
      const words = searchName(name).split(' ')
      return terms.every((term) => words.some((word) => nearWord(term, word)))
    }),
  )
}

export function Identify({
  t,
  lang,
  mode,
  items,
  select,
  previousCode,
  initialQuery,
}: UI & {
  items: Product[]
  mode: Mode
  select: (s: Selection) => void
  previousCode?: string
  initialQuery?: string
}) {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Input>()
  const [attempt, setAttempt] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [error, setError] = useState<'archived' | 'shared' | 'carton' | 'unknown' | 'empty'>()
  const [query, setQuery] = useState(initialQuery ?? '')
  const sell = mode === 'sell'
  const active = useMemo(() => items.filter((p) => !p.archived), [items])
  const text = query.trim()
  function identify(input: Input, live = false) {
    setError(undefined)
    if (!input.code) setDismissed(false)
    setQuery('')
    if (input.code) {
      if (isShared(items, input.code)) {
        setError('shared')
        return
      }
      const item = findCode(items, input.code)
      const carton = codeKey(item?.carton?.code) === codeKey(input.code)
      if (item?.archived) {
        setError('archived')
        return
      }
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
      select({ input, scannedCode: live ? input.code : undefined })
    } else if (!sell && !active.length) select({ input })
    else setPending(input)
  }
  const photo = !text && !dismissed ? pending : undefined
  const visual = useMemo(
    () => (photo?.signature ? candidates(active, photo.signature) : []),
    [active, photo],
  )
  const similar = visual.length > 1 && visual[0].score - visual[1].score < 0.06
  const { reading, label, unavailable } = useLabel(photo?.photo, attempt)
  const { checking, scores, conflicts, incomplete } = useVision(photo, active, visual, attempt)
  const limited = incomplete || unavailable
  const photoReady = photo && !checking && !reading
  const matches = photoReady ? withLabel(active, refine(active, visual, scores), label, conflicts) : []
  const weak = matches.findIndex((m) => m.label !== true && m.score < strongMatch)
  const results = text
    ? searchSuggestions(active, text)
    : pending?.signature
      ? matches.map((match) => match.p)
      : active
  function choose(item: Product) {
    if (text && findCode([item], text)) identify({ code: text })
    else if (!sell || item.count) select({ item })
    else setError('empty')
  }
  function submitSearch() {
    if (!text || busy) return
    if (findCode(items, text) || isShared(items, text)) return identify({ code: text })
    const queryName = searchName(text)
    const exact = results.filter((p) => productNames(p).some((value) => searchName(value) === queryName))
    const names = results.filter((p) =>
      productNames(p).some((value) => searchName(value).includes(queryName)),
    )
    if (exact.length === 1) choose(exact[0])
    else if (names.length === 1) choose(names[0])
    // Partial codes and ambiguous names require a deliberate selection.
  }
  return (
    <>
      <Capture
        t={t}
        onResult={identify}
        retake={!!pending}
        previousCode={previousCode}
        onBusy={(v) => {
          setBusy(v)
          if (v) setError(undefined)
        }}
      />
      {error && (
        <p className="error" role="alert">
          {
            {
              archived: t(
                'Produit archivé. Restaurez-le avant de continuer.',
                'Archived product. Restore it before continuing.',
              ),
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
        <div className="review" data-dirty={!sell}>
          <img src={pending.photo} alt={t('Photo à comparer', 'Photo to compare')} />
          <strong>
            {dismissed
              ? t('Photo conservée pour le nouveau produit.', 'Photo kept for the new product.')
              : similar
                ? t(
                    'Emballages similaires. Vérifiez le format sur l’étiquette.',
                    'Similar packaging. Check the size on the label.',
                  )
                : t(
                    'Vérifiez le produit et le format avant de choisir.',
                    'Check product and size before selecting.',
                  )}
          </strong>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submitSearch()
        }}
      >
        <label className="search">
          <Search />
          <input
            disabled={busy}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setError(undefined)
            }}
            placeholder={t('Nom ou code', 'Name or code')}
            aria-label={t('Nom ou code', 'Name or code')}
          />
        </label>
        {text && (!sell || !results.length || findCode(items, text)) && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => identify({ ...pending, code: text })}
          >
            {t('Utiliser comme code', 'Use as code')}
          </button>
        )}
      </form>
      {text && !results.length && (
        <p role="status">{t('Aucun produit trouvé.', 'No products found.')}</p>
      )}
      {!sell && (
        <button
          className="link"
          disabled={busy}
          onClick={() =>
            select({
              input: pending,
              name: !results.length && text.length <= limits.productName ? text : undefined,
            })
          }
        >
          <Plus />
          {t('Nouveau produit', 'New product')}
        </button>
      )}
      {photoReady && weak !== 0 && (!limited || !!results.length) && (
        <h3>
          {results.length
            ? t('Correspondances possibles', 'Possible matches')
            : t('Aucune suggestion', 'No suggestions')}
        </h3>
      )}
      {photoReady && !limited && !results.length && (
        <p>
          {!active.some((item) => item.signature)
            ? t(
                'Aucune photo de référence. Recherchez le nom ou scannez le code.',
                'No reference photos. Search by name or scan the code.',
              )
            : t(
                'Essayez une photo de face bien éclairée, un code ou le nom du produit.',
                'Try a well-lit front view, a code or the product name.',
              )}
        </p>
      )}
      {results.map((item, index) => (
        <Fragment key={item.id}>
          {index === weak && (
            <h3>{t('À vérifier sur l’étiquette', 'Less certain · Check the label')}</h3>
          )}
          <ProductRow
            item={item}
            similarity={matches[index]?.score}
            labelMatch={matches[index]?.label}
            t={t}
            lang={lang}
            disabled={busy || (sell && !item.count)}
            choose={() => choose(item)}
          />
        </Fragment>
      ))}
      {photoReady && limited && (
        <div>
          <p role="status">
            {incomplete && unavailable
              ? t('Analyse de la photo incomplète.', 'Photo check incomplete.')
              : incomplete
                ? t('Comparaison des photos incomplète.', 'Photo comparison incomplete.')
                : t('Lecture de l’étiquette indisponible.', 'Label reader unavailable.')}
          </p>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('Réessayer avec cette photo', 'Retry this photo')}
          </button>
        </div>
      )}
      {pending && !dismissed && !checking && !reading && (
        <button
          className="link"
          disabled={busy}
          onClick={() => {
            if (sell) setPending(undefined)
            else setDismissed(true)
            setQuery('')
          }}
        >
          {sell && !results.length
            ? t('Effacer la photo', 'Clear photo')
            : t('Aucun de ces produits', 'None of these')}
        </button>
      )}
      {checking ? (
        <p role="status">{t('Comparaison des produits…', 'Comparing products…')}</p>
      ) : (
        reading && <p role="status">{t('Lecture de l’étiquette…', 'Reading label…')}</p>
      )}
    </>
  )
}
