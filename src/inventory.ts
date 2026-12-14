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

const euros = { style: 'currency', currency: 'EUR' } as const
const formatters = {
  fr: new Intl.NumberFormat('fr-FR', euros),
  en: new Intl.NumberFormat('en-IE', euros),
}

export function money(cents: number | bigint, language: Language) {
  const formatter = formatters[language]
  if (typeof cents === 'number') return formatter.format(cents / 100)
  // Aggregate values can exceed the safe integer range even for valid stock records.
  return formatter
    .formatToParts(cents / 100n)
    .map((part) => (part.type === 'fraction' ? String(cents % 100n).padStart(2, '0') : part.value))
    .join('')
}

export function normalized(name: string) {
  return cleanText(name).toLowerCase()
}

export function cleanText(value: string) {
  return value.trim().replace(/\s+/gu, ' ').normalize('NFC')
}

type Details = {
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
export type StockItem = Details & {
  id: string
  count: number
  referenceVersion?: number
  archived?: boolean
  sharedCodes?: string[]
}
export type Product = StockItem & {
  history: Movement[]
  salesDays?: { day: string; sales: number; units: string; cents: string }[]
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
type ErrorCode = (typeof errorCodes)[number]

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

export function isShared(items: StockItem[], code: string) {
  // A plain website homepage cannot distinguish pack sizes. Never follow QR links.
  if (/^(?:https?:\/\/|www\.)[^/?#]+\/?$/i.test(code)) return true
  const key = codeKey(code)!
  return items.some((p) => p.sharedCodes?.includes(key))
}

export function findCode<T extends StockItem>(items: T[], code: string) {
  const key = codeKey(code)
  if (!key) return
  return items.find((p) => codeKey(p.code) === key || codeKey(p.carton?.code) === key)
}

export function searchName(name: string) {
  return normalized(name).normalize('NFD').replace(/\p{M}/gu, '')
}

// Only staff-entered names must be unique. Two labels can have the same text.
export function findName<T extends StockItem>(items: T[], name: string) {
  const key = searchName(name)
  return items.find((p) => searchName(p.name) === key)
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
