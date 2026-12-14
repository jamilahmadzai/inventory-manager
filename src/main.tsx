import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, RefreshCw } from 'lucide-react'
import {
  InventoryError,
  isRejectedChange,
  type Member,
  type Adjustment,
  canAmend,
  type Language,
  type Change,
  type ReferenceChange,
} from './inventory.ts'
import { sync, readLanguage, saveLanguage, type Snapshot } from './store.ts'
import { useInstall } from './Install.tsx'
import { Skeleton } from './Feedback.tsx'
import { AccountMenu } from './AccountMenu.tsx'
import { Team } from './Team.tsx'
import { Amend } from './Amend.tsx'
import { Identify } from './Identify.tsx'
import { Reference } from './Reference.tsx'
import { loadHistory, Reverse } from './History.tsx'
import { Entry } from './Entry.tsx'
import { Home, initialFilters, Confirmation, type StockNotice } from './Home.tsx'
import { ProductDetails } from './ProductDetails.tsx'
import { useInventorySync } from './useInventorySync.ts'
import { screenTitle, type Screen } from './navigation.ts'
import type { Text } from './shared.tsx'
import { Recovery } from './Recovery.tsx'
import { unfinished, prepareChange, forget, type Receipt } from './requests.ts'
import './styles.css'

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
  const { user, shop, items, lastSync, issue, refreshing, retry, refresh, latest } =
    useInventorySync(initialUser)
  const [lang, setLang] = useState<Language>(readLanguage)
  const t: Text = (fr, en) => (lang === 'fr' ? fr : en)
  const ui = { lang, t }
  const switchLanguage = () => setLang(lang === 'fr' ? 'en' : 'fr')
  const ready = !!lastSync
  const syncTime = lastSync?.toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    timeStyle: 'medium',
  })
  const [screen, setScreen] = useState<Screen>({ page: 'home' })
  const [filters, setFilters] = useState(initialFilters)
  const [notice, setNotice] = useState<StockNotice>()
  const listScroll = useRef(0)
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
  // Browser Back otherwise applies the details page's scroll after our list renders.
  useLayoutEffect(() => {
    const previous = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = previous
    }
  }, [])
  useLayoutEffect(() => {
    window.scrollTo(0, screen.page === 'home' ? listScroll.current : 0)
    if (!document.activeElement?.matches('input[autofocus], .receipt input'))
      heading.current?.focus({ preventScroll: true })
  }, [screen.page])
  function go(next: Screen) {
    if (screen.page === 'home') listScroll.current = window.scrollY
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
    listScroll.current = 0
    setFilters((prev) => ({ ...initialFilters, sort: prev.sort }))
    forget(user.id, key)
    if (pending) setPending(unfinished(user.id))
    const event = receipt ?? item?.history[0]
    if (item && (event?.kind === 'price' || event?.kind === 'correction'))
      go({ page: 'details', item, updated: true, reversed: !!event.reverses })
    else {
      // The receipt belongs to this transaction even if another employee changes stock.
      setNotice(
        item && event
          ? { name: item.name, delta: event.delta, balance: event.balance, totalCents: event.totalCents }
          : undefined,
      )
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
  async function withSaveLock(write: () => Promise<void>) {
    if (failed || !navigator.onLine) throw new InventoryError('offline')
    if (writing.current) return
    writing.current = true
    setSaving(true)
    try {
      await write()
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  function save(change: Change | Adjustment) {
    const key = change.key
    return withSaveLock(async () => {
      await prepareChange(user.id, change)
      try {
        const data = await sync(latest(), 'commit', { key })
        confirmed(data, key)
      } catch (e) {
        // Only a definite rejection can retire this ID without a ledger check.
        if (!isRejectedChange(e)) {
          setPending(key)
          return
        }
        forget(user.id, key)
        if (e.code === 'changed') await reviewConflict(change)
        throw e
      }
    })
  }
  // Reload the affected balance without discarding the user's quantity or reason.
  async function reviewConflict(change: Change | Adjustment) {
    const data = await sync()
    refresh(data)
    const id = 'kind' in change ? change.id : 'id' in change.target ? change.target.id : undefined
    const item = data.items?.find((p) => p.id === id)
    if (!item) return
    if (screen.page === 'entry') {
      if (!screen.selection.item || item.referenceVersion !== screen.selection.item.referenceVersion)
        throw new InventoryError('reference')
      setScreen({ ...screen, selection: { ...screen.selection, item } })
    } else if (screen.page === 'amend') setScreen({ ...screen, item })
    else if (screen.page === 'reverse') {
      // The original may already have been reversed several changes ago.
      const original = await loadHistory(item.id, screen.event.key)
      setScreen({ ...screen, item, event: original.history[0] })
    }
  }
  const manage = canAmend(user.role)
  function saveReference(change: ReferenceChange) {
    return withSaveLock(async () => {
      const data = await sync(latest(), 'reference', change)
      const updated = data.items?.find((p) => p.id === change.id)
      if (!updated || updated.referenceVersion !== change.version + 1)
        throw new InventoryError('offline')
      refresh(data)
      setFilters((prev) => ({
        ...prev,
        archived: change.archived !== undefined ? false : prev.archived,
        category: change.archived !== undefined || change.category !== undefined ? '' : prev.category,
        query:
          change.name || change.archived !== undefined || change.linkCode !== undefined
            ? ''
            : prev.query,
      }))
      go({ page: 'details', item: updated, updated: true })
    })
  }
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
          refresh={retry}
          items={items}
          {...ui}
          finish={(data, saved, receipt) => confirmed(data, pending, saved, receipt)}
        />
      </main>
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
          {screenTitle(screen, user.role, t)}
        </h1>
        {screen.page === 'home' && <small className="shop">{shop}</small>}
        {screen.page === 'home' ? (
          <AccountMenu
            user={user}
            t={t}
            profile={() => go({ page: 'team' })}
            syncTime={issue ? undefined : syncTime}
            refresh={retry}
            refreshing={refreshing}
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
      {issue && (
        <div className="sync-error error">
          <div>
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
            {syncTime && (
              <small>
                {t('Dernière synchro', 'Last sync')} · {syncTime}
              </small>
            )}
          </div>
          <button className="link" onClick={retry} disabled={refreshing}>
            <RefreshCw size={16} aria-hidden="true" />
            {refreshing ? t('Actualisation…', 'Refreshing…') : t('Réessayer', 'Retry')}
          </button>
        </div>
      )}
      {screen.page === 'home' &&
        (ready ? (
          <Home
            {...ui}
            items={items}
            filters={filters}
            setFilters={setFilters}
            notice={failed ? undefined : notice}
            go={go}
            disabled={failed || saving}
          />
        ) : (
          !issue && <Skeleton t={t} />
        ))}
      {screen.page === 'identify' && (
        <>
          {notice && screen.previousCode && !failed && <Confirmation {...ui} notice={notice} scanning />}
          <Identify
            {...ui}
            previousCode={screen.previousCode}
            initialQuery={screen.initialQuery}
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
          useExisting={(item, quantity) =>
            go({ page: 'entry', mode: 'receive', selection: { item, quantity } })
          }
          {...ui}
          mode={screen.mode}
          selection={screen.selection}
          save={save}
          saving={saving}
          offline={failed}
          cancel={() => {
            if (canLeave()) go({ page: 'identify', mode: screen.mode })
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
        <ProductDetails
          {...ui}
          item={items.find((p) => p.id === screen.item.id) ?? screen.item}
          updated={screen.updated}
          reversed={screen.reversed}
          disabled={failed || saving}
          manage={manage}
          saveReference={saveReference}
          go={go}
        />
      )}
      {screen.page === 'reverse' &&
        (manage ? (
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
        (manage ? (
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
          items={ready ? items : undefined}
          lang={lang}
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
