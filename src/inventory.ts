import { signatureLength } from './limits.ts'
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

export function money(cents: number | bigint, language: Language) {
  const formatter = new Intl.NumberFormat(language === 'fr' ? 'fr-FR' : 'en-IE', {
    style: 'currency',
    currency: 'EUR',
  })
  if (typeof cents === 'number') return formatter.format(cents / 100)
  // Aggregate values can exceed the safe integer range even for valid stock records.
  return formatter
    .formatToParts(cents / 100n)
    .map((part) => (part.type === 'fraction' ? String(cents % 100n).padStart(2, '0') : part.value))
    .join('')
}

export function normalized(name: string) {
  return name.trim().replace(/\s+/gu, ' ').normalize('NFC').toLowerCase()
}

export function cleanCategory(value: string) {
  return value.trim().replace(/\s+/gu, ' ').normalize('NFC')
}

export type Details = {
  category?: string
  name: string
  cents: number
  code?: string
  photo?: string
  signature?: number[]
  labelName?: string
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
  reversedBy?: string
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
  salesDays?: { day: string; sales: number; units: string; cents: string }[]
  referenceVersion?: number
  archived?: boolean
  sharedCodes?: string[]
}
export type ReferenceChange = {
  id: string
  version: number
  photo?: { photo: string; signature: number[] }
  labelName?: string | null
  name?: string
  category?: string | null
  archived?: boolean
  linkCode?: string | null
  carton?: Details['carton'] | null
  unblockCode?: string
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

const rejections = ['changed', 'invalid', 'duplicate', 'insufficient', 'forbidden'] as const
const errorCodes = [...rejections, 'offline', 'locked', 'login', 'reference', 'storage'] as const
export type ErrorCode = (typeof errorCodes)[number]

export class InventoryError extends Error {
  readonly code: ErrorCode
  constructor(code: ErrorCode) {
    super(code)
    this.code = code
  }
}

// Only these business failures can retire a request without checking the ledger.
export function isRejectedChange(
  error: unknown,
): error is InventoryError & { code: (typeof rejections)[number] } {
  return error instanceof InventoryError && rejections.some((code) => code === error.code)
}

export function errorCode(error: unknown): ErrorCode {
  return error instanceof InventoryError ? error.code : 'offline'
}

export function responseError(value: unknown) {
  return new InventoryError(errorCodes.find((code) => code === value) ?? 'offline')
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

export function searchName(name: string) {
  return normalized(name).normalize('NFD').replace(/\p{M}/gu, '')
}

export function productNames(item: Details) {
  return item.labelName ? [item.name, item.labelName] : [item.name]
}

export function searchProducts(items: Product[], query: string) {
  const text = query.trim()
  if (!text) return items
  const name = searchName(text)
  const exact = findCode(items, text)
  return items.filter(
    (p) =>
      p === exact ||
      (name && productNames(p).some((value) => searchName(value).includes(name))) ||
      p.code?.includes(text) ||
      p.carton?.code.includes(text),
  )
}

// A similar name is a prompt for the person receiving stock, never an automatic match.
export function similarNames(items: Product[], name: string) {
  const fold = (s: string) => searchName(s).replace(/[^\p{L}\p{N}]+/gu, '')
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
export function updateReference(
  items: Product[],
  change: ReferenceChange,
  role: Role = 'staff',
): Product[] {
  const product = items.find((p) => p.id === change.id)
  if (!product || (product.referenceVersion ?? 0) !== change.version) throw new InventoryError('changed')
  const { name, category, linkCode, carton, markShared, unblockCode, archived, photo } = change
  const privileged =
    (change.labelName !== undefined && !photo) ||
    category !== undefined ||
    name !== undefined ||
    carton !== undefined ||
    archived !== undefined ||
    unblockCode !== undefined ||
    (linkCode !== undefined && (product.code || linkCode === null))
  if (privileged && !canAmend(role)) throw new InventoryError('forbidden')
  const edit =
    change.labelName !== undefined ||
    category !== undefined ||
    name !== undefined ||
    carton !== undefined ||
    linkCode !== undefined ||
    markShared ||
    unblockCode ||
    photo
  const updated = { ...product, referenceVersion: change.version + 1 }
  if (archived !== undefined) {
    if (edit || archived === !!product.archived) throw new InventoryError('invalid')
    updated.archived = archived
  } else {
    if (product.archived) throw new InventoryError('changed')
    if (!edit) throw new InventoryError('invalid')
    if (name !== undefined) {
      if (!name.trim()) throw new InventoryError('invalid')
      updated.name = name.trim()
    }
    if (category === null) delete updated.category
    else if (category !== undefined) updated.category = category
    if (unblockCode) {
      const key = codeKey(unblockCode)
      if (!product.sharedCodes?.includes(key!)) throw new InventoryError('changed')
      updated.sharedCodes = product.sharedCodes.filter((c) => c !== key)
    }
    if (markShared) {
      if (!product.code || linkCode !== undefined) throw new InventoryError('invalid')
      updated.sharedCodes = [...(updated.sharedCodes ?? []), codeKey(product.code)!]
      delete updated.code
    } else if (linkCode === null) delete updated.code
    else if (linkCode !== undefined) {
      if (!linkCode.trim()) throw new InventoryError('invalid')
      updated.code = linkCode.trim()
    }
    if (carton === null) delete updated.carton
    else if (carton) {
      if (
        (!updated.code && !product.carton) ||
        !carton.code.trim() ||
        !Number.isSafeInteger(carton.units) ||
        carton.units < 2
      )
        throw new InventoryError('invalid')
      updated.carton = { ...carton, code: carton.code.trim() }
    }
    if (photo) {
      if (!photo.photo || photo.signature.length !== signatureLength) throw new InventoryError('invalid')
      updated.photo = photo.photo
      updated.signature = photo.signature
    }
    if (photo || change.labelName !== undefined) {
      if (change.labelName && !updated.signature) throw new InventoryError('invalid')
      if (change.labelName) updated.labelName = change.labelName
      else delete updated.labelName
    }
    const others = items.filter((p) => p.id !== product.id)
    if (
      (name !== undefined &&
        updated.name !== product.name &&
        others.some((p) => searchName(p.name) === searchName(updated.name))) ||
      (updated.carton && codeKey(updated.carton.code) === codeKey(updated.code))
    )
      throw new InventoryError('duplicate')
    for (const code of [updated.code, updated.carton?.code]) {
      if (code && (findCode(others, code) || isShared(others, code) || isShared([updated], code)))
        throw new InventoryError('duplicate')
    }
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
          existing.category === target.create.category &&
          existing.cents === target.create.cents &&
          existing.code === target.create.code &&
          existing.photo === target.create.photo &&
          existing.labelName === target.create.labelName &&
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
      items.some((p) => searchName(p.name) === searchName(d.name)) ||
      (d.code && (findCode(items, d.code) || isShared(items, d.code))) ||
      (d.carton && (findCode(items, d.carton.code) || isShared(items, d.carton.code)))
    )
      throw new InventoryError('duplicate')
    product = { ...d, id: key, count: 0, history: [] }
  } else {
    const current = items.find((p) => p.id === target.id)
    if (
      !current ||
      current.archived ||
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
  const event = {
    key,
    at,
    kind: mode,
    delta,
    balance,
    cents: product.cents,
    totalCents: quantity * product.cents,
  }
  const updated = { ...product, count: balance, history: [event, ...product.history] }
  return [updated, ...items.filter((p) => p.id !== product.id)]
}
