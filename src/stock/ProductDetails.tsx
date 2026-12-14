import { Check } from 'lucide-react'
import { useState } from 'react'
import { money, type Product, type ReferenceChange } from '../inventory.ts'
import { Photo } from './ProductRow.tsx'
import { Feedback, type UI } from '../ui.tsx'
import { History } from './History.tsx'
import { bulkLabel, editLabel, type Navigate } from '../navigation.ts'
import { StockActions } from './StockActions.tsx'

export function ProductDetails({
  item,
  updated,
  reversed,
  disabled,
  manage,
  saveReference,
  go,
  ...ui
}: UI & {
  item: Product
  updated?: boolean
  reversed?: boolean
  disabled: boolean
  manage: boolean
  saveReference: (change: ReferenceChange) => Promise<void>
  go: Navigate
}) {
  const { t, lang } = ui
  const [archiveError, setArchiveError] = useState(false)
  async function toggleArchive() {
    if (
      !item.archived &&
      !window.confirm(
        t(
          'Archiver « ' +
            item.name +
            ' » ? Le stock (' +
            item.count +
            ') et l’historique seront conservés.',
          'Archive “' + item.name + '”? Stock (' + item.count + ') and history will be kept.',
        ),
      )
    )
      return
    setArchiveError(false)
    try {
      await saveReference({ id: item.id, version: item.referenceVersion ?? 0, archived: !item.archived })
    } catch {
      setArchiveError(true)
    }
  }

  return (
    <>
      <div className={item.photo ? 'product-heading' : 'product-heading no-photo'}>
        <div className={item.photo ? 'hero' : 'thumb'}>
          <Photo item={item} />
        </div>
        <div>
          <h2>{item.name}</h2>
          {item.labelName && (
            <small>
              {t('Sur l’étiquette', 'On the label')} · {item.labelName}
            </small>
          )}
          {item.category && <small>{item.category}</small>}
          <p>
            {money(item.cents, lang)} · {item.count} {t('en stock', 'in stock')}
          </p>
        </div>
      </div>
      {item.code && <small>Code · {item.code}</small>}
      {item.carton && (
        <small>
          {t('Carton', 'Case')} × {item.carton.units} · {item.carton.code}
        </small>
      )}
      {updated && (
        <p role="status" className="success">
          <Check />
          {reversed
            ? t('Annulation enregistrée', 'Reversal saved')
            : t('Fiche mise à jour', 'Product updated')}
        </p>
      )}
      {item.archived && <strong>{t('Produit archivé', 'Archived product')}</strong>}
      {archiveError && (
        <Feedback>
          {t(
            'Échec de la mise à jour. Vérifiez la fiche et réessayez.',
            'Update failed. Review the product and retry.',
          )}
        </Feedback>
      )}
      {!item.archived && (
        <StockActions
          t={t}
          disabled={disabled}
          canSell={item.count > 0}
          start={(mode) => go({ page: 'entry', mode, selection: { item }, fromDetails: true })}
        />
      )}
      {manage ? (
        item.archived ? (
          <button className="link" disabled={disabled} onClick={toggleArchive}>
            {t('Restaurer le produit', 'Restore product')}
          </button>
        ) : (
          <details className="manage-product">
            <summary>{t('Gérer le produit', 'Manage product')}</summary>
            <div className="pair bulk-actions">
              {(['add', 'remove'] as const).map((bulk) => (
                <button
                  key={bulk}
                  className="secondary"
                  disabled={disabled || (bulk === 'remove' && !item.count)}
                  onClick={() => go({ page: 'amend', item, bulk })}
                >
                  {bulkLabel(bulk, t)}
                </button>
              ))}
            </div>

            <div className="pair product-tools">
              <button
                className="link"
                disabled={disabled}
                onClick={() => go({ page: 'reference', item })}
              >
                {editLabel(true, t)}
              </button>
              <button className="link" disabled={disabled} onClick={() => go({ page: 'amend', item })}>
                {t('Prix et stock', 'Price and stock')}
              </button>
            </div>
            <button className="link archive-action" disabled={disabled} onClick={toggleArchive}>
              {t('Archiver le produit', 'Archive product')}
            </button>
          </details>
        )
      ) : (
        !item.archived && (
          <button className="link" disabled={disabled} onClick={() => go({ page: 'reference', item })}>
            {editLabel(false, t)}
          </button>
        )
      )}
      <History
        {...ui}
        key={item.history[0].key}
        item={item}
        disabled={disabled}
        reverse={manage && !item.archived ? (event) => go({ page: 'reverse', item, event }) : undefined}
      />
    </>
  )
}
