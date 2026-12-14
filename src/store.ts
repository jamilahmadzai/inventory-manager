import {
  InventoryError,
  responseError,
  type Product,
  type Movement,
  type Member,
  type Language,
} from './inventory.ts'

export type Snapshot = { user: Member; name: string; revision: string; items?: Product[] }

// Reading preferences is optional. Saving a stock request ID is mandatory.
export function readLanguage(): Language {
  try {
    return localStorage.getItem('inventory-language') === 'en' ? 'en' : 'fr'
  } catch {
    return 'fr'
  }
}
export function saveLanguage(lang: Language) {
  try {
    localStorage.setItem('inventory-language', lang)
  } catch {
    // The current tab can still switch languages if storage is blocked.
  }
}

// A second tab can sign into another account. Ignore late replies from an old session.
let expectedMember: string | undefined
let sessionVersion = 0
export function bindAccount(member?: Member) {
  expectedMember = member?.id
  sessionVersion++
}

export async function api<T = unknown>(path: string, body?: unknown, revision?: string): Promise<T> {
  const version = sessionVersion
  let response: Response
  try {
    const headers = new Headers()
    headers.set('X-Inventory-View', 'compact')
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
  if (version !== sessionVersion) throw new InventoryError('login')
  if (response.status === 401 && !['login', 'password', 'setup'].includes(path)) {
    window.dispatchEvent(new Event('session-expired'))
    throw new InventoryError('login')
  }
  const data = await response.json().catch(() => {
    throw new InventoryError('offline')
  })
  if (version !== sessionVersion) throw new InventoryError('login')
  if (response.status >= 500 || !data || typeof data !== 'object') throw new InventoryError('offline')
  if (!response.ok) throw responseError(data.error)
  return data
}

export async function signOut() {
  await api('logout', {})
  window.dispatchEvent(new Event('signed-out'))
}

export function validMovement(m: Movement) {
  return (
    typeof m?.key === 'string' &&
    Number.isSafeInteger(m.at) &&
    Number.isSafeInteger(m.delta) &&
    Number.isSafeInteger(m.balance) &&
    Number.isSafeInteger(m.cents) &&
    (m.reversedBy === undefined || typeof m.reversedBy === 'string')
  )
}

function validProduct(p: Product) {
  return (
    typeof p?.id === 'string' &&
    typeof p.name === 'string' &&
    (p.labelName === undefined || typeof p.labelName === 'string') &&
    (p.category === undefined || typeof p.category === 'string') &&
    (p.code === undefined || typeof p.code === 'string') &&
    (p.signature === undefined || Array.isArray(p.signature)) &&
    Number.isSafeInteger(p.count) &&
    p.count >= 0 &&
    Number.isSafeInteger(p.cents) &&
    p.cents > 0 &&
    Array.isArray(p.history) &&
    p.history.length > 0 &&
    p.history[0]?.balance === p.count &&
    p.history.every(validMovement) &&
    Array.isArray(p.salesDays) &&
    p.salesDays.every(
      (d) =>
        typeof d?.day === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(d.day) &&
        Number.isFinite(Date.parse(d.day)) &&
        Number.isSafeInteger(d.sales) &&
        d.sales > 0 &&
        typeof d.units === 'string' &&
        /^\d+$/.test(d.units) &&
        typeof d.cents === 'string' &&
        /^\d+$/.test(d.cents),
    )
  )
}

// Merge against the exact snapshot used for this request, even if a concurrent
// read finishes first. Never replace confirmed stock with an incomplete response.
export async function sync(base?: Snapshot, path = 'inventory', body?: unknown): Promise<Snapshot> {
  const { updates, ...data } = await api<Snapshot & { updates?: Product[] }>(
    path,
    body,
    base?.items ? base.revision : undefined,
  )
  if (
    !data.user?.id ||
    data.user.id !== expectedMember ||
    typeof data.user.name !== 'string' ||
    !['admin', 'manager', 'staff'].includes(data.user.role) ||
    typeof data.name !== 'string' ||
    typeof data.revision !== 'string' ||
    !/^\d{1,19}$/.test(data.revision)
  )
    throw new InventoryError('offline')
  if (updates === undefined && data.items === undefined) {
    if (path === 'inventory' && base?.items && data.revision === base.revision) return data
    throw new InventoryError('offline')
  }
  const rows = updates ?? data.items
  if (
    !Array.isArray(rows) ||
    !rows.every(validProduct) ||
    new Set(rows.map((p) => p.id)).size !== rows.length
  )
    throw new InventoryError('offline')
  if (updates === undefined) return data
  if (!base?.items || data.items !== undefined) throw new InventoryError('offline')
  const changed = new Set(updates.map((item) => item.id))
  return { ...data, items: [...updates, ...base.items.filter((item) => !changed.has(item.id))] }
}
