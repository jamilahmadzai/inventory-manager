import type { Supabase } from './supabase.ts'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import {
  apply,
  canAmend,
  cleanCategory,
  InventoryError,
  updateReference,
  type Member,
  type Product,
} from '../src/inventory.ts'
import { hash } from './auth.ts'

export const category = z.string().transform(cleanCategory).pipe(z.string().min(1).max(48))
export const code = z.string().trim().min(1).max(1024)
const count = z.int().nonnegative()
const cents = z.int().positive()
export const carton = z.strictObject({ code, units: z.int().min(2) })
const jpeg = z
  .string()
  .max(1200000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/)
  .refine((url) => {
    if (!url.startsWith('data:image/jpeg;base64,')) return false
    const data = bytes(url)!
    return data.length > 4 && data.at(-2) === 0xff && data.at(-1) === 0xd9
  })
export const grid = z.array(z.int().min(0).max(255)).length(300)
const details = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    category: category.optional(),
    cents,
    code: code.optional(),
    photo: jpeg.optional(),
    signature: grid.optional(),
    carton: carton.optional(),
  })
  .refine((d) => Boolean(d.photo) === Boolean(d.signature))
const change = z.strictObject({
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
const reference = z.strictObject({
  id: z.uuid(),
  version: count,
  linkCode: code.nullable().optional(),
  category: category.nullable().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  carton: carton.nullable().optional(),
  archived: z.boolean().optional(),
  unblockCode: code.optional(),
  markShared: z.boolean().optional(),
  photo: z.strictObject({ photo: jpeg, signature: grid }).optional(),
})
const base = { key: z.uuid(), id: z.uuid(), count, cents }
const reasonText = z.string().trim().min(1).max(240)
const adjust = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('price'), value: cents }),
  z.strictObject({
    ...base,
    kind: z.literal('correction'),
    value: count,
    reason: reasonText,
  }),
  z.strictObject({ ...base, kind: z.literal('reverse'), original: z.uuid(), reason: reasonText }),
])

export async function snapshot(c: PoolClient, since = '-1'): Promise<Product[]> {
  const { rows } = await c.query(
    `
    SELECT p.id,p.details,p.count,p.cents,(p.photo IS NOT NULL OR p.photo_digest IS NOT NULL) AS image,
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'key',m.request_id,'reverses',m.reverses,'at',floor(extract(epoch from m.recorded)*1000),
      'actor',a.name,'kind',m.kind,'delta',m.delta,'balance',m.balance,'cents',m.cents,
      'totalCents',m.total_cents,'oldPrice',m.old_price,'reason',m.reason)) ORDER BY m.seq DESC) AS history
    FROM products p JOIN movements m ON p.id=m.product_id JOIN members a ON a.id=m.member_id
    WHERE p.changed_revision > $1
    GROUP BY p.id ORDER BY p.changed_revision DESC, max(m.seq) DESC`,
    [since],
  )
  return rows.map((p) => ({
    ...p.details,
    id: p.id,
    count: Number(p.count),
    cents: Number(p.cents),
    history: p.history,
    photo: p.image ? '/api/photo/' + p.id + '?v=' + (p.details.referenceVersion ?? 0) : undefined,
  }))
}

function bytes(url?: string) {
  return url ? Buffer.from(url.split(',')[1], 'base64') : null
}

const commandSchema = z.union([change, adjust])
const keyOnly = z.strictObject({ key: z.uuid() })
type Command = z.infer<typeof commandSchema>
function authorize(user: Member, command: Command) {
  if ('kind' in command && !canAmend(user.role)) throw new InventoryError('forbidden')
}

// Called under the same advisory lock as stock writes. Preparing never changes a count.
export async function prepare(c: PoolClient, user: Member, body: unknown) {
  const command = commandSchema.parse(body)
  authorize(user, command)
  await c.query("DELETE FROM pending_changes WHERE created_at < now() - interval '24 hours'")
  if ((await c.query('SELECT 1 FROM movements WHERE request_id=$1', [command.key])).rowCount)
    throw new InventoryError('changed')
  await c.query('INSERT INTO pending_changes(request_id,member_id,command) VALUES($1,$2,$3)', [
    command.key,
    user.id,
    command,
  ])
  return { key: command.key }
}

async function recorded(c: PoolClient, user: Member, key: string) {
  return (await c.query('SELECT 1 FROM movements WHERE request_id=$1 AND member_id=$2', [key, user.id]))
    .rowCount
}
async function pending(c: PoolClient, key: string) {
  const row = (
    await c.query(
      "SELECT command FROM pending_changes WHERE request_id=$1 AND created_at >= now() - interval '24 hours'",
      [key],
    )
  ).rows[0]
  return row ? commandSchema.parse(row.command) : undefined
}
async function discard(c: PoolClient, key: string) {
  await c.query('DELETE FROM pending_changes WHERE request_id=$1', [key])
}
export async function recovery(c: PoolClient, user: Member, body: unknown) {
  const { key, cancel } = keyOnly.extend({ cancel: z.boolean().optional() }).parse(body)
  if (await recorded(c, user, key)) return { state: 'saved' }
  if (cancel) await discard(c, key)
  const command = await pending(c, key)
  if (!command) return { state: 'unsaved' }
  // Supply only a short description for review, never the staged image.
  if ('kind' in command && command.kind === 'reverse')
    return {
      state: 'pending',
      kind: command.kind,
      id: command.id,
      original: command.original,
      reason: command.reason,
    }
  if ('kind' in command)
    return {
      state: 'pending',
      kind: command.kind,
      id: command.id,
      value: command.value,
      count: command.count,
    }
  const target = command.target
  const product =
    'create' in target
      ? { name: target.create.name, cents: target.create.cents }
      : { id: target.id, cents: target.cents }
  return { state: 'pending', kind: command.mode, quantity: command.quantity, ...product }
}
export async function commit(c: PoolClient, user: Member, body: unknown, cloud?: Supabase) {
  const { key } = keyOnly.parse(body)
  if (await recorded(c, user, key)) return
  const command = await pending(c, key)
  if (!command) throw new InventoryError('changed')
  await discard(c, key)
  // A definite business rejection retires this prepared request. Network/database
  // errors roll back the entire transaction so the same ID can still be checked.
  await c.query('SAVEPOINT applying_change')
  try {
    await writeStock(c, user, 'kind' in command ? '/api/adjust' : '/api/stock', command, cloud)
  } catch (e) {
    if (!(e instanceof InventoryError)) throw e
    await c.query('ROLLBACK TO SAVEPOINT applying_change')
    return e.message
  }
}

export async function writeStock(
  c: PoolClient,
  user: Member,
  path: string,
  body: unknown,
  cloud?: Supabase,
) {
  async function photoValues(source?: string) {
    const data = bytes(source)
    if (!data || !cloud) return [data, null, null]
    return [null, await cloud.upload(data), data.length]
  }
  const items = await snapshot(c)
  let changedId: string
  if (path === '/api/reference') {
    const edit = reference.parse(body)
    changedId = edit.id
    const product = updateReference(items, edit, user.role).find((p) => p.id === edit.id)!
    const { id, photo, history, count, cents, ...rest } = product
    await c.query(
      'UPDATE products SET details=$1,photo=coalesce($2,photo),photo_digest=coalesce($3,photo_digest),photo_bytes=coalesce($4,photo_bytes) WHERE id=$5',
      [rest, ...(await photoValues(edit.photo?.photo)), id],
    )
  } else {
    const command = path === '/api/adjust' ? adjust.parse(body) : change.parse(body)
    authorize(user, command)
    const fingerprint = hash(JSON.stringify([user.id, command]))
    const replay = await c.query('SELECT fingerprint FROM movements WHERE request_id=$1', [command.key])
    if (replay.rowCount) {
      if (replay.rows[0].fingerprint !== fingerprint) throw new InventoryError('changed')
      return
    }
    let id: string, balance: number, price: number, delta: number, kind: string
    let reason: string | undefined,
      oldPrice: number | undefined,
      reverses: string | undefined,
      originalCents: number | undefined
    if ('kind' in command) {
      const current = items.find((p) => p.id === command.id)
      if (
        !current ||
        current.archived ||
        current.count !== command.count ||
        current.cents !== command.cents
      )
        throw new InventoryError('changed')
      id = current.id
      price = current.cents
      balance = current.count
      if (command.kind === 'price') {
        kind = 'price'
        price = command.value
        oldPrice = current.cents
      } else {
        kind = 'correction'
        reason = command.reason
        if (command.kind === 'reverse') {
          const original = current.history.find((m) => m.key === command.original)
          if (!original || original.reverses || !original.delta) throw new InventoryError('invalid')
          if (current.history.some((m) => m.reverses === original.key))
            throw new InventoryError('changed')
          balance = current.count - original.delta
          if (balance < 0) throw new InventoryError('insufficient')
          if (!Number.isSafeInteger(balance)) throw new InventoryError('invalid')
          reverses = original.key
          originalCents = original.cents
        } else balance = command.value
      }
      delta = balance - current.count
      if (price === current.cents && delta === 0) throw new InventoryError('invalid')
    } else {
      const product = apply(items, command, Date.now())[0]
      id = product.id
      kind = command.mode
      balance = product.count
      price = product.cents
      delta = product.history[0].delta
      if ('create' in command.target) {
        const { photo, cents, ...rest } = command.target.create
        await c.query(
          'INSERT INTO products(id,details,count,cents,photo,photo_digest,photo_bytes) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [id, rest, balance, cents, ...(await photoValues(photo))],
        )
      } else if (command.target.linkCarton) {
        await c.query('UPDATE products SET details=details || $1::jsonb WHERE id=$2', [
          { carton: product.carton, referenceVersion: product.referenceVersion },
          id,
        ])
      }
    }
    if (!('target' in command && 'create' in command.target)) {
      await c.query('UPDATE products SET count=$1,cents=$2 WHERE id=$3', [balance, price, id])
    }
    changedId = id
    await c.query(
      `INSERT INTO movements(request_id,fingerprint,product_id,member_id,kind,delta,balance,cents,old_price,reason,reverses)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        command.key,
        fingerprint,
        id,
        user.id,
        kind,
        delta,
        balance,
        originalCents ?? price,
        oldPrice,
        reason,
        reverses,
      ],
    )
  }
  await c.query(
    `WITH change AS (UPDATE shop SET revision=revision+1 RETURNING revision)
    UPDATE products SET changed_revision=change.revision FROM change WHERE id=$1`,
    [changedId],
  )
}
