import { canAmend, type Mode, type Product, type Movement, type Role } from './inventory.ts'
import type { Selection, Text } from './shared.tsx'
import type { BulkMode } from './Amend.tsx'
import { roleLabel } from './Team.tsx'
import { reverseLabel } from './History.tsx'

export type Screen =
  | { page: 'home' }
  | { page: 'team' }
  | { page: 'amend'; item: Product; bulk?: BulkMode }
  | { page: 'reverse'; item: Product; event: Movement }
  | { page: 'details'; item: Product; updated?: boolean; reversed?: boolean }
  | { page: 'reference'; item: Product }
  | { page: 'identify'; mode: Mode; previousCode?: string; initialQuery?: string }
  | { page: 'entry'; mode: Mode; selection: Selection; fromDetails?: boolean }

export type Navigate = (next: Screen) => void

export function editLabel(manage: boolean, t: Text) {
  return manage ? t('Modifier le produit', 'Edit product') : t('Photo et code', 'Photo and code')
}

export function bulkLabel(mode: BulkMode, t: Text) {
  return mode === 'add' ? t('Ajout en lot', 'Bulk add') : t('Retrait en lot', 'Bulk remove')
}

export function screenTitle(screen: Screen, role: Role, t: Text): string {
  switch (screen.page) {
    case 'reverse':
      return reverseLabel(screen.event, t)
    case 'home':
      return t('Inventaire', 'Inventory')
    case 'team':
      return roleLabel(role, t)
    case 'amend':
      return screen.bulk ? bulkLabel(screen.bulk, t) : t('Prix et stock', 'Price and stock')
    case 'reference':
      return editLabel(canAmend(role), t)
    case 'details':
      return t('Produit', 'Product')
    case 'identify':
    case 'entry':
      return screen.mode === 'sell' ? t('Vendre', 'Sell') : t('Ajouter', 'Add')
  }
}
