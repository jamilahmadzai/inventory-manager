import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Languages,
  LogOut,
  RefreshCw,
  Settings,
  UserRound,
} from 'lucide-react'
import type { Member } from '../inventory.ts'
import type { Text } from '../ui.tsx'
import { signOut } from '../store.ts'
import { roleLabel } from '../navigation.ts'

export function AccountMenu({
  user,
  t,
  profile,
  syncTime,
  refresh,
  refreshing,
  switchLanguage,
}: {
  user: Member
  t: Text
  profile: () => void
  syncTime?: string
  refresh: () => void
  refreshing: boolean
  switchLanguage: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  function dismiss() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!open) return
    const buttons = () =>
      Array.from(
        root.current?.querySelectorAll<HTMLButtonElement>('.account-options button:enabled') ?? [],
      )
    buttons()[0]?.focus({ preventScroll: true })
    function outside(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') dismiss()
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      const options = buttons()
      const index = options.findIndex((button) => button === document.activeElement)
      const step = event.key === 'ArrowDown' ? 1 : -1
      options[(index + step + options.length) % options.length]?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function logout() {
    setBusy(true)
    setError(false)
    try {
      await signOut()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <div className="account" ref={root}>
      <button
        ref={trigger}
        className="account-trigger"
        aria-label={t('Menu du compte', 'Account menu')}
        aria-expanded={open}
        aria-controls="account-options"
        onClick={() => setOpen(!open)}
      >
        <UserRound size={21} />
        <ChevronDown size={16} />
      </button>
      <div id="account-options" className="account-options" inert={!open} aria-hidden={!open}>
        <div className="account-identity">
          <span className="avatar" aria-hidden="true">
            {Array.from(user.name)[0].toUpperCase()}
          </span>
          <div>
            <strong>{user.name}</strong>
            <small>{roleLabel(user.role, t)}</small>
          </div>
        </div>
        <button onClick={profile} disabled={busy}>
          <Settings size={19} />
          {t('Profil et réglages', 'Profile & settings')}
          <ChevronRight className="trailing" size={17} />
        </button>
        <button
          aria-label={t('Langue · Passer en anglais', 'Language · Switch to French')}
          onClick={() => {
            switchLanguage()
            dismiss()
          }}
        >
          <Languages size={19} />
          {t('Langue', 'Language')}
          <span className="trailing" lang={t('en', 'fr')}>
            {t('English', 'Français')}
          </span>
        </button>
        {syncTime && (
          <button
            disabled={busy || refreshing}
            onClick={() => {
              dismiss()
              refresh()
            }}
            aria-label={t('Actualiser', 'Refresh')}
            aria-describedby="last-sync"
          >
            <RefreshCw size={19} aria-hidden="true" />
            <span>
              {refreshing ? t('Actualisation…', 'Refreshing…') : t('Actualiser', 'Refresh')}
              <small id="last-sync">
                {t('Dernière synchro', 'Last sync')} · {syncTime}
              </small>
            </span>
          </button>
        )}
        <button className="sign-out" onClick={logout} disabled={busy}>
          <LogOut size={19} />
          {t('Déconnexion', 'Sign out')}
        </button>
        {error && (
          <p role="alert" className="error">
            {t('Déconnexion impossible. Réessayez.', 'Could not sign out. Try again.')}
          </p>
        )}
      </div>
    </div>
  )
}
