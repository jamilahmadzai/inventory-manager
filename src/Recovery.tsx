import { useEffect, useState } from 'react'
import { api, type Snapshot } from './store.ts'
import { money, type Product } from './inventory.ts'
import type { UI } from './shared.tsx'

// Only opaque IDs survive a reload. Each tab can have a distinct request.
function prefix(user: string) {
  return 'inventory-pending:' + user + ':'
}
export function remember(user: string, key: string) {
  localStorage.setItem(prefix(user) + key, '1')
}
export function forget(user: string, key: string) {
  localStorage.removeItem(prefix(user) + key)
}
export function unfinished(user: string) {
  const start = prefix(user)
  return Object.keys(localStorage)
    .find((k) => k.startsWith(start))
    ?.slice(start.length)
}
type Result =
  | { state: 'saved' | 'unsaved' }
  | ({ state: 'pending'; id?: string; name?: string } & (
      | { kind: 'reverse'; original: string; reason: string }
      | { kind: 'price' | 'correction'; value: number; count: number }
      | { kind: 'sell' | 'receive'; quantity: number; cents: number }
    ))
export function Recovery({
  request,
  items,
  t,
  lang,
  finish,
}: UI & {
  request: string
  items: Product[]
  finish: (result: Snapshot, saved: boolean) => void
}) {
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  async function check(action: 'check' | 'retry' | 'cancel') {
    setBusy(true)
    setError('')
    try {
      if (action === 'retry') {
        const data = await api<Snapshot>('commit', { key: request })
        setResult({ state: 'saved' })
        finish(data, true)
        return
      }
      const status = await api<Result>('recovery', { key: request, cancel: action === 'cancel' })
      setResult(status)
      if (status.state === 'saved') {
        const data = await api<Snapshot>('inventory')
        finish(data, true)
      }
    } catch (e) {
      const reason = (e as Error).message
      if (
        action === 'retry' &&
        ['changed', 'duplicate', 'invalid', 'insufficient', 'forbidden'].includes(reason)
      ) {
        setError('changed')
      } else {
        setResult(undefined)
        setError('offline')
      }
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void check('check')
    const reconnect = () => void check('check')
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [request])
  const pending = result?.state === 'pending' ? result : undefined
  const item = items.find((p) => p.id === pending?.id)
  const original =
    pending?.kind === 'reverse' ? item?.history.find((m) => m.key === pending.original) : undefined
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
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              try {
                setBusy(true)
                finish(await api<Snapshot>('inventory'), false)
              } catch {
                setResult(undefined)
                setError('offline')
              } finally {
                setBusy(false)
              }
            }}
          >
            {t('Retour à l’inventaire', 'Return to inventory')}
          </button>
        </>
      )}
      {pending && (
        <>
          <h2>{pending.name ?? item?.name}</h2>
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
              <button className="primary" disabled={busy} onClick={() => check('retry')}>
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
