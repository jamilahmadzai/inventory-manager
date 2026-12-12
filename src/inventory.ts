export type Mode = 'receive' | 'sell'
export type Language = 'fr' | 'en'
export type Role = 'admin' | 'manager' | 'staff'

export function canAmend(role: Role) {
  return role === 'admin' || role === 'manager'
}

export function unitPrice(input: string) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input.trim())
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return cents > 0 && Number.isSafeInteger(cents) ? cents : null
}

export function whole(input: string) {
  const value = Number(input)
  return /^\d+$/.test(input.trim()) && value > 0 && Number.isSafeInteger(value) ? value : null
}

export function money(cents: number, language: Language) {
  return new Intl.NumberFormat(language === 'fr' ? 'fr-FR' : 'en-IE', {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100)
}

export function normalized(name: string) {
  return name.trim().replace(/\s+/gu, ' ').normalize('NFC').toLowerCase()
}

export type Details = {
  name: string
  cents: number
  code?: string
  photo?: string
  signature?: number[]
  carton?: { code: string; units: number }
}
export type Member = { id: string; name: string; role: Role }
export type Adjustment = { key: string; id: string; count: number; cents: number } & (
  | { kind: 'price'; value: number }
  | { kind: 'correction'; value: number; reason: string }
  | { kind: 'reverse'; original: string; reason: string }
)
export type Movement = {
  kind?: Mode | 'price' | 'correction'
  reverses?: string
  actor?: string
  totalCents?: number
  oldPrice?: number
  reason?: string
  key: string
  at: number
  delta: number
  balance: number
  cents: number
}
export type Product = Details & {
  id: string
  count: number
  history: Movement[]
  referenceVersion?: number
  sharedCodes?: string[]
}
export type ReferenceChange = {
  id: string
  version: number
  photo?: { photo: string; signature: number[] }
  linkCode?: string
  markShared?: boolean
}
export type Change = {
  key: string
  mode: Mode
  quantity: number
  cases?: number
  target:
    | {
        id: string
        expectedCount: number
        cents: number
        referenceVersion?: number
        linkCarton?: Details['carton']
      }
    | { create: Details }
}

export class InventoryError extends Error {
  constructor(
    publicCode:
      | 'reference'
      | 'storage'
      | 'changed'
      | 'duplicate'
      | 'invalid'
      | 'insufficient'
      | 'forbidden'
      | 'offline'
      | 'login'
      | 'locked',
  ) {
    super(publicCode)
  }
}

// The printed 12-digit UPC-A and its 13-digit EAN scan denote the same item.
export function codeKey(code?: string) {
  if (!code || !/^\d{12}$/.test(code)) return code
  const checksum = Array.from(code).reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 1 : 3), 0)
  return checksum % 10 === 0 ? '0' + code : code
}

export function isShared(items: Product[], code: string) {
  // A plain website homepage cannot distinguish pack sizes. Never follow QR links.
  if (/^(?:https?:\/\/|www\.)[^/?#]+\/?$/i.test(code)) return true
  return items.some((p) => p.sharedCodes?.includes(codeKey(code)!))
}

export function findCode(items: Product[], code: string) {
  return code
    ? items.find((p) => codeKey(p.code) === codeKey(code) || codeKey(p.carton?.code) === codeKey(code))
    : undefined
}

// A similar name is a prompt for the person receiving stock, never an automatic match.
export function similarNames(items: Product[], name: string) {
  const fold = (s: string) =>
    normalized(s)
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, '')
  const query = fold(name)
  if (query.length < 3) return []
  return items
    .filter((p) => {
      const candidate = fold(p.name)
      return candidate.length >= 3 && (candidate.includes(query) || query.includes(candidate))
    })
    .slice(0, 3)
}

// A reference edit never writes a stock balance or creates a movement.
export function updateReference(items: Product[], change: ReferenceChange): Product[] {
  const product = items.find((p) => p.id === change.id)
  if (!product || (product.referenceVersion ?? 0) !== change.version) throw new InventoryError('changed')
  const code = change.linkCode?.trim()
  if (code && (product.code || findCode(items, code) || isShared(items, code)))
    throw new InventoryError('duplicate')
  if (!code && !change.photo && !change.markShared) throw new InventoryError('invalid')
  if (change.markShared && !product.code) throw new InventoryError('invalid')
  if (change.photo && (!change.photo.photo || change.photo.signature.length !== 300))
    throw new InventoryError('invalid')
  const updated = { ...product, referenceVersion: change.version + 1 }
  if (change.markShared && product.code) {
    updated.sharedCodes = [...(product.sharedCodes ?? []), codeKey(product.code)!]
    delete updated.code
  }
  if (code) updated.code = code
  if (change.photo) {
    updated.photo = change.photo.photo
    updated.signature = change.photo.signature
  }
  return items.map((p) => (p.id === product.id ? updated : p))
}

// The server applies this rule to a locked database snapshot.
export function apply(items: Product[], change: Change, at: number): Product[] {
  const { key, mode, quantity, target } = change
  if (
    !key ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    (mode !== 'receive' && mode !== 'sell')
  )
    throw new InventoryError('invalid')
  const delta = mode === 'sell' ? -quantity : quantity
  const existing = items.find((p) => p.history.some((m) => m.key === key))
  if (existing) {
    const event = existing.history.find((m) => m.key === key)!
    const same =
      'create' in target
        ? existing.id === key &&
          existing.name === target.create.name &&
          existing.cents === target.create.cents &&
          existing.code === target.create.code &&
          existing.photo === target.create.photo &&
          existing.carton?.code === target.create.carton?.code &&
          existing.carton?.units === target.create.carton?.units
        : existing.id === target.id &&
          event.cents === target.cents &&
          event.balance - delta === target.expectedCount &&
          key !== existing.id
    if (!same || event.delta !== delta) throw new InventoryError('changed')
    return items
  }

  let product: Product
  if ('create' in target) {
    const d = target.create
    if (
      mode !== 'receive' ||
      !d.name.trim() ||
      !Number.isSafeInteger(d.cents) ||
      d.cents <= 0 ||
      (d.carton &&
        (!d.code ||
          !d.carton.code ||
          codeKey(d.carton.code) === codeKey(d.code) ||
          !Number.isSafeInteger(d.carton.units) ||
          d.carton.units < 2))
    )
      throw new InventoryError('invalid')
    if (
      items.some((p) => normalized(p.name) === normalized(d.name)) ||
      (d.code && (findCode(items, d.code) || isShared(items, d.code))) ||
      (d.carton && (findCode(items, d.carton.code) || isShared(items, d.carton.code)))
    )
      throw new InventoryError('duplicate')
    product = { ...d, id: key, count: 0, history: [] }
  } else {
    const current = items.find((p) => p.id === target.id)
    if (
      !current ||
      current.count !== target.expectedCount ||
      current.cents !== target.cents ||
      (current.referenceVersion ?? 0) !== (target.referenceVersion ?? 0)
    )
      throw new InventoryError('changed')
    product = current
    if (target.linkCarton) {
      const carton = target.linkCarton
      if (
        mode !== 'receive' ||
        current.carton ||
        !current.code ||
        !carton.code.trim() ||
        !Number.isSafeInteger(carton.units) ||
        carton.units < 2
      )
        throw new InventoryError('invalid')
      if (findCode(items, carton.code) || isShared(items, carton.code))
        throw new InventoryError('duplicate')
      product = { ...current, carton, referenceVersion: (current.referenceVersion ?? 0) + 1 }
    }
  }
  if (
    change.cases !== undefined &&
    (mode !== 'receive' ||
      !product.carton ||
      !Number.isSafeInteger(change.cases) ||
      change.cases < 1 ||
      change.cases * product.carton.units !== quantity)
  )
    throw new InventoryError('invalid')
  const balance = product.count + delta
  if (balance < 0) throw new InventoryError('insufficient')
  if (!Number.isSafeInteger(balance) || !Number.isSafeInteger(quantity * product.cents))
    throw new InventoryError('invalid')
  const event = { key, at, delta, balance, cents: product.cents, totalCents: quantity * product.cents }
  const updated = { ...product, count: balance, history: [event, ...product.history] }
  return [updated, ...items.filter((p) => p.id !== product.id)]
}
