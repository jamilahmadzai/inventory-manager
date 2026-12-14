import { Package } from 'lucide-react'
import { money, type Language, type Product } from './inventory.ts'
import type { Input } from './photos.ts'

export type Text = (fr: string, en: string) => string
export type UI = { t: Text; lang: Language }
export type Selection = {
  name?: string
  quantity?: string
  item?: Product
  input?: Input
  carton?: boolean
  scannedCode?: string
}

export function Photo({ item, lazy }: { item: Product; lazy?: boolean }) {
  return item.photo ? (
    <img src={item.photo} alt="" loading={lazy ? 'lazy' : 'eager'} />
  ) : (
    <Package size={32} aria-hidden="true" />
  )
}

export function ProductRow({
  item,
  lang,
  t,
  choose,
  disabled = false,
  similarity,
  labelMatch,
}: UI & {
  item: Product
  choose: () => void
  disabled?: boolean
  similarity?: number
  labelMatch?: true | 'partial'
}) {
  // Keep the pack size at the end visible even when the middle of a long name is clipped.
  const tail =
    item.name.length > 44
      ? (item.name.match(/\s+\S.{0,13}$/u)?.[0] ?? Array.from(item.name).slice(-8).join(''))
      : ''
  return (
    <button type="button" className="product" onClick={choose} disabled={disabled}>
      <span className="thumb">
        <Photo item={item} lazy />
      </span>
      <span>
        {tail ? (
          <strong className="long-name" title={item.name}>
            <span>{item.name.slice(0, -tail.length)}</span>
            {tail}
          </strong>
        ) : (
          <strong>{item.name}</strong>
        )}
        <small>
          {item.category && item.category + ' · '}
          {money(item.cents, lang)} {t('l’unité', 'per item')}
        </small>
        {similarity !== undefined && (
          <small className="similarity">
            {labelMatch && (
              <>
                {labelMatch === 'partial'
                  ? t('Texte partiel', 'Partial label')
                  : t('Nom lu sur l’étiquette', 'Name on label')}
                {labelMatch === true && item.labelName && ' · ' + item.labelName}
              </>
            )}
            {similarity > 0 && (
              <>
                {labelMatch && <br />}
                {t('Ressemblance', 'Visual similarity')} · {Math.round(similarity * 100)}%
              </>
            )}
          </small>
        )}
      </span>
      {item.count ? (
        <b>{item.count}</b>
      ) : (
        <span className="empty-count">
          <b>0</b>
          <strong className="error">{t('Épuisé', 'Sold out')}</strong>
        </span>
      )}
    </button>
  )
}
