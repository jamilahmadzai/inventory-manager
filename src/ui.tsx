import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert } from 'lucide-react'
import type { Language } from './inventory.ts'

export type Text = (fr: string, en: string) => string
export type UI = { t: Text; lang: Language }

export function LanguageButton({ t, onClick }: { t: Text; onClick: () => void }) {
  return (
    <button className="lang" aria-label={t('Switch to English', 'Passer en français')} onClick={onClick}>
      {t('EN', 'FR')}
    </button>
  )
}

export function Feedback({ success = false, children }: { success?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [success])
  return (
    <p ref={ref} className={success ? 'success' : 'error'} role={success ? 'status' : 'alert'}>
      {success ? (
        <CheckCircle2 size={19} aria-hidden="true" />
      ) : (
        <CircleAlert size={19} aria-hidden="true" />
      )}
      <span>{children}</span>
    </p>
  )
}

export function Skeleton({ t, rows = 4 }: { t: Text; rows?: number }) {
  return (
    <div className="skeleton" role="status" aria-label={t('Chargement…', 'Loading…')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true">
          <i />
          <span />
          <i />
        </div>
      ))}
    </div>
  )
}
