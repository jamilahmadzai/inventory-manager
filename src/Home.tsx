import { ArrowDownToLine, ArrowUpFromLine, Check, Search } from 'lucide-react'
import { money, searchProducts, type Mode, type Product, type Movement } from './inventory.ts'
import type { UI } from './shared.tsx'
import type { Navigate } from './navigation.ts'
import { Catalogue } from './Catalogue.tsx'
import { StockActions } from './StockActions.tsx'

export const initialFilters = { archived: false, category: '', sort: 'recent', query: '' }
type Filters = typeof initialFilters

export type StockNotice = Pick<Movement, 'delta' | 'balance' | 'totalCents'> & { name: string }

export function Confirmation({
  notice,
  t,
  lang,
  scanning,
}: UI & { notice: StockNotice; scanning?: boolean }) {
  const sold = notice.delta < 0
  return (
    <p className="success" role="status">
      <Check aria-hidden="true" />
      <span>
        <strong>{notice.name}</strong>
        <br />
        {sold ? t('Vendu', 'Sold') : t('Ajouté', 'Added')} {Math.abs(notice.delta)}
        {sold && notice.totalCents !== undefined && ' · ' + money(notice.totalCents, lang)}
        {' · '}
        {notice.balance}{' '}
        {sold
          ? t('en stock après vente', 'in stock after sale')
          : t('en stock après réception', 'in stock after delivery')}
        {scanning && <small>{t('Présentez le prochain code.', 'Show the next code.')}</small>}
      </span>
    </p>
  )
}

export function Home({
  items,
  filters,
  setFilters,
  notice,
  go,
  disabled,
  ...ui
}: UI & {
  items: Product[]
  filters: Filters
  setFilters: (next: Filters) => void
  notice?: StockNotice
  go: Navigate
  disabled: boolean
}) {
  const { t } = ui
  const { archived, category, sort, query } = filters
  const archiveCount = items.filter((p) => p.archived).length
  const showingArchive = archived && !!archiveCount
  const canSell = items.some((p) => !p.archived && p.count > 0)
  const start = (mode: Mode) => {
    const unmatched = mode === 'receive' && query.trim() && !searchProducts(items, query).length
    go({ page: 'identify', mode, initialQuery: unmatched ? query : undefined })
  }
  return (
    <>
      {notice && (
        <>
          <Confirmation notice={notice} {...ui} />
          {notice.delta > 0 ? (
            <button className="link" onClick={() => start('receive')}>
              <ArrowDownToLine size={20} />
              {t('Ajouter un autre produit', 'Add another product')}
            </button>
          ) : (
            canSell && (
              <button className="link" onClick={() => start('sell')}>
                <ArrowUpFromLine size={20} />
                {t('Vente suivante', 'Next sale')}
              </button>
            )
          )}
        </>
      )}
      {items.length ? (
        <>
          {!!archiveCount && (
            <button
              className="link"
              onClick={() => {
                setFilters({ ...initialFilters, sort, archived: !showingArchive })
              }}
            >
              {showingArchive
                ? t('Voir les produits actifs', 'Show active products')
                : t('Produits archivés', 'Archived products') + ' (' + archiveCount + ')'}
            </button>
          )}
          <label className="search">
            <Search />
            <input
              type="search"
              value={query}
              aria-label={t('Rechercher', 'Search')}
              placeholder={t('Rechercher un produit', 'Search products')}
              onChange={(e) => setFilters({ ...filters, query: e.target.value })}
            />
          </label>
          <Catalogue
            {...ui}
            items={items.filter((p) => !!p.archived === showingArchive)}
            archived={showingArchive}
            query={query}
            category={category}
            filter={(category) => setFilters({ ...filters, category })}
            sort={sort}
            order={(sort) => setFilters({ ...filters, sort })}
            choose={(item) => go({ page: 'details', item })}
          />
        </>
      ) : (
        <section className="empty">
          <img src="/crate.svg" alt="" />
          <h2>{t('Votre première livraison', 'Your first delivery')}</h2>
          <p>
            {t(
              'Scannez un article ou choisissez sa photo pour ajouter toute la quantité reçue.',
              'Scan one item or choose its photo to add the entire delivery.',
            )}
          </p>
        </section>
      )}
      {!showingArchive && <StockActions disabled={disabled} canSell={canSell} start={start} t={t} />}
    </>
  )
}
