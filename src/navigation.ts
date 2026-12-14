import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { canAmend, type Mode, type Product, type Movement, type Role } from './inventory.ts'
import type { Text } from './ui.tsx'
import type { Input } from './photos/camera.ts'

export type BulkMode = 'add' | 'remove'
export type StockNotice = Pick<Movement, 'delta' | 'balance' | 'totalCents'> & { name: string }

export type Selection = {
  name?: string
  quantity?: string
  item?: Product
  input?: Input
  carton?: boolean
  scannedCode?: string
}

type Screen =
  | { page: 'home'; notice?: StockNotice }
  | { page: 'team' }
  | { page: 'amend'; item: Product; bulk?: BulkMode }
  | { page: 'reverse'; item: Product; event: Movement }
  | { page: 'details'; item: Product; updated?: boolean; reversed?: boolean }
  | { page: 'reference'; item: Product }
  | { page: 'identify'; mode: Mode; previousCode?: string; initialQuery?: string; notice?: StockNotice }
  | { page: 'entry'; mode: Mode; selection: Selection; fromDetails?: boolean }

export type Navigate = (next: Screen) => void

export function roleLabel(role: Role, t: Text) {
  return {
    admin: t('Administrateur', 'Admin'),
    manager: t('Responsable', 'Manager'),
    staff: t('Employé', 'Staff'),
  }[role]
}

export function reverseLabel(m: Movement, t: Text) {
  if (m.kind === 'sell') return t('Annuler la vente', 'Reverse sale')
  if (m.kind === 'receive') return t('Annuler la réception', 'Reverse delivery')
  return t('Annuler la correction', 'Reverse correction')
}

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

function hasDraft() {
  if (document.querySelector('[data-dirty="true"]')) return true
  return Array.from(document.querySelectorAll<HTMLInputElement>('.team form input')).some((field) =>
    field.type === 'radio' || field.type === 'checkbox'
      ? field.checked !== field.defaultChecked
      : field.value !== field.defaultValue,
  )
}

export function useNavigation(t: Text, saving: boolean, recovering: boolean) {
  const [screen, setScreen] = useState<Screen>({ page: 'home' })
  const listScroll = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  // Browser Back otherwise applies the details page's scroll after our list renders.
  useLayoutEffect(() => {
    const previous = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => {
      history.scrollRestoration = previous
    }
  }, [])
  useLayoutEffect(() => {
    window.scrollTo(0, screen.page === 'home' ? listScroll.current : 0)
    if (!document.activeElement?.matches('input[autofocus], .receipt input'))
      heading.current?.focus({ preventScroll: true })
  }, [screen.page])
  function go(next: Screen, resetScroll = false) {
    if (resetScroll) listScroll.current = 0
    else if (screen.page === 'home') listScroll.current = window.scrollY
    setScreen(next)
  }
  function canLeave() {
    return (
      !saving &&
      (!hasDraft() ||
        window.confirm(t('Abandonner les modifications non enregistrées ?', 'Discard unsaved changes?')))
    )
  }
  function back() {
    if (!canLeave()) return false
    if (screen.page === 'reference' || screen.page === 'amend' || screen.page === 'reverse')
      go({ page: 'details', item: screen.item })
    else if (screen.page === 'entry' && screen.fromDetails && screen.selection.item)
      go({ page: 'details', item: screen.selection.item })
    else {
      go({ page: 'home' })
      return true
    }
    return false
  }
  // One same-document history entry handles phone Back without storing private form data.
  useEffect(() => {
    if (screen.page === 'home' || recovering) {
      // Reuse the entry on the next visit. An automatic history.back() here can cancel a reload.
      if (!history.state?.inventoryPage) return
      const skipEntry = () => {
        if (!history.state?.inventoryPage) history.back()
      }
      window.addEventListener('popstate', skipEntry, { once: true })
      return () => window.removeEventListener('popstate', skipEntry)
    }
    function arm() {
      if (!history.state?.inventoryPage) history.pushState({ inventoryPage: true }, '')
    }
    arm()
    function pop() {
      if (!history.state?.inventoryPage) {
        if (!back()) arm()
      }
    }
    function unload(event: BeforeUnloadEvent) {
      if (hasDraft() || saving) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('beforeunload', unload)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('beforeunload', unload)
    }
  }, [screen, saving, t, recovering])
  return { screen, go, canLeave, back, heading }
}
