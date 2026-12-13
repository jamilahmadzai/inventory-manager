import { limits } from './limits.ts'
import { Feedback } from './Feedback.tsx'
import { useEffect, useState } from 'react'
import { api, validMovement } from './store.ts'
import { ChevronDown, Undo2 } from 'lucide-react'
import { errorCode, money, type Adjustment, type Movement, type Product } from './inventory.ts'
import type { Text, UI } from './shared.tsx'

function label(m: Movement, t: Text) {
  if (m.kind === 'price') return t('Prix', 'Price')
  if (m.reverses) return t('Annulation', 'Reversal')
  if (m.kind === 'correction') return t('Correction', 'Correction')
  return m.delta > 0 ? t('Ajouté', 'Added') : t('Vendu', 'Sold')
}
export function reverseLabel(m: Movement, t: Text) {
  if (m.kind === 'sell') return t('Annuler la vente', 'Reverse sale')
  if (m.kind === 'receive') return t('Annuler la réception', 'Reverse delivery')
  return t('Annuler la correction', 'Reverse correction')
}
function signed(n: number) {
  return (n > 0 ? '+' : '') + n
}
function when(m: Movement, lang: string, precise = true) {
  return new Date(m.at).toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: precise ? 'medium' : 'short',
  })
}
type Page = { history: Movement[]; next?: string }
export async function loadHistory(product: string, cursor: string) {
  const data = await api<Page>('history/' + product + '?from=' + encodeURIComponent(cursor))
  if (
    !Array.isArray(data.history) ||
    data.history[0]?.key !== cursor ||
    !data.history.every(validMovement) ||
    (data.next !== undefined && typeof data.next !== 'string')
  )
    throw Error('history')
  return data
}

export function History({
  item,
  reverse,
  disabled,
  t,
  lang,
}: UI & {
  item: Product
  reverse?: (event: Movement) => void
  disabled: boolean
}) {
  const [expanded, setExpanded] = useState<string>()
  const first = item.history[0].key
  const [page, setPage] = useState<Page>({ history: item.history })
  const [trail, setTrail] = useState<string[]>([first])
  const [busy, setBusy] = useState(first !== item.id)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const cursor = trail[trail.length - 1]
  useEffect(() => {
    if (first === item.id) return
    let active = true
    setBusy(true)
    setFailed(false)
    loadHistory(item.id, cursor)
      .then((data) => {
        if (!active) return
        setPage(data)
        if (cursor !== first || page.history[0].key !== first) focusRow(cursor)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [cursor, first, item.id, attempt])
  const balance = t('Stock après', 'Balance after')
  function reveal(key: string) {
    setExpanded(key)
    if (page.history.some((m) => m.key === key)) focusRow(key)
    else setTrail([...trail, key])
  }
  function focusRow(key: string) {
    requestAnimationFrame(() => {
      const row = document.getElementById('event-' + key)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'center' })
    })
  }
  return (
    <section className="ledger" aria-busy={busy}>
      <div className="between">
        <h3>{t('Historique', 'History')}</h3>
        <small>{balance}</small>
      </div>
      {trail.length > 1 && (
        <button
          className="link"
          disabled={busy}
          onClick={() => {
            setExpanded(undefined)
            setTrail(trail.slice(0, -1))
          }}
        >
          {t('Page précédente', 'Previous page')}
        </button>
      )}
      {busy && <small>{t('Chargement…', 'Loading…')}</small>}
      {failed && (
        <>
          <Feedback>{t('Historique indisponible.', 'History unavailable.')}</Feedback>
          <button className="link" onClick={() => setAttempt(attempt + 1)}>
            {t('Réessayer', 'Retry')}
          </button>
        </>
      )}
      {page.history.map((m) => {
        const linked = m.reverses ?? m.reversedBy
        const open = expanded === m.key
        return (
          <div key={m.key} id={'event-' + m.key} tabIndex={-1} className="movement">
            <button
              type="button"
              className="movement-summary"
              aria-expanded={open}
              aria-controls={'info-' + m.key}
              onClick={() => setExpanded(open ? undefined : m.key)}
            >
              <span>
                <strong className={m.delta > 0 ? 'increase' : m.delta < 0 ? 'decrease' : undefined}>
                  {label(m, t)} ·{' '}
                  {m.kind === 'price'
                    ? money(m.oldPrice!, lang) + ' → ' + money(m.cents, lang)
                    : signed(m.delta)}
                </strong>
                {linked && !m.reverses && <span className="reversed">{t('Annulé', 'Reversed')}</span>}
                <small>
                  {m.actor} · {when(m, lang, open)}
                </small>
              </span>
              <b aria-label={balance + ' ' + m.balance}>{m.balance}</b>
              <ChevronDown size={17} aria-hidden="true" />
            </button>
            <div className="movement-info" hidden={!open} id={'info-' + m.key}>
              {open && (
                <>
                  {m.kind === 'price' ? (
                    <small>{t('Prix unitaire modifié', 'Unit price changed')}</small>
                  ) : (
                    <small>
                      {money(m.cents, lang)} {t('l’unité', 'per item')}
                    </small>
                  )}
                  {m.totalCents !== undefined && <small>Total · {money(m.totalCents, lang)}</small>}
                  {m.reason && (
                    <small>
                      {t('Motif', 'Reason')} · {m.reason}
                    </small>
                  )}
                  {linked ? (
                    <button className="history-link" disabled={busy} onClick={() => reveal(linked)}>
                      {m.reverses
                        ? t('Voir l’opération initiale', 'View original')
                        : t('Annulé · Voir le détail', 'Reversed · View details')}
                    </button>
                  ) : (
                    reverse &&
                    m.delta !== 0 &&
                    !m.reverses && (
                      <button disabled={disabled} className="history-link" onClick={() => reverse(m)}>
                        <Undo2 size={16} />
                        {reverseLabel(m, t)}
                      </button>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        )
      })}
      {page.next && !failed && (
        <button
          className="link"
          disabled={busy}
          onClick={() => {
            setExpanded(undefined)
            setTrail([...trail, page.next!])
          }}
        >
          {t('Opérations plus anciennes', 'Older movements')}
        </button>
      )}
    </section>
  )
}

export function Reverse({
  item,
  event,
  save,
  saving,
  offline,
  t,
  lang,
}: UI & {
  item: Product
  event: Movement
  save: (command: Adjustment) => Promise<void>
  saving: boolean
  offline: boolean
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const after = item.count - event.delta
  const reversed = !!event.reversedBy || item.history.some((m) => m.reverses === event.key)
  const blocked = reversed || after < 0 || !Number.isSafeInteger(after)
  const valid = !offline && !blocked && !!reason.trim() && !saving
  return (
    <form
      data-dirty={!!reason}
      className="entry"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!valid) return
        try {
          await save({
            kind: 'reverse',
            key: crypto.randomUUID(),
            id: item.id,
            count: item.count,
            cents: item.cents,
            original: event.key,
            reason: reason.trim(),
          })
        } catch (error) {
          setError(errorCode(error))
        }
      }}
    >
      <fieldset disabled={saving || blocked}>
        <h2>{item.name}</h2>
        <p>
          {event.actor} · {when(event, lang)}
        </p>
        <strong>
          {event.kind === 'correction' ? t('Correction de stock', 'Stock correction') : label(event, t)}{' '}
          · {signed(event.delta)} · {money(event.cents, lang)} {t('l’unité', 'per item')}
        </strong>
        {event.reason && <small>{event.reason}</small>}
        <p>
          {t(
            'L’opération initiale restera dans l’historique. Seul le stock sera corrigé.',
            'The original stays in history. This corrects inventory only.',
          )}
        </p>
        {!blocked && (
          <>
            <div className="balance between">
              <span>{t('Stock après annulation', 'Stock after reversal')}</span>
              <strong>
                {item.count} → {after}
              </strong>
            </div>
            <label>
              {t('Motif de l’annulation', 'Reason for reversal')}
              <input
                required
                maxLength={limits.reason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </>
        )}
        {(blocked || error) && (
          <Feedback>
            {reversed
              ? t('Opération déjà annulée.', 'Already reversed.')
              : blocked
                ? t(
                    'Stock insuffisant ou quantité hors limites.',
                    'Insufficient stock or quantity out of range.',
                  )
                : error === 'storage'
                  ? t(
                      'Stockage du site indisponible. Libérez de l’espace puis réessayez.',
                      'Site storage unavailable. Free up space and try again.',
                    )
                  : error === 'changed'
                    ? t(
                        'Stock ou prix modifié. Vérifiez puis confirmez à nouveau.',
                        'Stock or price changed. Review and confirm again.',
                      )
                    : t(
                        'Annulation impossible. Vérifiez la connexion et les données.',
                        'Unable to reverse. Check your connection and the product history.',
                      )}
          </Feedback>
        )}
      </fieldset>
      <footer>
        <button className="primary" disabled={!valid}>
          {saving
            ? t('Enregistrement…', 'Saving…')
            : t('Confirmer l’annulation', 'Confirm reversal') + ' · ' + signed(-event.delta)}
        </button>
      </footer>
    </form>
  )
}
