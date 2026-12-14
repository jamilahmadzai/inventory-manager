import type { Supabase } from './supabase.ts'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import {
  canAmend,
  InventoryError,
  isRejectedChange,
  type Adjustment,
  type Change,
  type StockItem,
  type Member,
  type Movement,
  type Product,
} from '../src/inventory.ts'
import { hash } from './auth.ts'
import {
  adjustmentSchema,
  changeSchema,
  changeStock,
  photoBytes,
  referenceSchema,
  updateReference,
} from './products.ts'

const movement = `jsonb_strip_nulls(jsonb_build_object(
      'key',m.request_id,'reverses',m.reverses,'at',floor(extract(epoch from m.recorded)*1000),
      'actor',a.name,'kind',m.kind,'delta',m.delta,'balance',m.balance,'cents',m.cents,
      'totalCents',m.total_cents,'oldPrice',m.old_price,'reason',m.reason))`

// Keep older clients on the full ledger until their next reload. The mobile app
// needs one confirmed balance and exact Paris-day totals, not every past receipt.
export async function snapshot(
  c: PoolClient,
  since = '-1',
  compact: boolean,
  role: Member['role'],
): Promise<Product[]> {
  const reports = compact && role === 'admin'
  const projection = compact
    ? `
    CROSS JOIN LATERAL (
      SELECT m.seq, jsonb_build_array(${movement}) AS history
      FROM movements m JOIN members a ON a.id=m.member_id
      WHERE m.product_id=p.id ORDER BY m.seq DESC LIMIT 1
    ) latest`
    : `
    CROSS JOIN LATERAL (
      SELECT max(m.seq) AS seq, jsonb_agg(${movement} ORDER BY m.seq DESC) AS history
      FROM movements m JOIN members a ON a.id=m.member_id WHERE m.product_id=p.id
    ) latest`
  const dailySales = reports
    ? `
    CROSS JOIN LATERAL (
      SELECT coalesce(jsonb_agg(d ORDER BY d.day), '[]') AS days FROM (
        SELECT (s.recorded AT TIME ZONE 'Europe/Paris')::date AS day, count(*) AS sales,
          sum(-s.delta)::text AS units, sum(s.total_cents)::text AS cents
        FROM movements s WHERE s.product_id=p.id AND s.kind='sell'
        AND NOT EXISTS (SELECT FROM movements r WHERE r.reverses=s.request_id)
        GROUP BY 1
      ) d
    ) report`
    : ''
  const { rows } = await c.query(
    `
    SELECT p.id,p.details,p.count,p.cents,(p.photo IS NOT NULL OR p.photo_digest IS NOT NULL) AS image,
      latest.history ${reports ? ',report.days' : ''}
    FROM products p ${projection} ${dailySales}
    WHERE p.changed_revision > $1 ORDER BY p.changed_revision DESC, latest.seq DESC`,
    [since],
  )
  return rows.map((p) => ({
    ...p.details,
    id: p.id,
    count: Number(p.count),
    cents: Number(p.cents),
    history: p.history,
    // Earlier mobile builds expect an array on every compact product.
    salesDays: compact ? (p.days ?? []) : undefined,
    photo: p.image ? '/api/photo/' + p.id + '?v=' + (p.details.referenceVersion ?? 0) : undefined,
  }))
}

// Inclusive request IDs allow direct jumps between an original and its reversal.
// The extra row is the next page's cursor. New writes never shift an older page.
export async function historyPage(c: PoolClient, product: string, from: string | null) {
  const id = z.uuid().parse(product)
  const cursor = z.uuid().nullable().parse(from)
  const { rows } = await c.query(
    `
    SELECT ${movement} AS event,
      (SELECT request_id FROM movements WHERE reverses=m.request_id) AS reversed_by
    FROM movements m JOIN members a ON a.id=m.member_id
    WHERE m.product_id=$1
      ${cursor ? 'AND m.seq <= (SELECT seq FROM movements WHERE product_id=$1 AND request_id=$2)' : ''}
    ORDER BY m.seq DESC LIMIT 51`,
    cursor ? [id, cursor] : [id],
  )
  if (!rows.length) throw new InventoryError('invalid')
  return {
    history: rows
      .slice(0, 50)
      .map((r) => (r.reversed_by ? { ...r.event, reversedBy: r.reversed_by } : r.event)),
    next: rows[50]?.event.key,
  }
}

const commandSchema = z.union([changeSchema, adjustmentSchema])
const keyOnly = z.strictObject({ key: z.uuid() })
type Command = z.infer<typeof commandSchema>
function authorize(user: Member, command: Command) {
  if ('kind' in command && !canAmend(user.role)) throw new InventoryError('forbidden')
}

// Called under the same advisory lock as stock writes. Preparing never changes a count.
export async function prepare(c: PoolClient, user: Member, body: unknown) {
  const command = commandSchema.parse(body)
  authorize(user, command)
  const used = await c.query(
    `WITH expired AS (DELETE FROM pending_changes WHERE created_at < now() - interval '24 hours')
     SELECT 1 FROM movements WHERE request_id=$1`,
    [command.key],
  )
  if (used.rowCount) throw new InventoryError('changed')
  await c.query('INSERT INTO pending_changes(request_id,member_id,command) VALUES($1,$2,$3)', [
    command.key,
    user.id,
    command,
  ])
  return { key: command.key }
}

async function recorded(c: PoolClient, user: Member, key: string) {
  return (
    await c.query(
      `SELECT jsonb_build_object('id',product_id,'key',request_id,'kind',kind,'reverses',reverses,
        'delta',delta,'balance',balance,'totalCents',total_cents) AS receipt
       FROM movements WHERE request_id=$1 AND member_id=$2`,
      [key, user.id],
    )
  ).rows[0]?.receipt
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
  const receipt = await recorded(c, user, key)
  if (receipt) return { state: 'saved', ...receipt }
  if (cancel) await discard(c, key)
  const command = await pending(c, key)
  if (!command) return { state: 'unsaved' }
  // Supply only a short description for review, never the staged image.
  if ('kind' in command && command.kind === 'reverse') {
    const original = (
      await c.query('SELECT delta,cents FROM movements WHERE product_id=$1 AND request_id=$2', [
        command.id,
        command.original,
      ])
    ).rows[0]
    return {
      delta: original ? Number(original.delta) : undefined,
      cents: original ? Number(original.cents) : undefined,
      state: 'pending',
      kind: command.kind,
      id: command.id,
      original: command.original,
      reason: command.reason,
    }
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
  // Claim the caller's reservation in one round trip. A replay has no reservation.
  const claim = await c.query(
    `DELETE FROM pending_changes WHERE request_id=$1 AND created_at >= now() - interval '24 hours'
     RETURNING command`,
    [key],
  )
  if (!claim.rowCount) {
    if (await recorded(c, user, key)) return
    throw new InventoryError('changed')
  }
  const command = commandSchema.parse(claim.rows[0].command)
  // A definite business rejection retires this prepared request. Network/database
  // errors roll back the entire transaction so the same ID can still be checked.
  await c.query('SAVEPOINT applying_change')
  try {
    return await recordMovement(c, user, command, cloud)
  } catch (e) {
    if (!isRejectedChange(e)) throw e
    await c.query('ROLLBACK TO SAVEPOINT applying_change')
    return e
  }
}

async function photoValues(source?: string, cloud?: Supabase) {
  const data = photoBytes(source)
  if (!data || !cloud) return [data, null, null]
  return [null, await cloud.upload(data), data.length]
}

// Ordinary sales and deliveries only need one product. Uniqueness checks also
// need the other names and codes, but never their photo grids or history.
async function products(c: PoolClient, id: string | null, catalogue = false): Promise<StockItem[]> {
  const { rows } = await c.query(
    catalogue
      ? `SELECT id,count,cents,CASE WHEN id=$1 THEN details ELSE details - 'signature' END AS details FROM products`
      : 'SELECT id,count,cents,details FROM products WHERE id=$1',
    [id],
  )
  return rows.map((p) => ({ ...p.details, id: p.id, count: Number(p.count), cents: Number(p.cents) }))
}

const bump = 'WITH change AS (UPDATE shop SET revision=revision+1 RETURNING revision)'

export async function writeStock(
  c: PoolClient,
  user: Member,
  path: string,
  body: unknown,
  cloud?: Supabase,
) {
  if (path !== '/api/reference') {
    const command = path === '/api/adjust' ? adjustmentSchema.parse(body) : changeSchema.parse(body)
    return recordMovement(c, user, command, cloud)
  }
  const edit = referenceSchema.parse(body)
  const items = await products(c, edit.id, edit.name !== undefined || !!edit.linkCode || !!edit.carton)
  const { id, photo, count, cents, ...details } = updateReference(items, edit, user.role)
  await c.query(
    `${bump} UPDATE products SET details=$1,photo=coalesce($2,photo),photo_digest=coalesce($3,photo_digest),
     photo_bytes=coalesce($4,photo_bytes),changed_revision=change.revision FROM change WHERE id=$5`,
    [details, ...(await photoValues(edit.photo?.photo, cloud)), id],
  )
}

type StockUpdate = Pick<Movement, 'balance' | 'delta' | 'cents' | 'oldPrice' | 'reason' | 'reverses'> & {
  id: string
  kind: NonNullable<Movement['kind']>
  originalCents?: number
}

async function adjustProduct(c: PoolClient, command: Adjustment): Promise<StockUpdate> {
  const { id, kind } = command
  const [item] = await products(c, id)
  if (!item || item.archived || item.count !== command.count || item.cents !== command.cents)
    throw new InventoryError('changed')
  if (kind === 'price') {
    if (command.value === item.cents) throw new InventoryError('invalid')
    return { id, kind, balance: item.count, delta: 0, cents: command.value, oldPrice: item.cents }
  }
  let balance: number, originalCents: number | undefined
  if (kind === 'reverse') {
    const {
      rows: [original],
    } = await c.query(
      `SELECT m.delta,m.cents,EXISTS(SELECT FROM movements WHERE reverses=m.request_id) AS reversed
       FROM movements m WHERE m.product_id=$1 AND m.request_id=$2 AND m.reverses IS NULL AND m.delta<>0`,
      [id, command.original],
    )
    if (!original) throw new InventoryError('invalid')
    if (original.reversed) throw new InventoryError('changed')
    balance = item.count - Number(original.delta)
    if (balance < 0) throw new InventoryError('insufficient')
    if (!Number.isSafeInteger(balance)) throw new InventoryError('invalid')
    originalCents = Number(original.cents)
  } else balance = command.value
  if (balance === item.count) throw new InventoryError('invalid')
  return {
    id,
    kind: 'correction',
    balance,
    delta: balance - item.count,
    cents: item.cents,
    reason: command.reason,
    reverses: kind === 'reverse' ? command.original : undefined,
    originalCents,
  }
}

async function receiveOrSell(c: PoolClient, command: Change, cloud?: Supabase): Promise<StockUpdate> {
  const { target } = command
  const items =
    'create' in target
      ? await products(c, null, true)
      : await products(c, target.id, !!target.linkCarton)
  const { product, delta } = changeStock(items, command)
  const { id, count: balance, cents } = product
  if ('create' in target) {
    const { photo, cents: price, ...details } = target.create
    await c.query(
      `${bump} INSERT INTO products(id,details,count,cents,photo,photo_digest,photo_bytes,changed_revision)
       SELECT $1,$2,$3,$4,$5,$6,$7,revision FROM change`,
      [id, details, balance, price, ...(await photoValues(photo, cloud))],
    )
  } else if (target.linkCarton) {
    await c.query('UPDATE products SET details=details || $1::jsonb WHERE id=$2', [
      { carton: product.carton, referenceVersion: product.referenceVersion },
      id,
    ])
  }
  return { id, kind: command.mode, balance, cents, delta }
}

// Both direct writes and prepared commits reach this point once, inside the same transaction.
async function recordMovement(c: PoolClient, user: Member, command: Command, cloud?: Supabase) {
  authorize(user, command)
  const fingerprint = hash(JSON.stringify([user.id, command]))
  const replay = await c.query('SELECT fingerprint FROM movements WHERE request_id=$1', [command.key])
  if (replay.rowCount) {
    if (replay.rows[0].fingerprint !== fingerprint) throw new InventoryError('changed')
    return
  }
  const entry =
    'kind' in command ? await adjustProduct(c, command) : await receiveOrSell(c, command, cloud)
  const { id, kind, balance, cents, delta } = entry
  if (!('target' in command && 'create' in command.target)) {
    await c.query(
      `${bump} UPDATE products SET count=$1,cents=$2,changed_revision=change.revision
       FROM change WHERE id=$3`,
      [balance, cents, id],
    )
  }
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
      entry.originalCents ?? cents,
      entry.oldPrice,
      entry.reason,
      entry.reverses,
    ],
  )
}
