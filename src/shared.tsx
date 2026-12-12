import { Package } from 'lucide-react'
import { money, type Language, type Product } from './inventory.ts'
import type { Input } from './photos.ts'

export type Text = (fr: string, en: string) => string
export type UI = { t: Text; lang: Language }
export type Selection = { item?: Product; input?: Input; carton?: boolean; scannedCode?: string }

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
}: UI & {
  item: Product
  choose: () => void
  disabled?: boolean
}) {
  return (
    <button type="button" className="product" onClick={choose} disabled={disabled}>
      <span className="thumb">
        <Photo item={item} lazy />
      </span>
      <span>
        <strong>{item.name}</strong>
        <small>
          {money(item.cents, lang)} {t('l’unité', 'per item')}
        </small>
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
