import { Feedback } from './Feedback.tsx'
import { useState } from 'react'
import { ChevronDown, Undo2 } from 'lucide-react'
import { money, type Adjustment, type Movement, type Product } from './inventory.ts'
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
  const movements = new Map(item.history.map((m) => [m.key, m]))
  const reversed = new Map(item.history.filter((m) => m.reverses).map((m) => [m.reverses, m]))
  const balance = t('Stock après', 'Balance after')
  function reveal(key: string) {
    setExpanded(key)
    requestAnimationFrame(() => {
      const row = document.getElementById('event-' + key)
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'center' })
    })
  }
  return (
    <section className="ledger">
      <div className="between">
        <h3>{t('Historique', 'History')}</h3>
        <small>{balance}</small>
      </div>
      {item.history.map((m) => {
        const linked = m.reverses ? movements.get(m.reverses) : reversed.get(m.key)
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
                    <button className="history-link" onClick={() => reveal(linked.key)}>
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
  const reversed = item.history.some((m) => m.reverses === event.key)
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
          setError((error as Error).message)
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
                maxLength={240}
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
