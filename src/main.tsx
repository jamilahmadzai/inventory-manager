import { useEffect, useRef, useState, useCallback } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, Search, Check, RefreshCw } from 'lucide-react'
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
  type ReferenceChange,
  money,
} from './inventory.ts'
import { api, sync, readLanguage, saveLanguage, type Snapshot } from './store.ts'
import { useInstall } from './Install.tsx'
import { Skeleton, Feedback } from './Feedback.tsx'
import { AccountMenu } from './AccountMenu.tsx'
import { Team, roleLabel } from './Team.tsx'
import { Amend, type BulkMode } from './Amend.tsx'
import { Identify } from './Identify.tsx'
import { Reference } from './Reference.tsx'
import { History, loadHistory, Reverse, reverseLabel } from './History.tsx'
import { Entry } from './Entry.tsx'
import { useBackupStatus } from './Backup.tsx'
import { Dashboard } from './Dashboard.tsx'
import { Catalogue } from './Catalogue.tsx'
import { Photo, type Selection, type Text } from './shared.tsx'
import { Recovery, unfinished, remember, forget, type Receipt } from './Recovery.tsx'
import './styles.css'

type Screen =
  | { page: 'home' }
  | { page: 'team'; backup?: boolean }
  | { page: 'amend'; item: Product; bulk?: BulkMode }
  | { page: 'reverse'; item: Product; event: Movement }
  | { page: 'details'; item: Product; updated?: boolean; reversed?: boolean }
  | { page: 'reference'; item: Product }
  | { page: 'identify'; mode: Mode; previousCode?: string }
  | { page: 'entry'; mode: Mode; selection: Selection; fromDetails?: boolean }

function hasDraft() {
  if (document.querySelector('[data-dirty="true"]')) return true
  return Array.from(document.querySelectorAll<HTMLInputElement>('.team form input')).some((field) =>
    field.type === 'radio' || field.type === 'checkbox'
      ? field.checked !== field.defaultChecked
      : field.value !== field.defaultValue,
  )
}

export default function App({ initialUser, recovered }: { initialUser: Member; recovered?: boolean }) {
  const installation = useInstall()
  const [user, setUser] = useState(initialUser)
  const backups = useBackupStatus(user.role === 'admin')
  const [shop, setShop] = useState('')
  const latest = useRef<Snapshot | undefined>(undefined)
  const [lang, setLang] = useState<Language>(readLanguage)
  const t: Text = (fr, en) => (lang === 'fr' ? fr : en)
  const ui = { lang, t }
  const switchLanguage = () => setLang(lang === 'fr' ? 'en' : 'fr')
  const [items, setItems] = useState<Product[]>([])
  const [lastSync, setLastSync] = useState<Date>()
  const [issue, setIssue] = useState<'offline' | 'server'>()
  const [refreshing, setRefreshing] = useState(false)
  const retry = useRef<() => void>(() => {})
  const ready = !!lastSync
  const [screen, setScreen] = useState<Screen>({ page: 'home' })
  const [archived, setArchived] = useState(false)
  const [archiveError, setArchiveError] = useState(false)
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState('recent')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<{ id: string; received: boolean }>()
  const noted = items.find((p) => p.id === notice?.id)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState(() => unfinished(initialUser.id))
  const storageBlocked = pending === null
  const failed = !!issue || storageBlocked
  const writing = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t('Inventaire', 'Inventory') + ' · Pamir Inventory'
    saveLanguage(lang)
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
      // Older installations used the previous app name as the initial shop label.
      setShop(data.name === 'Inventory Manager' ? 'Pamir Inventory' : data.name)
      setLastSync(new Date())
      setIssue(navigator.onLine ? undefined : 'offline')
    },
    [initialUser.id],
  )
  useEffect(() => {
    let generation = 0
    let reading = false
    let delay = 4000
    let timer: number | undefined
    const offline = () => {
      generation++
      reading = false
      clearTimeout(timer)
      setRefreshing(false)
      setIssue('offline')
    }
    async function read() {
      if (!navigator.onLine) return offline()
      if (reading || document.hidden) return
      const current = generation
      const base = latest.current
      clearTimeout(timer)
      reading = true
      try {
        const data = await sync(base)
        if (current !== generation) return
        refresh(data)
        delay = 4000
      } catch {
        if (current !== generation) return
        // A successful write may have superseded a slow, failed poll.
        if (latest.current === base) setIssue(navigator.onLine ? 'server' : 'offline')
        delay = Math.min(delay * 2, 30000)
      } finally {
        if (current === generation) {
          reading = false
          setRefreshing(false)
          timer = window.setTimeout(read, delay)
        }
      }
    }
    retry.current = () => {
      if (!document.hidden) setRefreshing(true)
      void read()
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', read)
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', read)
    void read()
    return () => {
      generation++
      window.clearTimeout(timer)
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
    setArchiveError(false)
    setNotice(undefined)
    setScreen(next)
  }
  function canLeave() {
    return (
      !saving &&
      (!hasDraft() ||
        window.confirm(t('Abandonner les modifications non enregistrées ?', 'Discard unsaved changes?')))
    )
  }
  function back() {
    if (!canLeave()) return false
    if (screen.page === 'reference' || screen.page === 'amend' || screen.page === 'reverse')
      go({ page: 'details', item: screen.item })
    else if (screen.page === 'entry' && screen.fromDetails && screen.selection.item)
      go({ page: 'details', item: screen.selection.item })
    else {
      go({ page: 'home' })
      return true
    }
    return false
  }
  // One same-document history entry handles phone Back without storing private form data.
  useEffect(() => {
    if (screen.page === 'home' || pending) {
      // Reuse the entry on the next visit. An automatic history.back() here can cancel a reload.
      if (!history.state?.inventoryPage) return
      const skipEntry = () => {
        if (!history.state?.inventoryPage) history.back()
      }
      window.addEventListener('popstate', skipEntry, { once: true })
      return () => window.removeEventListener('popstate', skipEntry)
    }
    function arm() {
      if (!history.state?.inventoryPage) history.pushState({ inventoryPage: true }, '')
    }
    arm()
    function pop() {
      if (!history.state?.inventoryPage) {
        if (!back()) arm()
      }
    }
    function unload(event: BeforeUnloadEvent) {
      if (hasDraft() || saving) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('beforeunload', unload)
    }
  }, [screen, saving, lang, pending])
  function confirmed(data: Snapshot, key: string, saved = true, receipt?: Receipt) {
    // Recovery can confirm an earlier save after another member changed the same product.
    const item = data.items?.find((p) =>
      receipt ? receipt.key === key && p.id === receipt.id : p.history[0].key === key,
    )
    if (saved && !item) throw new InventoryError('offline')
    refresh(data)
    setArchived(false)
    setCategory('')
    setQuery('')
    forget(user.id, key)
    if (pending) setPending(unfinished(user.id))
    const event = receipt ?? item?.history[0]
    if (item && (event?.kind === 'price' || event?.kind === 'correction'))
      go({ page: 'details', item, updated: true, reversed: !!event.reverses })
    else {
      setNotice(item ? { id: item.id, received: event?.kind === 'receive' } : undefined)
      const previousCode =
        screen.page === 'entry' &&
        event?.kind === 'sell' &&
        !pending &&
        data.items?.some((p) => !p.archived && p.count > 0)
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
        const prepared = await api<{ key: string }>('prepare', change)
        if (prepared.key !== key) throw new InventoryError('offline')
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
        // Only a definite rejection can retire this ID without a ledger check.
        if (
          !(e instanceof InventoryError) ||
          !['changed', 'invalid', 'duplicate', 'insufficient', 'forbidden'].includes(e.message)
        ) {
          setPending(key)
          return
        }
        forget(user.id, key)
        if (e.message === 'changed') {
          const data = await sync()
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
            if (screen.page === 'amend') setScreen({ ...screen, item: current })
            if (screen.page === 'reverse') {
              // The original may already have been reversed several changes ago.
              const original = await loadHistory(current.id, screen.event.key)
              setScreen({ ...screen, item: current, event: original.history[0] })
            }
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
  const manage = canAmend(user.role)
  const editLabel = manage
    ? t('Modifier le produit', 'Edit product')
    : t('Photo et code', 'Photo and code')
  const archiveCount = items.filter((p) => p.archived).length
  const showingArchive = archived && !!archiveCount
  async function saveReference(change: ReferenceChange) {
    if (failed || !navigator.onLine) throw new InventoryError('offline')
    if (writing.current) return
    writing.current = true
    setSaving(true)
    try {
      const data = await sync(latest.current, 'reference', change)
      const updated = data.items?.find((p) => p.id === change.id)
      if (!updated || updated.referenceVersion !== change.version + 1)
        throw new InventoryError('offline')
      refresh(data)
      if (change.archived !== undefined) setArchived(false)
      if (change.archived !== undefined || change.category !== undefined) setCategory('')
      if (change.name || change.archived !== undefined || change.linkCode !== undefined) setQuery('')
      go({ page: 'details', item: updated, updated: true })
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  async function toggleArchive(item: Product) {
    if (
      !item.archived &&
      !window.confirm(
        t(
          'Archiver « ' +
            item.name +
            ' » ? Le stock (' +
            item.count +
            ') et l’historique seront conservés.',
          'Archive “' + item.name + '”? Stock (' + item.count + ') and history will be kept.',
        ),
      )
    )
      return
    try {
      await saveReference({ id: item.id, version: item.referenceVersion ?? 0, archived: !item.archived })
    } catch {
      setArchiveError(true)
    }
  }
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
              ? editLabel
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
          <button className="lang" onClick={switchLanguage}>
            {t('EN', 'FR')}
          </button>
        </header>
        <Recovery
          key={pending}
          request={pending}
          unavailable={!!issue}
          refresh={() => retry.current()}
          items={items}
          {...ui}
          finish={(data, saved, receipt) => confirmed(data, pending, saved, receipt)}
        />
      </main>
    )
  const actions = (item?: Product) => (
    <footer className="pair">
      <button
        className="secondary"
        disabled={failed || saving}
        onClick={() =>
          item
            ? go({ page: 'entry', mode: 'receive', selection: { item }, fromDetails: true })
            : start('receive')
        }
      >
        <ArrowDownToLine />
        {add}
      </button>
      <button
        className="primary"
        disabled={
          failed || saving || (item ? item.count === 0 : items.every((p) => p.archived || !p.count))
        }
        onClick={() =>
          item
            ? go({ page: 'entry', mode: 'sell', selection: { item }, fromDetails: true })
            : start('sell')
        }
      >
        <ArrowUpFromLine />
        {sell}
      </button>
    </footer>
  )

  return (
    <main key={screen.page} className={screen.page === 'details' ? 'details-page screen' : 'screen'}>
      <header>
        {screen.page !== 'home' && (
          <button className="icon" disabled={saving} aria-label={t('Retour', 'Back')} onClick={back}>
            <ChevronLeft />
          </button>
        )}
        {screen.page === 'home' && (
          <img className="brand" src="/inventory.svg" alt="" width="44" height="44" />
        )}
        <h1 className={screen.page === 'home' ? 'large' : ''} tabIndex={-1} ref={heading}>
          {title}
        </h1>
        {screen.page === 'home' && <small className="shop">{shop}</small>}
        {screen.page === 'home' ? (
          <AccountMenu
            user={user}
            t={t}
            profile={() => go({ page: 'team' })}
            switchLanguage={switchLanguage}
          />
        ) : (
          <button
            className="lang"
            aria-label={t('Switch to English', 'Passer en français')}
            onClick={switchLanguage}
          >
            {t('EN', 'FR')}
          </button>
        )}
      </header>
      {recovered && (
        <strong className="recovered-label">{t('Copie restaurée', 'Recovered copy')}</strong>
      )}
      {storageBlocked && (
        <div className="sync-error error">
          <span role="alert">
            {t(
              'Stockage du navigateur indisponible. Autorisez les données du site pour vérifier les demandes en attente avant de modifier le stock.',
              'Browser storage unavailable. Allow site data so pending saves can be checked before editing stock.',
            )}
          </span>
          <button className="link" onClick={() => setPending(unfinished(user.id))}>
            {t('Vérifier', 'Check storage')}
          </button>
        </div>
      )}
      {(issue || (ready && screen.page === 'home')) && (
        <div className={issue ? 'sync-error error' : 'sync-line'}>
          <div>
            {issue && (
              <span role="alert">
                {issue === 'offline'
                  ? t('Hors connexion.', 'Offline.')
                  : t(
                      'Mode hors connexion. Serveur indisponible.',
                      'Offline mode. Server unavailable.',
                    )}{' '}
                {ready
                  ? t('Modifications suspendues.', 'Changes paused.')
                  : t('Inventaire non chargé.', 'Inventory could not be loaded.')}
              </span>
            )}
            {lastSync && (
              <small>
                {t('Dernière synchro', 'Last sync')} ·{' '}
                {lastSync.toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', { timeStyle: 'medium' })}
              </small>
            )}
          </div>
          <button className="link" onClick={() => retry.current()} disabled={refreshing}>
            <RefreshCw size={16} aria-hidden="true" />
            {refreshing
              ? t('Actualisation…', 'Refreshing…')
              : issue
                ? t('Réessayer', 'Retry')
                : t('Actualiser', 'Refresh')}
          </button>
        </div>
      )}
      {screen.page === 'home' && (
        <>
          {!ready ? (
            !issue && <Skeleton t={t} />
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
                    items.some((p) => !p.archived && p.count > 0) && (
                      <button className="link" onClick={() => start('sell')}>
                        <ArrowUpFromLine size={20} />
                        {t('Vente suivante', 'Next sale')}
                      </button>
                    )
                  )}
                </>
              )}
              {!showingArchive && <Dashboard items={items} {...ui} />}
              {user.role === 'admin' &&
                !showingArchive &&
                items.length > 0 &&
                !issue &&
                (backups.unavailable || backups.status?.pending || backups.status?.due) && (
                  <button
                    className="link backup-reminder"
                    onClick={() => go({ page: 'team', backup: true })}
                  >
                    {backups.unavailable
                      ? t('Vérifier les sauvegardes', 'Check backup status')
                      : backups.status?.pending
                        ? t('Export non vérifié', 'Unverified export')
                        : t('Sauvegarde du jour à faire', 'Daily backup due')}
                  </button>
                )}
              {items.length ? (
                <>
                  {!!archiveCount && (
                    <button
                      className="link"
                      onClick={() => {
                        setArchived(!showingArchive)
                        setCategory('')
                        setQuery('')
                      }}
                    >
                      {showingArchive
                        ? t('Voir les produits actifs', 'Show active products')
                        : t('Produits archivés', 'Archived products') + ' (' + archiveCount + ')'}
                    </button>
                  )}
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
                  <Catalogue
                    {...ui}
                    items={items.filter((p) => !!p.archived === showingArchive)}
                    archived={showingArchive}
                    query={query}
                    category={category}
                    filter={setCategory}
                    sort={sort}
                    order={setSort}
                    choose={(item) => go({ page: 'details', item })}
                  />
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
                </section>
              )}
              {!showingArchive && actions()}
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
          cancel={() => {
            if (canLeave()) start(screen.mode)
          }}
        />
      )}
      {screen.page === 'reference' && (
        <Reference
          t={t}
          item={screen.item}
          items={items}
          saving={saving}
          offline={failed}
          manage={manage}
          save={saveReference}
        />
      )}
      {screen.page === 'details' && (
        <>
          <div className={screen.item.photo ? 'product-heading' : 'product-heading no-photo'}>
            <div className={screen.item.photo ? 'hero' : 'thumb'}>
              <Photo item={screen.item} />
            </div>
            <div>
              <h2>{screen.item.name}</h2>
              {screen.item.category && <small>{screen.item.category}</small>}
              <p>
                {money(screen.item.cents, lang)} · {screen.item.count} {t('en stock', 'in stock')}
              </p>
            </div>
          </div>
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
          {screen.item.archived && <strong>{t('Produit archivé', 'Archived product')}</strong>}
          {archiveError && (
            <Feedback>
              {t(
                'Échec de la mise à jour. Vérifiez la fiche et réessayez.',
                'Update failed. Review the product and retry.',
              )}
            </Feedback>
          )}
          {!screen.item.archived && (
            <>
              {actions(screen.item)}
              {manage && (
                <div className="pair bulk-actions">
                  {(['add', 'remove'] as const).map((bulk) => (
                    <button
                      key={bulk}
                      className="secondary"
                      disabled={failed || saving || (bulk === 'remove' && !screen.item.count)}
                      onClick={() => go({ page: 'amend', item: screen.item, bulk })}
                    >
                      {bulkLabel(bulk)}
                    </button>
                  ))}
                </div>
              )}
              <div className={manage ? 'pair product-tools' : 'product-tools'}>
                <button
                  className="link"
                  disabled={failed || saving}
                  onClick={() => go({ page: 'reference', item: screen.item })}
                >
                  {editLabel}
                </button>
                {canAmend(user.role) && (
                  <button
                    className="link"
                    disabled={failed || saving}
                    onClick={() => go({ page: 'amend', item: screen.item })}
                  >
                    {t('Prix et stock', 'Price and stock')}
                  </button>
                )}
              </div>
            </>
          )}
          {manage && (
            <button
              className="link archive-action"
              disabled={failed || saving}
              onClick={() => toggleArchive(screen.item)}
            >
              {screen.item.archived
                ? t('Restaurer le produit', 'Restore product')
                : t('Archiver le produit', 'Archive product')}
            </button>
          )}
          <History
            {...ui}
            key={screen.item.history[0].key}
            item={screen.item}
            disabled={failed || saving}
            reverse={
              manage && !screen.item.archived && !saving
                ? (event) => go({ page: 'reverse', item: screen.item, event })
                : undefined
            }
          />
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
        <Team
          backups={backups}
          startBackup={!!screen.backup}
          offline={!!issue}
          installation={installation}
          user={user}
          t={t}
          shop={shop}
          refresh={refresh}
        />
      )}
    </main>
  )
}
