import { ArrowDownToLine, ArrowUpFromLine, Check, Search } from 'lucide-react'
import type { Mode, Product } from './inventory.ts'
import type { UI } from './shared.tsx'
import type { BackupState } from './Backup.tsx'
import type { Navigate } from './navigation.ts'
import { Dashboard } from './Dashboard.tsx'
import { Catalogue } from './Catalogue.tsx'
import { StockActions } from './StockActions.tsx'

export const initialFilters = { archived: false, category: '', sort: 'recent', query: '' }
type Filters = typeof initialFilters

export function Home({
  items,
  filters,
  setFilters,
  notice,
  backups,
  go,
  disabled,
  ...ui
}: UI & {
  items: Product[]
  filters: Filters
  setFilters: (next: Filters) => void
  notice?: { item: Product; received: boolean }
  backups?: BackupState
  go: Navigate
  disabled: boolean
}) {
  const { t } = ui
  const { archived, category, sort, query } = filters
  const archiveCount = items.filter((p) => p.archived).length
  const showingArchive = archived && !!archiveCount
  const canSell = items.some((p) => !p.archived && p.count > 0)
  const start = (mode: Mode) => go({ page: 'identify', mode })
  return (
    <>
      {notice && (
        <>
          <p className="success" role="status">
            <Check /> {notice.item.name} · {notice.item.count} {t('en stock', 'in stock')}
          </p>
          {notice.received ? (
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
      {!showingArchive && <Dashboard items={items} {...ui} />}
      {backups &&
        !showingArchive &&
        items.length > 0 &&
        (backups.unavailable || backups.status?.pending || backups.status?.due) && (
          <button className="link backup-reminder" onClick={() => go({ page: 'team', backup: true })}>
            {backups.unavailable
              ? t('Vérifier les sauvegardes', 'Check backup status')
              : backups.status?.pending
                ? t('Export non vérifié', 'Unverified export')
                : t('Sauvegarde du jour à faire', 'Daily backup due')}
          </button>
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
