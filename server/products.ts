import { z } from 'zod'
import { limits, signatureLength } from '../src/limits.ts'
import {
  canAmend,
  cleanText,
  codeKey,
  findCode,
  findName,
  InventoryError,
  isShared,
  type Change,
  type ReferenceChange,
  type Role,
  type StockItem,
} from '../src/inventory.ts'

export function photoBytes(url?: string) {
  return url ? Buffer.from(url.split(',')[1], 'base64') : null
}

const category = z.string().transform(cleanText).pipe(z.string().min(1).max(limits.category))
const code = z.string().trim().min(1).max(limits.code)
const count = z.int().nonnegative()
const cents = z.int().positive()
const carton = z.strictObject({ code, units: z.int().min(2) })
const jpeg = z
  .string()
  .max(1200000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/)
  .refine((url) => {
    if (!url.startsWith('data:image/jpeg;base64,')) return false
    const data = photoBytes(url)!
    return data.length > 4 && data.at(-2) === 0xff && data.at(-1) === 0xd9
  })
const grid = z.array(z.int().min(0).max(255)).length(signatureLength)
const labelName = z
  .string()
  .trim()
  .min(1)
  .max(limits.productName)
  .regex(/^[^\p{C}]+$/u)
export const storedDetails = z.strictObject({
  name: z.string().min(1).max(limits.productName),
  code: code.optional(),
  category: category.optional(),
  carton: carton.optional(),
  signature: grid.optional(),
  labelName: labelName.optional(),
  referenceVersion: z.int().nonnegative().optional(),
  archived: z.boolean().optional(),
  sharedCodes: z.array(code).optional(),
})

// Field order is part of the fingerprint for retrying existing requests.
const productName = z.string().trim().min(1).max(limits.productName)
const details = z
  .strictObject({
    name: productName,
    category: category.optional(),
    cents,
    code: code.optional(),
    photo: jpeg.optional(),
    signature: grid.optional(),
    labelName: labelName.optional(),
    carton: carton.optional(),
  })
  .refine((d) => Boolean(d.photo) === Boolean(d.signature) && (!d.labelName || !!d.photo))
export const changeSchema = z.strictObject({
  key: z.uuid(),
  mode: z.enum(['receive', 'sell']),
  quantity: z.int().positive(),
  cases: z.int().positive().optional(),
  target: z.union([
    z.strictObject({ create: details }),
    z.strictObject({
      id: z.uuid(),
      expectedCount: count,
      cents,
      referenceVersion: count.optional(),
      linkCarton: carton.optional(),
    }),
  ]),
})
export const referenceSchema = z.strictObject({
  id: z.uuid(),
  version: count,
  linkCode: code.nullable().optional(),
  labelName: labelName.nullable().optional(),
  category: category.nullable().optional(),
  name: productName.optional(),
  carton: carton.nullable().optional(),
  archived: z.boolean().optional(),
  unblockCode: code.optional(),
  markShared: z.boolean().optional(),
  photo: z.strictObject({ photo: jpeg, signature: grid }).optional(),
})
const base = { key: z.uuid(), id: z.uuid(), count, cents }
const reasonText = z.string().trim().min(1).max(limits.reason)
export const adjustmentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('price'), value: cents }),
  z.strictObject({
    ...base,
    kind: z.literal('correction'),
    value: count,
    reason: reasonText,
  }),
  z.strictObject({ ...base, kind: z.literal('reverse'), original: z.uuid(), reason: reasonText }),
])

// Inputs have passed the request schemas. Check them against the locked catalogue.
function checkCodes(others: StockItem[], product: StockItem) {
  for (const code of [product.code, product.carton?.code]) {
    if (code && (findCode(others, code) || isShared(others, code) || isShared([product], code)))
      throw new InventoryError('duplicate')
  }
}

export function updateReference(items: StockItem[], change: ReferenceChange, role: Role): StockItem {
  const product = items.find((p) => p.id === change.id)
  if (!product || (product.referenceVersion ?? 0) !== change.version) throw new InventoryError('changed')
  const { name, category, linkCode, carton, markShared, unblockCode, archived, photo, labelName } =
    change
  const managerEdit =
    category !== undefined || name !== undefined || carton !== undefined || unblockCode !== undefined
  const privileged =
    managerEdit ||
    archived !== undefined ||
    (labelName !== undefined && !photo) ||
    (linkCode !== undefined && (product.code || linkCode === null))
  if (privileged && !canAmend(role)) throw new InventoryError('forbidden')

  const updated = { ...product, referenceVersion: change.version + 1 }
  const edit = managerEdit || labelName !== undefined || linkCode !== undefined || markShared || photo
  if (archived !== undefined) {
    if (edit || archived === !!product.archived) throw new InventoryError('invalid')
    return { ...updated, archived }
  }
  if (product.archived) throw new InventoryError('changed')
  if (!edit) throw new InventoryError('invalid')

  if (name !== undefined) updated.name = name
  if (category === null) delete updated.category
  else if (category !== undefined) updated.category = category
  if (unblockCode) {
    const key = codeKey(unblockCode)!
    if (!product.sharedCodes?.includes(key)) throw new InventoryError('changed')
    updated.sharedCodes = product.sharedCodes.filter((c) => c !== key)
  }
  if (markShared) {
    if (!product.code || linkCode !== undefined) throw new InventoryError('invalid')
    updated.sharedCodes = [...(updated.sharedCodes ?? []), codeKey(product.code)!]
    delete updated.code
  } else if (linkCode === null) delete updated.code
  else if (linkCode !== undefined) updated.code = linkCode
  if (carton === null) delete updated.carton
  else if (carton) {
    if (!updated.code && !product.carton) throw new InventoryError('invalid')
    updated.carton = carton
  }
  if (photo) {
    updated.photo = photo.photo
    updated.signature = photo.signature
  }
  if (photo || labelName !== undefined) {
    if (labelName && !updated.signature) throw new InventoryError('invalid')
    if (labelName) updated.labelName = labelName
    else delete updated.labelName
  }
  const others = items.filter((p) => p.id !== product.id)
  if (updated.name !== product.name && findName(others, updated.name))
    throw new InventoryError('duplicate')
  if (updated.carton && codeKey(updated.carton.code) === codeKey(updated.code))
    throw new InventoryError('duplicate')
  checkCodes(others, updated)
  return updated
}

// The ledger owns retries and history. Calculate only the affected item's new balance.
export function changeStock(items: StockItem[], change: Change) {
  const { key, mode, quantity, target, cases } = change
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new InventoryError('invalid')
  let product: StockItem
  if ('create' in target) {
    const { name, code, carton } = target.create
    if (mode !== 'receive' || (carton && (!code || codeKey(carton.code) === codeKey(code))))
      throw new InventoryError('invalid')
    if (findName(items, name)) throw new InventoryError('duplicate')
    product = { ...target.create, id: key, count: 0 }
    checkCodes(items, product)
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
      if (mode !== 'receive' || current.carton || !current.code) throw new InventoryError('invalid')
      const { code } = target.linkCarton
      if (findCode(items, code) || isShared(items, code)) throw new InventoryError('duplicate')
      product = {
        ...current,
        carton: target.linkCarton,
        referenceVersion: (current.referenceVersion ?? 0) + 1,
      }
    }
  }
  if (
    cases !== undefined &&
    (mode !== 'receive' || !product.carton || cases * product.carton.units !== quantity)
  )
    throw new InventoryError('invalid')
  const delta = mode === 'sell' ? -quantity : quantity
  const count = product.count + delta
  if (count < 0) throw new InventoryError('insufficient')
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(quantity * product.cents))
    throw new InventoryError('invalid')
  return { product: { ...product, count }, delta }
}
