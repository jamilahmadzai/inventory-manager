import { limits } from '../src/limits.ts'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { unseal, type Manifest } from '../src/archive.ts'
import { codeKey, normalized } from '../src/inventory.ts'
import { password, passwordHash } from './auth.ts'
import { migrate, pool, transaction } from './database.ts'
import { catalog } from './backup.ts'
import { code, carton, category, grid, labelName } from './stock.ts'

const detail = z.strictObject({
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
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Inconsistent backup')
}

// The file is untrusted even after authenticated decryption. Replay the ledger
// before importing and let constraints validate IDs, links and movement kinds.
function validate(data: Manifest) {
  check(data.members.filter((m) => m.role === 'admin' && m.active).length === 1)
  const balances = new Map<string, number>(),
    prices = new Map<string, number>()
  for (const m of data.movements) {
    const before = balances.get(m.product_id) ?? 0
    const delta = Number(m.delta),
      balance = Number(m.balance),
      price = Number(m.cents)
    check(Number.isSafeInteger(delta) && Number.isSafeInteger(balance) && balance === before + delta)
    check(Number.isSafeInteger(price) && price > 0)
    const prior = prices.get(m.product_id)
    if (prior === undefined) check(m.kind === 'receive' && m.product_id === m.request_id)
    else if (m.kind === 'price') check(Number(m.old_price) === prior)
    else if (!m.reverses) check(price === prior)
    if (!m.reverses) prices.set(m.product_id, price)
    balances.set(m.product_id, balance)
  }
  const names = new Set<string>(),
    codes = new Set<string>()
  for (const p of data.products) {
    const d = detail.parse(p.details)
    check(!names.has(normalized(d.name)))
    names.add(normalized(d.name))
    for (const value of [d.code, d.carton?.code, ...(d.sharedCodes ?? [])]) {
      if (!value) continue
      const key = codeKey(value)!
      check(!codes.has(key))
      codes.add(key)
    }
    check(!!p.digest === !!d.signature && (!d.labelName || !!d.signature))
    check(balances.get(p.id) === Number(p.count) && prices.get(p.id) === Number(p.cents))
  }
}

export async function restoreCopy(
  file: Uint8Array<ArrayBuffer>,
  phrase: string,
  newPassword: string,
  connect = pool,
) {
  if (process.env.NODE_ENV === 'production') throw Error('This command runs locally only')
  const { data, photos } = await unseal(file, phrase)
  validate(data)
  check(phrase !== newPassword)
  const adminHash = await passwordHash(password.parse(newPassword))
  const name = 'restored_' + randomUUID().replaceAll('-', '')
  const main = connect()
  try {
    await main.query('CREATE DATABASE ' + name)
    const db = connect(name)
    try {
      await migrate(db)
      await transaction(db, async (c) => {
        for (const m of data.members) {
          const admin = m.role === 'admin'
          await c.query(
            'INSERT INTO members(id,name,role,active,password_hash) VALUES($1,$2,$3,$4,$5)',
            [m.id, m.name, m.role, admin, admin ? adminHash : await passwordHash(randomUUID())],
          )
        }
        const owner = data.members.find((m) => m.role === 'admin')!
        await c.query("SELECT set_config('inventory.actor',$1,true)", [owner.id])
        await c.query('UPDATE shop SET name=$1,revision=$2', [data.shop.name, data.shop.revision])
        for (const p of data.products) {
          const image = p.digest ? photos.get(p.digest) : null
          if (p.digest)
            check(
              image &&
                image[0] === 255 &&
                image[1] === 216 &&
                image.at(-2) === 255 &&
                image.at(-1) === 217,
            )
          await c.query(
            'INSERT INTO products(id,details,count,cents,photo,changed_revision) VALUES($1,$2,$3,$4,$5,$6)',
            [p.id, p.details, p.count, p.cents, image, data.shop.revision],
          )
        }
        for (const m of data.movements) {
          await c.query(
            `INSERT INTO movements(request_id,fingerprint,product_id,member_id,recorded,kind,delta,balance,cents,old_price,reason,reverses)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [
              m.request_id,
              m.fingerprint,
              m.product_id,
              m.member_id,
              m.recorded,
              m.kind,
              m.delta,
              m.balance,
              m.cents,
              m.old_price,
              m.reason,
              m.reverses,
            ],
          )
        }
        const { created, ...expected } = data
        expected.members = expected.members.map((m) => ({ ...m, active: m.role === 'admin' }))
        check(isDeepStrictEqual(await catalog(c), expected))
      })
    } catch (error) {
      await db.end()
      // Only the fresh, randomly named database created above can be removed.
      await main.query('DROP DATABASE ' + name)
      throw error
    }
    await db.end()
    return {
      name,
      products: data.products.length,
      movements: data.movements.length,
      photos: data.products.filter((p) => p.digest).length,
    }
  } finally {
    await main.end()
  }
}
