import { api } from './store.ts'
import { InventoryError, type Change, type Adjustment, type Movement } from './inventory.ts'

// Only opaque IDs survive a reload. Each tab can have a distinct request.
function prefix(user: string) {
  return 'inventory-pending:' + user + ':'
}
function remember(user: string, key: string) {
  const id = prefix(user) + key
  localStorage.setItem(id, '1')
  if (localStorage.getItem(id) !== '1') throw Error('storage')
}
export function forget(user: string, key: string) {
  try {
    localStorage.removeItem(prefix(user) + key)
  } catch {
    // A leftover ID is safe to check again. Never repeat a confirmed write.
  }
}
export function unfinished(user: string) {
  const start = prefix(user)
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(start))
      .map((key) => key.slice(start.length))
      .find((key) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key))
  } catch {
    return null // Storage unavailable. Do not start a second request.
  }
}
export type Receipt = Pick<Movement, 'delta' | 'balance' | 'totalCents'> & {
  id: string
  key: string
  kind: NonNullable<Movement['kind']>
  reverses?: string | null
}

// Do not attempt a commit until its recovery ID is safely stored in this browser.
export async function prepareChange(user: string, change: Change | Adjustment) {
  const { key } = change
  // A prepared upload has no effect on stock. Discard it if its reply is lost.
  try {
    const prepared = await api<{ key: string }>('prepare', change)
    if (prepared.key !== key) throw new InventoryError('offline')
    remember(user, key)
  } catch (e) {
    if (!(e instanceof InventoryError) || e.code === 'offline') {
      await api('recovery', { key, cancel: true }).catch(() => undefined)
    }
    throw e instanceof InventoryError ? e : new InventoryError('storage')
  }
}
