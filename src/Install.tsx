import { useEffect, useState } from 'react'
import { Download, Share, EllipsisVertical } from 'lucide-react'
import type { Text } from './shared.tsx'

type Prompt = Event & { prompt: () => Promise<unknown> }

function standalone() {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

// Mounted only inside a signed-in session. Remove both the metadata and the
// single-use installation prompt when the session ends.
export function useInstall() {
  const [prompt, setPrompt] = useState<Prompt>()
  const [installed, setInstalled] = useState(standalone)
  useEffect(() => {
    const ready = (event: Event) => {
      event.preventDefault()
      setPrompt(event as Prompt)
    }
    const done = () => {
      setPrompt(undefined)
      setInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', ready)
    window.addEventListener('appinstalled', done)
    const manifest = document.createElement('link')
    manifest.rel = 'manifest'
    manifest.crossOrigin = 'use-credentials'
    manifest.href = '/manifest.webmanifest'
    const touch = document.createElement('link')
    touch.rel = 'apple-touch-icon'
    touch.sizes = '180x180'
    touch.href = '/inventory-180.png'
    document.head.append(manifest, touch)
    return () => {
      manifest.remove()
      touch.remove()
      window.removeEventListener('beforeinstallprompt', ready)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  return {
    installed,
    install: prompt
      ? async () => {
          setPrompt(undefined)
          await prompt.prompt()
        }
      : undefined,
  }
}

export function Install({ t, installed, install }: { t: Text } & ReturnType<typeof useInstall>) {
  const [failed, setFailed] = useState(false)
  if (installed) return null
  return (
    <details className="install">
      <summary>{t('Installer sur le téléphone', 'Install on phone')}</summary>
      <div className="install-title">
        <img src="/inventory.svg" alt="" width="56" height="56" />
        <div>
          <strong>Inventory Manager</strong>
          <small>{t('Connexion Internet requise', 'Internet connection required')}</small>
        </div>
      </div>
      <p>
        {t(
          'Cet essai fonctionne sur cet ordinateur. Sur votre téléphone, ouvrez le lien privé fourni par l’administrateur après la mise en ligne.',
          'This trial runs on this computer. After deployment, open the private link from your Admin on your phone.',
        )}
      </p>
      {install && (
        <button className="primary" onClick={() => install().catch(() => setFailed(true))}>
          <Download size={20} />
          {t('Installer sur cet appareil', 'Install on this device')}
        </button>
      )}
      {failed && (
        <p role="alert" className="error">
          {t('Utilisez le menu du navigateur.', 'Use the browser menu below.')}
        </p>
      )}
      <h3>
        <Share size={18} />
        iPhone · Safari
      </h3>
      <p>
        {t(
          'Touchez Partager, puis Sur l’écran d’accueil. Activez Ouvrir comme app web et touchez Ajouter.',
          'Tap Share, then Add to Home Screen. Turn on Open as Web App and tap Add.',
        )}
      </p>
      <h3>
        <EllipsisVertical size={18} />
        Android · Chrome
      </h3>
      <p>
        {t(
          'Dans le menu, choisissez Installer et créer un raccourci, puis Installer.',
          'Open the menu, choose Install and create shortcut, then Install.',
        )}
      </p>
      <small>
        {t(
          'Ouvrez l’application depuis son icône. Connectez-vous avec votre propre compte si nécessaire.',
          'Open the app from its icon. If prompted, sign in with your own account.',
        )}
      </small>
    </details>
  )
}
