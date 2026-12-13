import { useEffect, useRef, useState, useCallback } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, UserRound, Search, Check } from 'lucide-react'
import {
  InventoryError,
  type Mode,
  type Movement,
  type Member,
  type Adjustment,
  canAmend,
  type Product,
  type Language,
  type Change,
  codeKey,
  normalized,
  money,
} from './inventory.ts'
import { api, sync, type Snapshot } from './store.ts'
import { useInstall } from './Install.tsx'
import { Team, roleLabel } from './Team.tsx'
import { Amend, type BulkMode } from './Amend.tsx'
import { Identify } from './Identify.tsx'
import { Reference } from './Reference.tsx'
import { History, Reverse, reverseLabel } from './History.tsx'
import { Entry } from './Entry.tsx'
import { Photo, ProductRow, type Selection, type Text } from './shared.tsx'
import { Recovery, unfinished, remember, forget } from './Recovery.tsx'
import './styles.css'

type Screen =
  | { page: 'home' }
  | { page: 'team' }
  | { page: 'amend'; item: Product; bulk?: BulkMode }
  | { page: 'reverse'; item: Product; event: Movement }
  | { page: 'details'; item: Product; updated?: boolean; reversed?: boolean }
  | { page: 'reference'; item: Product }
  | { page: 'identify'; mode: Mode; examples?: boolean; previousCode?: string }
  | { page: 'entry'; mode: Mode; selection: Selection }

export default function App({ initialUser, recovered }: { initialUser: Member; recovered?: boolean }) {
  const installation = useInstall()
  const [user, setUser] = useState(initialUser)
  const [shop, setShop] = useState('')
  const latest = useRef<Snapshot | undefined>(undefined)
  const [lang, setLang] = useState<Language>(() =>
    localStorage.getItem('trial-language') === 'en' ? 'en' : 'fr',
  )
  const t: Text = (fr, en) => (lang === 'fr' ? fr : en)
  const ui = { lang, t }
  const [items, setItems] = useState<Product[]>([])
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [screen, setScreen] = useState<Screen>({ page: 'home' })
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<{ id: string; received: boolean }>()
  const noted = items.find((p) => p.id === notice?.id)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState(() => unfinished(initialUser.id))
  const writing = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t('Inventaire', 'Inventory') + ' · Inventory Manager'
    localStorage.setItem('trial-language', lang)
  }, [lang])
  const refresh = useCallback(
    (data: Snapshot) => {
      if (data.user.id !== initialUser.id) {
        window.location.reload()
        return
      }
      if (latest.current && BigInt(data.revision) < BigInt(latest.current.revision)) return
      setUser(data.user)
      if (data.items) {
        latest.current = data
        setItems(data.items)
        setScreen((s) =>
          s.page === 'details'
            ? { ...s, item: data.items!.find((p) => p.id === s.item.id) ?? s.item }
            : s,
        )
      }
      setShop(data.name)
      setReady(true)
      setFailed(false)
    },
    [initialUser.id],
  )
  useEffect(() => {
    let active = true
    let reading = false
    async function read() {
      if (reading || document.hidden || !navigator.onLine) return
      reading = true
      try {
        const data = await sync(latest.current)
        if (active && navigator.onLine) refresh(data)
      } catch {
        if (active) setFailed(true)
      } finally {
        reading = false
      }
    }
    const offline = () => setFailed(true)
    if (!navigator.onLine) offline()
    window.addEventListener('offline', offline)
    window.addEventListener('online', read)
    void read()
    const timer = window.setInterval(read, 4000)
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', read)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', read)
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [refresh])
  useEffect(() => {
    window.scrollTo(0, 0)
    if (!document.activeElement?.matches('input[autofocus], .receipt input'))
      heading.current?.focus({ preventScroll: true })
  }, [screen.page])
  function go(next: Screen) {
    if (next.page === 'details') {
      // A newer stock update may have arrived while the save reply was in flight.
      const id = next.item.id
      next = { ...next, item: latest.current?.items?.find((p) => p.id === id) ?? next.item }
    }
    setNotice(undefined)
    setScreen(next)
  }
  function confirmed(data: Snapshot, key: string, saved = true) {
    refresh(data)
    setQuery('')
    const item = data.items?.find((p) => p.history.some((m) => m.key === key))
    if (saved && !item) throw new InventoryError('offline')
    forget(user.id, key)
    if (pending) setPending(unfinished(user.id))
    const event = item?.history.find((m) => m.key === key)
    if (item && (event?.kind === 'price' || event?.kind === 'correction'))
      go({ page: 'details', item, updated: true, reversed: !!event.reverses })
    else {
      setNotice(item ? { id: item.id, received: event?.kind === 'receive' } : undefined)
      const previousCode =
        screen.page === 'entry' &&
        event?.kind === 'sell' &&
        !pending &&
        data.items?.some((p) => p.count > 0)
          ? screen.selection.scannedCode
          : undefined
      setScreen(previousCode ? { page: 'identify', mode: 'sell', previousCode } : { page: 'home' })
    }
  }
  async function save(change: Change | Adjustment) {
    if (failed || !navigator.onLine) throw new InventoryError('offline')
    if (writing.current) return
    writing.current = true
    setSaving(true)
    const key = change.key
    try {
      // A prepared upload has no effect on stock. Discard it if its reply is lost.
      try {
        await api('prepare', change)
        remember(user.id, key)
      } catch (e) {
        if (!(e instanceof InventoryError) || e.message === 'offline') {
          await api('recovery', { key, cancel: true }).catch(() => undefined)
        }
        throw e instanceof InventoryError ? e : new InventoryError('storage')
      }
      try {
        const data = await sync(latest.current, 'commit', { key })
        confirmed(data, key)
      } catch (e) {
        if (!(e instanceof InventoryError) || ['offline', 'login'].includes(e.message)) {
          setPending(key)
          return
        }
        forget(user.id, key)
        if (e.message === 'changed') {
          const data = await api<Snapshot>('inventory')
          refresh(data)
          const id = 'kind' in change ? change.id : 'id' in change.target ? change.target.id : undefined
          const current = data.items?.find((p) => p.id === id)
          if (current) {
            if (
              screen.page === 'entry' &&
              screen.selection.item &&
              current.referenceVersion === screen.selection.item.referenceVersion
            )
              setScreen({ ...screen, selection: { ...screen.selection, item: current } })
            else if (screen.page === 'entry') throw new InventoryError('reference')
            if (screen.page === 'amend' || screen.page === 'reverse')
              setScreen({ ...screen, item: current })
          }
        }
        throw e
      }
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  const add = t('Ajouter', 'Add')
  const sell = t('Vendre', 'Sell')
  const start = (mode: Mode) => go({ page: 'identify', mode })
  const matches = items.filter(
    (p) =>
      normalized(p.name).includes(normalized(query)) ||
      codeKey(p.code) === codeKey(query.trim()) ||
      codeKey(p.carton?.code) === codeKey(query.trim()) ||
      p.code?.includes(query.trim()) ||
      p.carton?.code.includes(query.trim()),
  )
  const bulkLabel = (mode: BulkMode) =>
    mode === 'add' ? t('Ajout en lot', 'Bulk add') : t('Retrait en lot', 'Bulk remove')
  const title =
    screen.page === 'reverse'
      ? reverseLabel(screen.event, t)
      : screen.page === 'home'
        ? t('Inventaire', 'Inventory')
        : screen.page === 'team'
          ? roleLabel(user.role, t)
          : screen.page === 'amend'
            ? screen.bulk
              ? bulkLabel(screen.bulk)
              : t('Prix et stock', 'Price and stock')
            : screen.page === 'reference'
              ? t('Photo et code', 'Photo and code')
              : screen.page === 'details'
                ? t('Produit', 'Product')
                : screen.mode === 'sell'
                  ? sell
                  : add
  if (pending)
    return (
      <main>
        <header>
          <h1>{t('Vérifier la demande', 'Check request')}</h1>
          <button className="lang" onClick={() => setLang(lang === 'en' ? 'fr' : 'en')}>
            {t('EN', 'FR')}
          </button>
        </header>
        <Recovery
          key={pending}
          request={pending}
          items={items}
          {...ui}
          finish={(data, saved) => confirmed(data, pending, saved)}
        />
      </main>
    )
  const actions = (item?: Product) => (
    <footer className="pair">
      <button
        className="secondary"
        disabled={failed}
        onClick={() =>
          item ? go({ page: 'entry', mode: 'receive', selection: { item } }) : start('receive')
        }
      >
        <ArrowDownToLine />
        {add}
      </button>
      <button
        className="primary"
        disabled={failed || (item ? item.count === 0 : items.every((p) => !p.count))}
        onClick={() => (item ? go({ page: 'entry', mode: 'sell', selection: { item } }) : start('sell'))}
      >
        <ArrowUpFromLine />
        {sell}
      </button>
    </footer>
  )

  return (
    <main className={screen.page === 'details' ? 'details-page' : undefined}>
      <header>
        {screen.page !== 'home' && (
          <button
            className="icon"
            disabled={saving}
            aria-label={t('Retour', 'Back')}
            onClick={() =>
              go(
                screen.page === 'reference' || screen.page === 'amend' || screen.page === 'reverse'
                  ? { page: 'details', item: screen.item }
                  : { page: 'home' },
              )
            }
          >
            <ChevronLeft />
          </button>
        )}
        <h1 className={screen.page === 'home' ? 'large' : ''} tabIndex={-1} ref={heading}>
          {title}
        </h1>
        <button
          className="lang"
          aria-label={t('Switch to English', 'Passer en français')}
          onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}
        >
          {t('EN', 'FR')}
        </button>
      </header>
      {recovered && <strong className="trial-label">{t('Copie restaurée', 'Recovered copy')}</strong>}
      {failed && (
        <p role="alert" className="error">
          {t(
            'Hors connexion. Dernier stock connu. Reconnexion…',
            'Offline. Showing last confirmed stock. Reconnecting…',
          )}
        </p>
      )}
      {screen.page === 'home' && (
        <>
          <button className="guide" onClick={() => go({ page: 'team' })}>
            <UserRound size={17} />
            {user.name} · {roleLabel(user.role, t)}
          </button>
          <small className="shop">
            {shop} · {t('Essai local', 'Local trial')}
          </small>
          {!ready ? (
            <p role="status">{t('Chargement…', 'Loading…')}</p>
          ) : (
            <>
              {noted && !failed && (
                <>
                  <p className="success" role="status">
                    <Check /> {noted.name} · {noted.count} {t('en stock', 'in stock')}
                  </p>
                  {notice?.received ? (
                    <button className="link" onClick={() => start('receive')}>
                      <ArrowDownToLine size={20} />
                      {t('Ajouter un autre produit', 'Add another product')}
                    </button>
                  ) : (
                    items.some((p) => p.count > 0) && (
                      <button className="link" onClick={() => start('sell')}>
                        <ArrowUpFromLine size={20} />
                        {t('Vente suivante', 'Next sale')}
                      </button>
                    )
                  )}
                </>
              )}
              {items.length ? (
                <>
                  <label className="search">
                    <Search />
                    <input
                      type="search"
                      value={query}
                      aria-label={t('Rechercher', 'Search')}
                      placeholder={t('Rechercher un produit', 'Search products')}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <div className="between">
                    <h2>{t('Produits', 'Products')}</h2>
                    <small>{t('En stock', 'In stock')}</small>
                  </div>
                  {matches.map((item) => (
                    <ProductRow
                      key={item.id}
                      {...ui}
                      item={item}
                      choose={() => go({ page: 'details', item })}
                    />
                  ))}
                  {!matches.length && <p>{t('Aucun produit trouvé.', 'No products found.')}</p>}
                </>
              ) : (
                <section className="empty">
                  <img src="/crate.svg" alt="" />
                  <h2>{t('Votre première livraison', 'Your first delivery')}</h2>
                  <p>
                    {t(
                      'Scannez un article ou choisissez sa photo pour ajouter toute la quantité reçue.',
                      'Scan one item or choose its photo to add the entire delivery.',
                    )}
                  </p>
                  <button
                    className="link"
                    disabled={failed}
                    onClick={() => go({ page: 'identify', mode: 'receive', examples: true })}
                  >
                    {t('Essayer avec un exemple', 'Try a sample product')}
                  </button>
                </section>
              )}
              {actions()}
            </>
          )}
        </>
      )}
      {screen.page === 'identify' && (
        <>
          {noted && screen.previousCode && !failed && (
            <p className="success" role="status">
              <Check />
              {noted.name} · {noted.count}{' '}
              {t('en stock. Présentez le prochain code.', 'in stock. Show the next code.')}
            </p>
          )}
          <Identify
            {...ui}
            previousCode={screen.previousCode}
            examples={screen.examples}
            mode={screen.mode}
            items={items}
            select={(selection) => go({ page: 'entry', mode: screen.mode, selection })}
          />
        </>
      )}
      {screen.page === 'entry' && (
        <Entry
          key={screen.selection.item?.id ?? 'new'}
          items={items}
          useExisting={(item) => go({ page: 'entry', mode: 'receive', selection: { item } })}
          {...ui}
          mode={screen.mode}
          selection={screen.selection}
          save={save}
          saving={saving}
          offline={failed}
          cancel={() => start(screen.mode)}
        />
      )}
      {screen.page === 'reference' && (
        <Reference
          t={t}
          item={screen.item}
          items={items}
          saving={saving}
          offline={failed}
          save={async (change) => {
            setSaving(true)
            try {
              const data = await sync(latest.current, 'reference', change)
              refresh(data)
              go({ page: 'details', item: data.items!.find((p) => p.id === change.id)!, updated: true })
            } finally {
              setSaving(false)
            }
          }}
        />
      )}
      {screen.page === 'details' && (
        <>
          <div className="hero">
            <Photo item={screen.item} />
          </div>
          <h2>{screen.item.name}</h2>
          <p>
            {money(screen.item.cents, lang)} · {screen.item.count} {t('en stock', 'in stock')}
          </p>
          {screen.item.code && <small>Code · {screen.item.code}</small>}
          {screen.item.carton && (
            <small>
              {t('Carton', 'Case')} × {screen.item.carton.units} · {screen.item.carton.code}
            </small>
          )}
          {screen.updated && (
            <p role="status" className="success">
              <Check />
              {screen.reversed
                ? t('Annulation enregistrée', 'Reversal saved')
                : t('Fiche mise à jour', 'Product updated')}
            </p>
          )}
          {canAmend(user.role) && (
            <div className="pair bulk-actions">
              {(['add', 'remove'] as const).map((bulk) => (
                <button
                  key={bulk}
                  className="secondary"
                  disabled={failed || (bulk === 'remove' && !screen.item.count)}
                  onClick={() => go({ page: 'amend', item: screen.item, bulk })}
                >
                  {bulkLabel(bulk)}
                </button>
              ))}
            </div>
          )}
          <div className={canAmend(user.role) ? 'pair' : undefined}>
            <button
              className="link"
              disabled={failed}
              onClick={() => go({ page: 'reference', item: screen.item })}
            >
              {t('Photo et code', 'Photo and code')}
            </button>
            {canAmend(user.role) && (
              <button
                className="link"
                disabled={failed}
                onClick={() => go({ page: 'amend', item: screen.item })}
              >
                {t('Prix et stock', 'Price and stock')}
              </button>
            )}
          </div>
          <History
            {...ui}
            item={screen.item}
            disabled={failed}
            reverse={
              canAmend(user.role)
                ? (event) => go({ page: 'reverse', item: screen.item, event })
                : undefined
            }
          />
          {actions(screen.item)}
        </>
      )}
      {screen.page === 'reverse' &&
        (canAmend(user.role) ? (
          <Reverse
            {...ui}
            item={screen.item}
            event={screen.event}
            save={save}
            saving={saving}
            offline={failed}
          />
        ) : (
          <p role="alert">{t('Accès refusé.', 'Access denied.')}</p>
        ))}
      {screen.page === 'amend' &&
        (canAmend(user.role) ? (
          <Amend
            bulk={screen.bulk}
            item={screen.item}
            {...ui}
            save={save}
            saving={saving}
            offline={failed}
          />
        ) : (
          <p role="alert">{t('Accès refusé.', 'Access denied.')}</p>
        ))}
      {screen.page === 'team' && (
        <Team installation={installation} user={user} t={t} shop={shop} refresh={refresh} />
      )}
    </main>
  )
}
