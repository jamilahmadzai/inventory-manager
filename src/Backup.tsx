import { useEffect, useState, type FormEvent } from 'react'
import { Download, ShieldCheck } from 'lucide-react'
import { api } from './store.ts'
import { maxBytes, seal, unseal, type Manifest } from './archive.ts'
import type { Text } from './shared.tsx'

type Status = { last: { created_at: string; verified_at: string } | null }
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
  const [status, setStatus] = useState<Status>()
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState(false)
  const [file, setFile] = useState<{ url: string; name: string }>()
  const [error, setError] = useState('')
  const [checked, setChecked] = useState(false)
  useEffect(() => {
    api<Status>('backup')
      .then(setStatus)
      .catch(() => setError('offline'))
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
    setChecked(false)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const fields = new FormData(form)
    const phrase = String(fields.get('phrase'))
    const chosen = fields.get('archive') as File
    setError('')
    setChecked(false)
    setBusy(true)
    try {
      if (!verify && (phrase.trim().length < 16 || phrase !== fields.get('repeat'))) throw Error('match')
      const previous = chosen?.name ? await readFile(chosen, phrase) : undefined
      if (verify) {
        if (!previous) throw Error('invalid')
        setStatus(await api<Status>('backup', { action: 'verify', digest: previous.digest }))
        setChecked(true)
        setFile(undefined)
      } else {
        const data = await api<Manifest>('backup', { action: 'create' })
        const archive = await seal(data, phrase, photo, previous?.photos)
        setFile({
          url: URL.createObjectURL(archive),
          name: 'pamir-inventory-' + data.created.replace(/[:.]/g, '-') + '.imbackup',
        })
        setVerify(true)
      }
      form.reset()
    } catch (e) {
      setError((e as Error).message || 'invalid')
    } finally {
      setBusy(false)
    }
  }
  const last = status?.last
  const due = status && (!last || Date.now() - Date.parse(last.created_at) >= 86400000)
  const date = (at: string) =>
    new Date(at).toLocaleString(t('fr-FR', 'en-GB'), { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <details className="backup">
      <summary>
        <ShieldCheck size={20} />
        <span>
          <span>{t('Sauvegarde chiffrée', 'Encrypted backup')}</span>
          {due && <small>{t('Sauvegarde du jour à faire', 'Daily backup due')}</small>}
        </span>
      </summary>
      {last && (
        <small>
          {t('Dernière sauvegarde vérifiée', 'Latest verified backup')} · {date(last.created_at)}
        </small>
      )}
      <p>
        {t(
          'Chaque jour, conservez le fichier avec les stocks, l’historique et les photos dans un espace privé séparé. Les changements ultérieurs seront perdus en cas de restauration.',
          'Save stock, history and photos to separate private storage daily. Restoring loses changes made after the backup.',
        )}
      </p>
      {file && (
        <a className="primary" href={file.url} download={file.name}>
          <Download size={20} />
          {t('Télécharger le fichier', 'Download backup')}
        </a>
      )}
      {checked && (
        <p className="success" role="status">
          <ShieldCheck />
          {t('Fichier vérifié. Aucun stock modifié.', 'File verified. Inventory unchanged.')}
        </p>
      )}
      <form key={String(verify)} onSubmit={submit}>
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
          <label>
            {t('Phrase secrète', 'Backup passphrase')}
            <input
              name="phrase"
              type="password"
              autoComplete="new-password"
              minLength={16}
              maxLength={256}
              required
            />
          </label>
          {!verify && (
            <>
              <small>
                {t(
                  '16 caractères minimum. Utilisez une phrase unique et gardez-la séparément. Impossible de la récupérer.',
                  'Use a unique passphrase of at least 16 characters. Keep it separately. It cannot be recovered.',
                )}
              </small>
              <label>
                {t('Répétez la phrase', 'Repeat passphrase')}
                <input
                  type="password"
                  name="repeat"
                  autoComplete="new-password"
                  minLength={16}
                  maxLength={256}
                  required
                />
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error === 'match'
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
            </p>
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
