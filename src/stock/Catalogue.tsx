import { limits } from '../limits.ts'
import { ArrowDownUp, ChevronDown, Tag } from 'lucide-react'
import { normalized, searchProducts, type Product } from '../inventory.ts'
import { ProductRow } from './ProductRow.tsx'
import type { Text, UI } from '../ui.tsx'

function categories(items: Product[]) {
  const values = new Map<string, string>()
  for (const { category } of items) {
    if (category) values.set(normalized(category), category)
  }
  return [...values].sort((a, b) => a[1].localeCompare(b[1], 'fr'))
}

export function CategoryField({
  items,
  value,
  change,
  t,
}: {
  items: Product[]
  value: string
  change: (value: string) => void
  t: Text
}) {
  return (
    <label>
      {t('Catégorie', 'Category')}
      <input
        list="categories"
        maxLength={limits.category}
        value={value}
        placeholder={t('Choisir ou saisir', 'Choose or type')}
        onChange={(e) => change(e.target.value)}
      />
      <datalist id="categories">
        {categories(items).map(([key, name]) => (
          <option key={key} value={name} />
        ))}
      </datalist>
    </label>
  )
}

export function Catalogue({
  items,
  query,
  category,
  sort,
  filter,
  order,
  archived,
  choose,
  t,
  lang,
}: UI & {
  items: Product[]
  query: string
  category: string
  sort: string
  filter: (value: string) => void
  order: (value: string) => void
  archived: boolean
  choose: (item: Product) => void
}) {
  const options = categories(items)
  const matches = searchProducts(items, query).filter(
    (p) => !category || (p.category ? 'group-' + normalized(p.category) : 'none') === category,
  )
  const sorts = [
    ['recent', t('Récents', 'Recent')],
    ['az', t('Nom A – Z', 'Name A – Z')],
    ['za', t('Nom Z – A', 'Name Z – A')],
    ['low', t('Stock ↑', 'Stock ↑')],
    ['high', t('Stock ↓', 'Stock ↓')],
    ['cheap', t('Prix ↑', 'Price ↑')],
    ['costly', t('Prix ↓', 'Price ↓')],
  ]
  if (sort !== 'recent') {
    const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' })
    matches.sort((a, b) => {
      const byName = collator.compare(a.name, b.name)
      if (sort === 'az' || sort === 'za') return sort === 'az' ? byName : -byName
      const diff = sort === 'low' || sort === 'high' ? a.count - b.count : a.cents - b.cents
      return (sort === 'low' || sort === 'cheap' ? diff : -diff) || byName
    })
  }
  return (
    <>
      <div className="filters">
        <label>
          <Tag size={16} aria-hidden="true" />
          <select
            aria-label={t('Catégorie', 'Category')}
            value={category}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">{t('Catégories', 'All categories')}</option>
            {options.map(([key, name]) => (
              <option key={key} value={'group-' + key}>
                {name}
              </option>
            ))}
            {category.startsWith('group-') && !options.some(([key]) => 'group-' + key === category) && (
              <option value={category}>{category.slice(6)}</option>
            )}
            <option value="none">{t('Sans catégorie', 'Uncategorized')}</option>
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </label>
        <label>
          <ArrowDownUp size={16} aria-hidden="true" />
          <select
            aria-label={t('Trier par', 'Sort by')}
            value={sort}
            onChange={(e) => order(e.target.value)}
          >
            {sorts.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </label>
      </div>
      <div className="between">
        <h2>{archived ? t('Produits archivés', 'Archived products') : t('Produits', 'Products')}</h2>
        <small>{t('En stock', 'In stock')}</small>
      </div>
      {matches.map((item) => (
        <ProductRow key={item.id} item={item} t={t} lang={lang} choose={() => choose(item)} />
      ))}
      {!matches.length && <p>{t('Aucun produit trouvé.', 'No products found.')}</p>}
      {category && (
        <button className="link" onClick={() => filter('')}>
          {t('Effacer le filtre', 'Clear category filter')}
        </button>
      )}
    </>
  )
}
