import { InventoryError, type Product, type Member } from './inventory.ts'

export type Snapshot = { user: Member; name: string; revision: string; items?: Product[] }

// A second tab can sign into another account. Never submit the first tab's form as that person.
let expectedMember: string | undefined
export function bindAccount(member?: Member) {
  expectedMember = member?.id
}

export async function api<T = unknown>(path: string, body?: unknown, revision?: string): Promise<T> {
  let response: Response
  try {
    const headers = new Headers()
    if (revision) headers.set('X-Inventory-Revision', revision)
    if (expectedMember) headers.set('X-Expected-Member', expectedMember)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    response = await fetch('/api/' + path, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      method: body === undefined ? 'GET' : 'POST',
      body: JSON.stringify(body),
    })
  } catch {
    throw new InventoryError('offline')
  }
  if (response.status === 401 && !['login', 'password', 'setup'].includes(path)) {
    window.dispatchEvent(new Event('signed-out'))
    throw new InventoryError('login')
  }
  const data = await response.json().catch(() => {
    throw new InventoryError('offline')
  })
  if (response.status >= 500 || !data) throw new InventoryError('offline')
  if (!response.ok) throw new InventoryError(data.error ?? 'offline')
  return data
}

export async function signOut() {
  await api('logout', {})
  window.dispatchEvent(new Event('signed-out'))
}

// Merge against the exact snapshot used for this request, even if a concurrent
// read finishes first. The caller ignores responses older than its current view.
export async function sync(
  base: Snapshot | undefined,
  path = 'inventory',
  body?: unknown,
): Promise<Snapshot> {
  const { updates, ...data } = await api<Snapshot & { updates?: Product[] }>(
    path,
    body,
    base?.items ? base.revision : undefined,
  )
  if (!updates) return data
  if (!base?.items) throw new InventoryError('offline')
  const changed = new Set(updates.map((item) => item.id))
  return { ...data, items: [...updates, ...base.items.filter((item) => !changed.has(item.id))] }
}
