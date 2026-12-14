import { limits } from './limits.ts'
import { CategoryField } from './Catalogue.tsx'
import { Feedback } from './Feedback.tsx'
import { useState } from 'react'
import { useLabel } from './useLabel.ts'
import { Capture } from './Capture.tsx'
import {
  cleanCategory,
  codeKey,
  findCode,
  isShared,
  searchName,
  errorCode,
  type Product,
  type ReferenceChange,
} from './inventory.ts'
import type { Text } from './shared.tsx'

export function Reference({
  item,
  manage,
  items,
  t,
  save,
  saving,
  offline,
}: {
  item: Product
  manage: boolean
  items: Product[]
  t: Text
  saving: boolean
  offline: boolean
  save: (change: ReferenceChange) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [photo, setPhoto] = useState<ReferenceChange['photo']>()
  const [correction, setCorrection] = useState<string>()
  const { reading, name: detected } = useLabel(
    photo?.photo ?? (manage && !item.labelName ? item.photo : undefined),
  )
  const label = correction ?? (photo ? detected : (item.labelName ?? detected)) ?? ''
  const labelChanged = label.trim() !== (item.labelName ?? '')
  const [category, setCategory] = useState(item.category ?? '')
  const [name, setName] = useState(item.name)
  const [code, setCode] = useState(item.code ?? '')
  const [unblock, setUnblock] = useState<string>()
  const [flag, setFlag] = useState(false)
  const [error, setError] = useState<'conflict' | 'changed' | 'save' | 'duplicate'>()
  const unit = flag ? '' : code.trim()
  const codeChanged = !flag && unit !== (item.code ?? '')
  const renamed = name.trim() !== item.name
  const categoryChanged = cleanCategory(category) !== (item.category ?? '')
  const dirty = !!(labelChanged || categoryChanged || photo || flag || codeChanged || renamed || unblock)
  const others = items.filter((p) => p.id !== item.id)
  const duplicateName = renamed && others.some((p) => searchName(p.name) === searchName(name))
  const duplicate =
    !!unit &&
    (codeKey(unit) === codeKey(item.carton?.code) ||
      findCode(others, unit) ||
      (isShared(items, unit) && codeKey(unit) !== unblock))
  const valid =
    dirty &&
    !!name.trim() &&
    !duplicateName &&
    !duplicate &&
    !busy &&
    !reading &&
    !saving &&
    !offline &&
    (!error || error === 'save')
  async function submit() {
    if (!valid) return
    try {
      await save({
        id: item.id,
        version: item.referenceVersion ?? 0,
        category: categoryChanged ? cleanCategory(category) || null : undefined,
        name: renamed ? name.trim() : undefined,
        photo,
        labelName: labelChanged || photo ? label.trim() || null : undefined,
        linkCode: codeChanged ? unit || null : undefined,
        markShared: flag,
        unblockCode: unblock,
      })
    } catch (e) {
      const reason = errorCode(e)
      setError(reason === 'changed' || reason === 'duplicate' ? reason : 'save')
    }
  }
  return (
    <>
      {!manage && <h2 className="ref-name">{item.name}</h2>}
      <p>
        {t(
          'Les modifications ne changent ni le stock ni l’historique.',
          'Changes here keep stock and history intact.',
        )}
      </p>
      <fieldset
        disabled={saving}
        className="reference"
        data-dirty={dirty}
        onChange={() => {
          if (error === 'duplicate') setError(undefined)
        }}
      >
        {manage && (
          <label>
            {t('Nom du produit', 'Product name')}
            <input
              maxLength={limits.productName}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {duplicateName && (
              <small className="error" role="alert">
                {t('Nom déjà utilisé.', 'Name already in use.')}
              </small>
            )}
          </label>
        )}
        {manage && <CategoryField items={items} value={category} change={setCategory} t={t} />}
        <Capture
          t={t}
          retake={!!photo}
          onBusy={(v) => {
            setBusy(v)
            if (v) setError(undefined)
          }}
          onResult={(data) => {
            setError(undefined)
            if (data.code) {
              if (item.code && (code || flag) && codeKey(item.code) !== codeKey(data.code)) {
                setError('conflict')
                return
              }
              if (!flag) setCode(data.code)
            }
            if (data.photo && data.signature && !data.code) {
              setCorrection(undefined)
              setPhoto({ photo: data.photo, signature: data.signature })
            }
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
                <button
                  className="link"
                  onClick={() => {
                    setCorrection(undefined)
                    setPhoto(undefined)
                  }}
                >
                  {t('Annuler le choix', 'Discard photo')}
                </button>
              )}
            </div>
          </div>
        )}
        {reading ? (
          <small role="status">{t('Lecture de l’étiquette…', 'Reading label…')}</small>
        ) : (photo || item.photo) && manage ? (
          <label>
            {t('Nom sur l’étiquette', 'Name on the package')}
            <input
              value={label}
              maxLength={limits.productName}
              onChange={(event) => setCorrection(event.target.value)}
            />
          </label>
        ) : (
          label && (
            <small>
              {t('Sur l’étiquette', 'On the label')} · {label}
            </small>
          )
        )}
        {manage || !item.code ? (
          <label>
            {t('Code unitaire', 'Individual code')}
            <input
              maxLength={limits.code}
              disabled={flag}
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                setError(undefined)
              }}
            />
            <small>
              {item.code
                ? t(
                    'Effacez le code pour le dissocier ou en scanner un autre.',
                    'Clear the code to unlink it or scan a replacement.',
                  )
                : t(
                    'Choisissez un code unique pour ce format.',
                    'Only link a code unique to this size.',
                  )}
            </small>
          </label>
        ) : (
          <strong>Code · {item.code}</strong>
        )}
        {item.code && code === item.code && (
          <label className="flag">
            <input type="checkbox" checked={flag} onChange={(e) => setFlag(e.target.checked)} />
            {t(
              'Ce code est commun à plusieurs produits. Le retirer et le bloquer.',
              'Several products share this code. Unlink and block it.',
            )}
          </label>
        )}
        {manage &&
          item.sharedCodes?.map((value) => (
            <button
              key={value}
              className="link"
              aria-pressed={unblock === value}
              onClick={() => setUnblock(unblock === value ? undefined : value)}
            >
              {unblock === value
                ? t('Annuler le déblocage', 'Cancel unblock')
                : t('Débloquer', 'Unblock')}{' '}
              · {value}
            </button>
          ))}
        {(duplicate || error === 'duplicate') && (
          <p role="alert" className="error">
            {t(
              'Code partagé ou déjà attribué. Vérifiez le format.',
              'Shared or already assigned code. Check the size.',
            )}
          </p>
        )}
        {error && error !== 'duplicate' && (
          <Feedback>
            {error === 'conflict'
              ? t(
                  'Code différent. Choisissez une photo de face sans code visible.',
                  'Code mismatch. Choose a front view without a visible code.',
                )
              : error === 'changed'
                ? t('Produit modifié. Rouvrez sa fiche.', 'Product changed. Reopen its details.')
                : t('Enregistrement impossible. Réessayez.', 'Unable to save. Try again.')}
          </Feedback>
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
