import { lazy, Suspense, useState, useEffect, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { PackageOpen, ArrowRight } from 'lucide-react'
import type { Member, Language } from './inventory.ts'
import { api, bindAccount } from './store.ts'
import './styles.css'

const Inventory = lazy(() => import('./main.tsx'))
type Auth = { user?: Member; setup: boolean; recovered?: boolean }
function Access() {
  const [session, setSession] = useState<Auth>()
  const [lang, setLang] = useState<Language>(() =>
    localStorage.getItem('trial-language') === 'en' ? 'en' : 'fr',
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const t = (fr: string, en: string) => (lang === 'fr' ? fr : en)
  function load() {
    api<Auth>('session')
      .then((data) => {
        bindAccount(data.user)
        setSession(data)
        setError('')
      })
      .catch(() => setError('offline'))
  }
  useEffect(() => {
    load()
    const clear = () => {
      bindAccount()
      setSession((previous) => ({ setup: false, recovered: previous?.recovered }))
      setError('')
      setLang(localStorage.getItem('trial-language') === 'en' ? 'en' : 'fr')
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clear()
        load()
      }
    }
    window.addEventListener('signed-out', clear)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('signed-out', clear)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.setItem('trial-language', lang)
  }, [lang])
  const setup = session?.setup
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      await api(setup ? 'setup' : 'login', { name: form.get('name'), password: form.get('password') })
      load()
    } catch (e) {
      if ((e as Error).message === 'forbidden') load()
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (session?.user)
    return (
      <Suspense fallback={<main>{t('Chargement…', 'Loading…')}</main>}>
        <Inventory initialUser={session.user} recovered={session.recovered} />
      </Suspense>
    )
  return (
    <main className="access">
      <header>
        <span className="trial-label">
          {session?.recovered ? t('Copie restaurée', 'Recovered copy') : t('Essai local', 'Local trial')}
        </span>
        <button
          className="lang"
          aria-label={t('Switch to English', 'Passer en français')}
          onClick={() => setLang(lang === 'fr' ? 'en' : 'fr')}
        >
          {t('EN', 'FR')}
        </button>
      </header>
      <div className="welcome">
        <span className="symbol">
          <PackageOpen size={36} />
        </span>
        <h1 className="large">Inventory Manager</h1>
        {session && (
          <p>
            {setup
              ? t(
                  'Première ouverture. Créez le compte Administrateur pour cette démo locale.',
                  'First visit. Create the Admin account for this local demo.',
                )
              : t('Connectez-vous avec votre compte d’équipe.', 'Sign in with your team account.')}
          </p>
        )}
        {session && (
          <form key={String(setup)} onSubmit={submit}>
            <label>
              {t('Identifiant', 'Username')}
              <input
                name="name"
                minLength={2}
                maxLength={40}
                autoCapitalize="none"
                autoComplete="username"
                required
              />
            </label>
            <label>
              {t('Mot de passe', 'Password')}
              <input
                name="password"
                type="password"
                minLength={10}
                maxLength={128}
                autoComplete={setup ? 'new-password' : 'current-password'}
                required
              />
            </label>
            {setup && (
              <small>
                {t(
                  '10 caractères minimum. Utilisez un mot de passe réservé au test.',
                  'At least 10 characters. Use a password only for this trial.',
                )}
              </small>
            )}
            <button className="primary" disabled={busy}>
              {setup ? t('Créer mon compte', 'Create Admin account') : t('Se connecter', 'Sign in')}
              <ArrowRight size={20} />
            </button>
          </form>
        )}
        {error && (
          <p role="alert" className="error">
            {error === 'offline'
              ? t('Serveur indisponible.', 'Server unavailable.')
              : error === 'locked'
                ? t('Réessayez dans une minute.', 'Try again in one minute.')
                : t('Identifiant ou mot de passe invalide.', 'Invalid username or password.')}
          </p>
        )}
        {!session &&
          (error ? (
            <button className="link" onClick={load}>
              {t('Réessayer', 'Retry')}
            </button>
          ) : (
            <p>{t('Chargement…', 'Loading…')}</p>
          ))}
      </div>
      <small>
        {t('Données de test uniquement · Sur cet ordinateur', 'Test data only · On this computer')}
      </small>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Access />)
