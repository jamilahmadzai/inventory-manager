import { limits } from './limits.ts'
import { PasswordField } from './PasswordField.tsx'
import { Feedback, Skeleton, LanguageButton } from './ui.tsx'
import {
  Component,
  lazy,
  Suspense,
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type FormEvent,
} from 'react'
import { createRoot } from 'react-dom/client'
import mark from '../public/inventory.svg?raw'
import { ArrowRight } from 'lucide-react'
import { errorCode, type Member, type Language } from './inventory.ts'
import { api, bindAccount, readLanguage, saveLanguage } from './store.ts'
import './styles.css'

const Inventory = lazy(() => import('./main.tsx'))
type Auth = { user?: Member; setup: boolean; recovered?: boolean }
function Access() {
  const [session, setSession] = useState<Auth>()
  const [lang, setLang] = useState<Language>(readLanguage)
  const loading = useRef(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const t = (fr: string, en: string) => (lang === 'fr' ? fr : en)
  const switchLanguage = () => setLang(lang === 'fr' ? 'en' : 'fr')
  async function load() {
    if (loading.current) return
    loading.current = true
    setBusy(true)
    setError('')
    try {
      const data = await api<Auth>('session')
      if (typeof data.setup !== 'boolean' || (data.user && !data.user.id)) throw Error('session')
      bindAccount(data.user)
      setSession(data)
    } catch {
      setSession(undefined)
      setError('offline')
    } finally {
      loading.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    void load()
    const clear = (event: Event) => {
      bindAccount()
      setSession((previous) => ({ setup: false, recovered: previous?.recovered }))
      setError(event.type === 'session-expired' ? 'expired' : '')
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clear(event)
        setSession(undefined)
        void load()
      }
    }
    window.addEventListener('session-expired', clear)
    window.addEventListener('signed-out', clear)
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('session-expired', clear)
      window.removeEventListener('signed-out', clear)
      window.removeEventListener('pageshow', restore)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    saveLanguage(lang)
  }, [lang])
  useEffect(() => {
    document.title = session?.user
      ? t('Inventaire', 'Inventory') + ' · Pamir Inventory'
      : 'Pamir Inventory'
  }, [lang, session?.user])
  useEffect(() => {
    if (session || error !== 'offline') return
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
  }, [session, error])
  const setup = import.meta.env.MODE !== 'cloud' && session?.setup
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading.current) return
    setError('')
    setBusy(true)
    const form = new FormData(event.currentTarget)
    try {
      await api(setup ? 'setup' : 'login', { name: form.get('name'), password: form.get('password') })
      await load()
    } catch (e) {
      const code = errorCode(e)
      if (code === 'forbidden') await load()
      else setError(code)
    } finally {
      setBusy(false)
    }
  }
  if (session?.user)
    return (
      <Suspense
        fallback={
          <main>
            <Skeleton t={t} />
          </main>
        }
      >
        <Inventory
          initialUser={session.user}
          recovered={session.recovered}
          lang={lang}
          t={t}
          switchLanguage={switchLanguage}
        />
      </Suspense>
    )
  return (
    <main className="access">
      <header>
        {session?.recovered && (
          <span className="recovered-label">{t('Copie restaurée', 'Recovered copy')}</span>
        )}
        <LanguageButton t={t} onClick={switchLanguage} />
      </header>
      <div className="welcome">
        <span className="symbol">
          <img
            alt=""
            src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(mark)}
            width="68"
            height="68"
          />
        </span>
        <h1 className="large">Pamir Inventory</h1>
        {session && (
          <p>
            {setup
              ? t('Créez le compte Administrateur.', 'Create the Admin account.')
              : t('Connectez-vous avec votre compte d’équipe.', 'Sign in with your team account.')}
          </p>
        )}
        {session && (
          <form key={String(setup)} onSubmit={submit}>
            <label>
              {t('Identifiant', 'Username')}
              <input
                name="name"
                minLength={limits.username.min}
                maxLength={limits.username.max}
                autoCapitalize="none"
                autoComplete="username"
                required
              />
            </label>
            <PasswordField t={t} label={t('Mot de passe', 'Password')} current={!setup} />
            {setup && (
              <small>
                {t(
                  'Utilisez un mot de passe unique de 10 caractères minimum.',
                  'Use a unique password with at least 10 characters.',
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
          <Feedback>
            {error === 'expired'
              ? t(
                  'Session terminée. Reconnectez-vous avec le même compte pour vérifier tout enregistrement en attente.',
                  'Session ended. Sign in with the same account to check any pending save.',
                )
              : error === 'offline'
                ? t('Serveur indisponible.', 'Server unavailable.')
                : error === 'locked'
                  ? t('Réessayez dans une minute.', 'Try again in one minute.')
                  : t('Identifiant ou mot de passe invalide.', 'Invalid username or password.')}
          </Feedback>
        )}
        {!session &&
          (error ? (
            <button className="link" onClick={load}>
              {t('Réessayer', 'Retry')}
            </button>
          ) : (
            <Skeleton t={t} rows={2} />
          ))}
      </div>
    </main>
  )
}
// Also handles a stale or unreachable application bundle after an update.
class AppBoundary extends Component<{ children: ReactNode }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    const en = document.documentElement.lang === 'en' || readLanguage() === 'en'
    return (
      <main className="access">
        <div className="welcome">
          <h1 className="large">Pamir Inventory</h1>
          <p role="alert">
            {en
              ? 'The app could not open this screen. Reload, then check history before repeating a save.'
              : 'Écran indisponible. Rechargez l’application puis vérifiez l’historique avant de répéter une opération.'}
          </p>
          <button className="primary" onClick={() => location.reload()}>
            {en ? 'Reload app' : 'Recharger l’application'}
          </button>
        </div>
      </main>
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <AppBoundary>
    <Access />
  </AppBoundary>,
)
