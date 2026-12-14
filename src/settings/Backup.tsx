import { limits } from '../limits.ts'
import { PasswordField } from '../PasswordField.tsx'
import { Feedback, type Text } from '../ui.tsx'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Download, ShieldCheck } from 'lucide-react'
import { api } from '../store.ts'
import { maxBytes, seal, unseal, type Manifest } from '../archive.ts'

type Status = {
  last: { created_at: string; verified_at: string } | null
  pending: string | null
  due: boolean
  daily?: { problem: boolean; copies: { day: string; created_at: string }[] }
}

function useBackupStatus() {
  const [status, setStatus] = useState<Status>()
  const [unavailable, setUnavailable] = useState(false)
  const generation = useRef(0)
  const update = useCallback((data: Status) => {
    if (
      typeof data.due !== 'boolean' ||
      (data.pending !== null && !Number.isFinite(Date.parse(data.pending))) ||
      (data.last !== null && !Number.isFinite(Date.parse(data.last?.created_at)))
    )
      throw Error('offline')
    generation.current++
    setStatus(data)
    setUnavailable(false)
  }, [])
  const refresh = useCallback(async () => {
    if (document.hidden) return
    const id = ++generation.current
    try {
      const data = await api<Status>('backup')
      if (id === generation.current) update(data)
    } catch {
      if (id === generation.current) setUnavailable(true)
    }
  }, [update])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(refresh, 15 * 60 * 1000)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      generation.current++
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [refresh])
  return { status, unavailable, refresh, update }
}

async function readFile(file: File, phrase: string) {
  if (file.size > maxBytes) throw Error('limit')
  return unseal(new Uint8Array(await file.arrayBuffer()), phrase)
}
async function photo(id: string) {
  const response = await fetch('/api/photo/' + id, {
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  }).catch(() => {
    throw Error('photo')
  })
  if (!response.ok) throw Error('photo')
  return new Uint8Array(await response.arrayBuffer())
}

export function Backup({ t }: { t: Text }) {
  const { status, unavailable, refresh, update } = useBackupStatus()
  const mounted = useRef(true)
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState(false)
  const [file, setFile] = useState<{
    url: string
    name: string
    digest: string
    size: number
    products: number
    photos: number
    movements: number
  }>()
  const [error, setError] = useState('')
  const [checked, setChecked] = useState<string>()
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url)
    },
    [file],
  )
  function switchMode() {
    setVerify(!verify)
    setFile(undefined)
    setError('')
    setChecked(undefined)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const fields = new FormData(form)
    const phrase = String(fields.get('phrase'))
    const chosen = fields.get('archive') as File
    setError('')
    setChecked(undefined)
    setBusy(true)
    try {
      if (!verify && (phrase.trim().length < limits.passphrase.min || phrase !== fields.get('repeat')))
        throw Error('match')
      const previous = chosen?.name ? await readFile(chosen, phrase) : undefined
      if (verify) {
        if (!previous) throw Error('invalid')
        if (file && previous.digest !== file.digest) throw Error('different')
        if (!mounted.current) return
        const result = await api<Status>('backup', { action: 'verify', digest: previous.digest })
        if (!mounted.current) return
        if (!result.last || Date.parse(result.last.created_at) < Date.parse(previous.data.created))
          throw Error('offline')
        update(result)
        setChecked(previous.data.created)
        setFile(undefined)
      } else {
        if (!mounted.current) return
        const data = await api<Manifest>('backup', { action: 'create' })
        if (!mounted.current) return
        void refresh()
        const archive = await seal(data, phrase, photo, previous?.photos, (done, total) => {
          if (!mounted.current) throw Error('cancelled')
          setProgress({ done, total })
        })
        if (!mounted.current) return
        setFile({
          url: URL.createObjectURL(archive.blob),
          digest: archive.digest,
          size: archive.blob.size,
          products: data.products.length,
          photos: data.products.filter((p) => p.digest).length,
          movements: data.movements.length,
          name: 'pamir-inventory-' + data.created.replace(/[:.]/g, '-') + '.imbackup',
        })
        setVerify(true)
      }
      form.reset()
    } catch (e) {
      // Web Crypto can reject a wrong passphrase or damaged file with an empty message.
      setError(e instanceof Error && e.message ? e.message : 'invalid')
    } finally {
      setBusy(false)
      setProgress(undefined)
    }
  }
  const last = status?.last
  const daily = status?.daily
  const date = (at: string) =>
    new Date(at).toLocaleString(t('fr-FR', 'en-GB'), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Europe/Paris',
    })
  return (
    <details className="backup" data-dirty={file || busy ? true : undefined}>
      <summary>
        <ShieldCheck size={20} />
        <span>
          <span>{t('Sauvegarde chiffrée', 'Encrypted backup')}</span>
          {unavailable ? (
            <small>{t('Vérifier les sauvegardes', 'Check backup status')}</small>
          ) : daily?.problem ? (
            <small>{t('Vérifier la sauvegarde automatique', 'Check automatic backup')}</small>
          ) : status?.pending ? (
            <small>{t('Export non vérifié', 'Unverified export')}</small>
          ) : daily ? (
            <small>
              {t('Automatique', 'Automatic')} · {daily.copies.length} / 7
            </small>
          ) : (
            status?.due && <small>{t('Sauvegarde du jour à faire', 'Daily backup due')}</small>
          )}
        </span>
      </summary>
      {unavailable && (
        <div>
          <p>{t('État des sauvegardes indisponible.', 'Backup status unavailable.')}</p>
          <button type="button" className="link" onClick={refresh}>
            {t('Actualiser', 'Refresh status')}
          </button>
        </div>
      )}
      {last && (
        <small>
          {t('Dernière sauvegarde vérifiée', 'Latest verified backup')} · {date(last.created_at)} · Paris
        </small>
      )}
      {daily && !unavailable && (
        <>
          <p>
            {t(
              'Chaque soir à 22 h (Paris). Seules les 7 dernières sauvegardes automatiques vérifiées sont conservées.',
              'Every night at 22:00 Paris time. The last 7 verified automatic backups are kept.',
            )}
          </p>
          {daily.problem && (
            <Feedback>
              {t(
                'Sauvegarde ou nettoyage à vérifier. Créez une copie manuelle par précaution.',
                'Check the backup or cleanup job. Save a manual copy as a precaution.',
              )}
            </Feedback>
          )}
          {daily.copies.length > 0 && (
            <details>
              <summary>{t('Télécharger une sauvegarde', 'Download a backup')}</summary>
              <small>
                {t(
                  'La phrase secrète de ces fichiers est dans le coffre Supabase du propriétaire.',
                  'These files use the recovery passphrase in the owner’s Supabase Vault.',
                )}
              </small>
              {daily.copies.map((copy) => (
                <a
                  className="link"
                  key={copy.day}
                  href={'/api/backup/' + copy.day}
                  download={'pamir-inventory-' + copy.day + '.imbackup'}
                >
                  <Download size={18} />
                  {date(copy.created_at)} · Paris
                </a>
              ))}
            </details>
          )}
          <h3>{t('Copie manuelle', 'Manual copy')}</h3>
        </>
      )}
      <p>
        {t(
          'Conservez une copie des stocks, de l’historique et des photos dans un espace privé séparé. Toute modification ultérieure sera perdue en cas de restauration.',
          'Keep a copy of stock, history and photos in separate private storage. Restoring loses changes made after the backup.',
        )}
      </p>
      {!file && !busy && status?.pending && (
        <small>
          {t('Export non vérifié', 'Unverified export')} · {date(status.pending)} · Paris.{' '}
          {t(
            'Vérifiez le fichier enregistré ou créez une nouvelle sauvegarde.',
            'Verify the saved file or create a new backup.',
          )}
        </small>
      )}
      {file && (
        <div className="backup-download">
          <small>
            {file.products} {file.products === 1 ? t('produit', 'product') : t('produits', 'products')} ·{' '}
            {file.movements}{' '}
            {file.movements === 1 ? t('opération', 'movement') : t('opérations', 'movements')} ·{' '}
            {file.photos} {file.photos === 1 ? 'photo' : 'photos'} · {Math.ceil(file.size / 1024)}{' '}
            {t('Kio', 'KiB')}
          </small>
          <a className="primary" href={file.url} download={file.name}>
            <Download size={20} />
            {t('Télécharger le fichier', 'Download backup')}
          </a>
          <small>{file.name}</small>
        </div>
      )}
      {checked && (
        <Feedback success>
          {t('Fichier vérifié. Aucun stock modifié.', 'File verified. Inventory unchanged.')}{' '}
          {date(checked)} · Paris
        </Feedback>
      )}
      {progress && (
        <p role="status">
          {progress.done === progress.total
            ? t('Chiffrement…', 'Encrypting…')
            : 'Photos · ' + progress.done + ' / ' + progress.total}
        </p>
      )}
      <form
        key={String(verify)}
        onSubmit={submit}
        onChange={() => {
          setChecked(undefined)
          setError('')
        }}
      >
        <fieldset disabled={busy}>
          {verify && (
            <p>
              {t(
                'Sélectionnez le fichier enregistré et saisissez sa phrase secrète pour le vérifier.',
                'Select the saved file and enter its passphrase to verify it.',
              )}
            </p>
          )}
          <label>
            {verify
              ? t('Fichier enregistré', 'Saved backup')
              : t('Sauvegarde précédente (facultatif)', 'Previous backup (optional)')}
            <input type="file" name="archive" required={verify} />
          </label>
          {!verify && (
            <small>
              {t(
                'Avec la même phrase, les photos inchangées seront reprises du fichier précédent. Chaque sauvegarde est complète.',
                'Reuse unchanged photos with the same passphrase. Each backup is complete.',
              )}
            </small>
          )}
          <PasswordField t={t} label={t('Phrase secrète', 'Backup passphrase')} name="phrase" />
          {!verify && (
            <>
              <small>
                {t(
                  '16 caractères minimum. Utilisez une phrase unique et gardez-la séparément. Impossible de la récupérer.',
                  'Use a unique passphrase of at least 16 characters. Keep it separately. It cannot be recovered.',
                )}
              </small>
              <PasswordField t={t} label={t('Répétez la phrase', 'Repeat passphrase')} name="repeat" />
            </>
          )}
          {error && (
            <Feedback>
              {error === 'different'
                ? t(
                    'Choisissez le fichier que vous venez de créer.',
                    'Choose the file you just created.',
                  )
                : error === 'match'
                  ? t(
                      'Vérifiez les deux phrases (16 caractères minimum).',
                      'Match both passphrases using at least 16 characters.',
                    )
                  : error === 'limit'
                    ? t(
                        'Limite de 64 Mio dépassée. Conservez la sauvegarde précédente.',
                        '64 MiB limit exceeded. Keep the previous backup.',
                      )
                    : error === 'offline' || error === 'photo' || error === 'forbidden'
                      ? t(
                          'Vérifiez votre accès et la connexion, puis réessayez.',
                          'Check access and connection, then try again.',
                        )
                      : t(
                          'Vérifiez le fichier, le magasin et la phrase secrète.',
                          'Check the file, shop and passphrase.',
                        )}
            </Feedback>
          )}
          <button className="secondary">
            {busy
              ? t('En cours…', 'Working…')
              : verify
                ? t('Vérifier le fichier', 'Verify file')
                : t('Créer la sauvegarde', 'Create backup')}
          </button>
          <button type="button" className="link" onClick={switchMode}>
            {verify
              ? t('Nouvelle sauvegarde', 'New backup')
              : t('Vérifier un fichier existant', 'Verify existing backup')}
          </button>
        </fieldset>
      </form>
    </details>
  )
}
