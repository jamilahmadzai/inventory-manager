import { useEffect, useState, useRef } from 'react'
import { api, sync, type Snapshot } from './store.ts'
import { isRejectedChange, money, type Product } from './inventory.ts'
import type { UI } from './shared.tsx'
import type { Receipt } from './requests.ts'

type Result =
  | { state: 'unsaved' }
  | ({ state: 'saved' } & Receipt)
  | ({ state: 'pending'; id?: string; name?: string } & (
      | { kind: 'reverse'; original: string; reason: string; delta?: number; cents?: number }
      | { kind: 'price' | 'correction'; value: number; count: number }
      | { kind: 'sell' | 'receive'; quantity: number; cents: number }
    ))
export function Recovery({
  request,
  unavailable,
  refresh,
  items,
  t,
  lang,
  finish,
}: UI & {
  request: string
  unavailable: boolean
  refresh: () => void
  items: Product[]
  finish: (result: Snapshot, saved: boolean, receipt?: Receipt) => void
}) {
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const checking = useRef(false)
  async function check(action: 'check' | 'retry' | 'cancel' | 'return') {
    if (checking.current) return
    checking.current = true
    setBusy(true)
    setError('')
    try {
      if (action === 'return') {
        finish(await sync(), false)
        return
      }
      if (action === 'retry') {
        const data = await sync(undefined, 'commit', { key: request })
        finish(data, true)
        return
      }
      const status = await api<Result>('recovery', { key: request, cancel: action === 'cancel' })
      if (status.state === 'saved') {
        if (
          status.key !== request ||
          !status.id ||
          !Number.isSafeInteger(status.balance) ||
          !Number.isSafeInteger(status.delta) ||
          (status.kind === 'sell' && !Number.isSafeInteger(status.totalCents)) ||
          !['sell', 'receive', 'price', 'correction'].includes(status.kind)
        )
          throw Error('unconfirmed')
        finish(await sync(), true, status)
      } else if (status.state === 'unsaved') {
        setResult(status)
      } else if (
        status.state === 'pending' &&
        ['receive', 'sell', 'reverse', 'price', 'correction'].includes(status.kind) &&
        (typeof status.name === 'string' || typeof status.id === 'string') &&
        (status.kind === 'reverse'
          ? typeof status.reason === 'string' && typeof status.original === 'string'
          : 'quantity' in status
            ? Number.isSafeInteger(status.quantity) &&
              status.quantity > 0 &&
              Number.isSafeInteger(status.cents)
            : 'value' in status &&
              Number.isSafeInteger(status.value) &&
              Number.isSafeInteger(status.count))
      ) {
        setResult(status)
      } else {
        throw Error('unconfirmed')
      }
    } catch (e) {
      if (action === 'retry' && isRejectedChange(e)) {
        setError('changed')
      } else {
        setResult(undefined)
        setError('offline')
      }
    } finally {
      checking.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    void check('check')
    const reconnect = () => void check('check')
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [request])
  useEffect(() => {
    if (error !== 'offline' || busy || !navigator.onLine) return
    const retry = window.setTimeout(() => void check('check'), 10000)
    return () => clearTimeout(retry)
  }, [busy, error])
  const pending = result?.state === 'pending' ? result : undefined
  const item = items.find((p) => p.id === pending?.id)
  const original =
    pending?.kind === 'reverse' && pending.delta !== undefined && pending.cents !== undefined
      ? { delta: pending.delta, cents: pending.cents }
      : undefined
  return (
    <section aria-busy={busy}>
      {busy && <p role="status">{t('Vérification en cours…', 'Checking whether this was saved…')}</p>}
      {error === 'offline' && (
        <>
          <p className="error" role="alert">
            {t(
              'Résultat inconnu. Reconnectez-vous avant de continuer.',
              'Save unconfirmed. Reconnect to check before continuing.',
            )}
          </p>
          <button className="primary" disabled={busy} onClick={() => check('check')}>
            {t('Vérifier', 'Check again')}
          </button>
        </>
      )}
      {result?.state === 'unsaved' && (
        <>
          <p role="status">{t('Aucune modification enregistrée.', 'No change was saved.')}</p>
          <button className="primary" disabled={busy} onClick={() => check('return')}>
            {t('Retour à l’inventaire', 'Return to inventory')}
          </button>
        </>
      )}
      {pending && (
        <>
          <h2>{pending.name ?? item?.name ?? t('Produit indisponible', 'Product unavailable')}</h2>
          {unavailable && (
            <>
              <p className="error" role="alert">
                {t(
                  'Stock indisponible. Actualisez avant de continuer.',
                  'Stock unavailable. Refresh before continuing.',
                )}
              </p>
              <button className="link" disabled={busy} onClick={refresh}>
                {t('Actualiser', 'Refresh')}
              </button>
            </>
          )}
          {!unavailable && !pending.name && !item && (
            <p>{t('Vérification du produit avant réessai…', 'Checking the product before retrying…')}</p>
          )}
          <p>
            {pending.kind === 'reverse'
              ? t('Annulation', 'Reversal') + ' · ' + pending.reason
              : 'quantity' in pending
                ? (pending.kind === 'sell' ? t('Vente', 'Sale') : t('Réception', 'Delivery')) +
                  ' · ' +
                  pending.quantity +
                  ' × ' +
                  money(pending.cents, lang)
                : pending.kind === 'price'
                  ? t('Nouveau prix', 'New price') + ' · ' + money(pending.value, lang)
                  : t('Correction du stock', 'Stock correction') +
                    ' · ' +
                    pending.count +
                    ' → ' +
                    pending.value}
          </p>
          {original && (
            <p>
              {t('Variation du stock', 'Stock change')} · {original.delta < 0 ? '+' : ''}
              {-original.delta} × {money(original.cents, lang)}
            </p>
          )}
          {error === 'changed' ? (
            <p className="error" role="alert">
              {t(
                'Modification refusée. Vérifiez la fiche produit.',
                'Change rejected. Review the product before trying again.',
              )}
            </p>
          ) : (
            <>
              <p role="status">
                {t(
                  'Demande en attente. Réessayez une seule fois avec la même référence.',
                  'This request is pending. Retrying uses the same reference.',
                )}
              </p>
              <button
                className="primary"
                disabled={busy || unavailable || (!pending.name && !item)}
                onClick={() => check('retry')}
              >
                {t('Réessayer', 'Retry save')}
              </button>
            </>
          )}
          <button className="link" disabled={busy} onClick={() => check('cancel')}>
            {error === 'changed'
              ? t('Continuer', 'Continue')
              : t('Annuler la demande', 'Discard request')}
          </button>
        </>
      )}
      <small>
        {t('Demande', 'Request')} · {request.slice(0, 8)}
      </small>
    </section>
  )
}
