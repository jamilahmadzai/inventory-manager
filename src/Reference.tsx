import { useState } from 'react'
import { Capture } from './Capture.tsx'
import {
  codeKey,
  findCode,
  isShared,
  InventoryError,
  type Product,
  type ReferenceChange,
} from './inventory.ts'
import type { Text } from './shared.tsx'

export function Reference({
  item,
  items,
  t,
  save,
  saving,
  offline,
}: {
  item: Product
  items: Product[]
  t: Text
  saving: boolean
  offline: boolean
  save: (change: ReferenceChange) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [photo, setPhoto] = useState<ReferenceChange['photo']>()
  const [code, setCode] = useState('')
  const [flag, setFlag] = useState(false)
  const [error, setError] = useState<'conflict' | 'changed' | 'save'>()
  const entered = code.trim()
  const duplicate = entered && (findCode(items, entered) || isShared(items, entered))
  const valid =
    !!(photo || flag || entered) &&
    !duplicate &&
    !busy &&
    !saving &&
    !offline &&
    (!error || error === 'save')
  async function submit() {
    if (!valid) return
    try {
      await save({
        id: item.id,
        version: item.referenceVersion ?? 0,
        photo,
        linkCode: entered || undefined,
        markShared: flag,
      })
    } catch (e) {
      setError(e instanceof InventoryError ? 'changed' : 'save')
    }
  }
  return (
    <>
      <h2 className="ref-name">{item.name}</h2>
      <p>
        {t(
          'Cadrez le produit de face ou scannez son code unitaire. Le stock reste inchangé.',
          'Photograph the front of the product or scan its individual code. Stock stays unchanged.',
        )}
      </p>
      <fieldset disabled={saving} className="reference">
        <Capture
          t={t}
          onBusy={(v) => {
            setBusy(v)
            if (v) setError(undefined)
          }}
          onResult={(data) => {
            setError(undefined)
            if (data.code) {
              if (item.code && codeKey(item.code) !== codeKey(data.code)) {
                setError('conflict')
                return
              }
              if (!item.code) setCode(data.code)
            }
            if (data.photo && data.signature && !data.code)
              setPhoto({ photo: data.photo, signature: data.signature })
          }}
        />
        {(photo || item.photo) && (
          <div className="review">
            <img src={photo?.photo ?? item.photo} alt={item.name} />
            <div>
              <strong>
                {photo ? t('Nouvelle photo', 'New photo') : t('Photo actuelle', 'Current photo')}
              </strong>
              {photo && (
                <button className="link" onClick={() => setPhoto(undefined)}>
                  {t('Annuler le choix', 'Discard photo')}
                </button>
              )}
            </div>
          </div>
        )}
        {item.code ? (
          <>
            <strong>Code · {item.code}</strong>
            <label className="flag">
              <input type="checkbox" checked={flag} onChange={(e) => setFlag(e.target.checked)} />
              {t(
                'Ce code est commun à plusieurs produits. Le retirer et le bloquer.',
                'Several products share this code. Unlink and block it.',
              )}
            </label>
          </>
        ) : (
          <label>
            {t('Code unitaire', 'Individual code')}
            <input
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                setError(undefined)
              }}
            />
            <small>
              {t('Choisissez un code unique pour ce format.', 'Only link a code unique to this size.')}
            </small>
          </label>
        )}
        {duplicate && (
          <p role="alert" className="error">
            {t(
              'Code partagé ou déjà attribué. Vérifiez le format.',
              'Shared or already assigned code. Check the size.',
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error === 'conflict'
              ? t(
                  'Code différent. Choisissez une photo de face sans code visible.',
                  'Code mismatch. Choose a front view without a visible code.',
                )
              : error === 'changed'
                ? t('Produit modifié. Rouvrez sa fiche.', 'Product changed. Reopen its details.')
                : t('Enregistrement impossible. Réessayez.', 'Unable to save. Try again.')}
          </p>
        )}
        <small>
          {t(
            'Une photo contenant un code sert uniquement à lire ce code.',
            'A photo with a readable code is used for the code only.',
          )}
        </small>
      </fieldset>
      <footer>
        <button className="primary" disabled={!valid} onClick={submit}>
          {saving ? t('Enregistrement…', 'Saving…') : t('Enregistrer', 'Save changes')}
        </button>
      </footer>
    </>
  )
}
