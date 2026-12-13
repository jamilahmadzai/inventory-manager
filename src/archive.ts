import { limits } from './limits.ts'
// The same binary format is read by the phone and the isolated Node restore tool.
// V1: magic, salt, nonce, AES-GCM ciphertext including the authentication tag.
// Plaintext: catalog byte length, UTF-8 catalog, then separate JPEGs in product order.
import type { Member, Product } from './inventory.ts'

export type Catalog = {
  shop: { name: string; revision: string }
  members: (Member & { active: boolean })[]
  products: {
    id: string
    details: Omit<Product, 'id' | 'history' | 'salesDays' | 'count' | 'cents' | 'photo'>
    count: string
    cents: string
    digest: string | null
    size: number
  }[]
  movements: {
    request_id: string
    fingerprint: string
    product_id: string
    member_id: string
    recorded: string
    kind: string
    delta: string
    balance: string
    cents: string
    old_price: string | null
    reason: string | null
    reverses: string | null
    total_cents: string | null
  }[]
}
export type Manifest = Catalog & { created: string }
type Bytes = Uint8Array<ArrayBuffer>
const utf8 = new TextEncoder()
const magic = utf8.encode('IMBK0001')
export const maxBytes = 64 * 1024 * 1024
const headerLength = magic.length + 16 + 12
export async function digest(data: Bytes) {
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('')
}
async function keyFor(phrase: string, header: Bytes) {
  if (phrase.trim().length < limits.passphrase.min || phrase.length > limits.passphrase.max)
    throw Error('phrase')
  const key = await crypto.subtle.importKey('raw', utf8.encode(phrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: header.subarray(8, 24) },
    key,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
function params(header: Bytes) {
  return { name: 'AES-GCM', iv: header.subarray(24), additionalData: header }
}
export async function seal(
  data: Manifest,
  phrase: string,
  readPhoto: (id: string) => Promise<Bytes>,
  previous?: Map<string, Bytes>,
  progress?: (done: number, total: number) => void,
) {
  const json = utf8.encode(JSON.stringify(data))
  const size = 4 + json.length + data.products.reduce((n, p) => n + p.size, 0)
  if (size + headerLength + 16 > maxBytes) throw Error('limit')
  const plain = new Uint8Array(size)
  new DataView(plain.buffer).setUint32(0, json.length)
  plain.set(json, 4)
  const total = data.products.filter((p) => p.digest).length
  let done = 0
  progress?.(done, total)
  let offset = 4 + json.length
  for (const product of data.products) {
    if (!product.digest) continue
    const image = previous?.get(product.digest) ?? (await readPhoto(product.id))
    if (image.length !== product.size || (await digest(image)) !== product.digest) throw Error('photo')
    plain.set(image, offset)
    offset += image.length
    progress?.(++done, total)
  }
  const header = crypto.getRandomValues(new Uint8Array(headerLength))
  header.set(magic)
  const encrypted = await crypto.subtle.encrypt(params(header), await keyFor(phrase, header), plain)
  // This digest covers the exact export timestamp, catalog and each photo hash.
  return {
    blob: new Blob([header, encrypted], { type: 'application/octet-stream' }),
    digest: await digest(json),
  }
}

export async function unseal(file: Bytes, phrase: string) {
  if (file.length > maxBytes) throw Error('limit')
  if (file.length < headerLength + 20 || !magic.every((b, i) => file[i] === b)) throw Error('invalid')
  const header = file.subarray(0, headerLength)
  const raw = await crypto.subtle.decrypt(
    params(header),
    await keyFor(phrase, header),
    file.subarray(headerLength),
  )
  const size = new DataView(raw).getUint32(0)
  if (!size || size > raw.byteLength - 4) throw Error('invalid')
  const json = new Uint8Array(raw, 4, size)
  const data: Manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  if (
    !Array.isArray(data?.products) ||
    !Array.isArray(data.members) ||
    !Array.isArray(data.movements) ||
    !Number.isFinite(Date.parse(data.created)) ||
    typeof data.shop?.name !== 'string'
  )
    throw Error('invalid')
  let offset = 4 + size
  const photos = new Map<string, Bytes>()
  for (const p of data.products) {
    if (!Number.isSafeInteger(p.size) || p.size < 0 || p.size > 900000) throw Error('photo')
    if (p.digest === null && p.size === 0) continue
    if (p.size > raw.byteLength - offset) throw Error('photo')
    const image = new Uint8Array(raw, offset, p.size)
    if (!p.digest || !p.size || (await digest(image)) !== p.digest) throw Error('photo')
    photos.set(p.digest, image)
    offset += p.size
  }
  if (offset !== raw.byteLength) throw Error('invalid')
  return { data, photos, digest: await digest(json) }
}
