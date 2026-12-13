import { limits } from '../src/limits.ts'
import type { Supabase } from './supabase.ts'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import type { Member } from '../src/inventory.ts'
import { InventoryError } from '../src/inventory.ts'

export const password = z
  .string()
  .min(limits.password.min)
  .max(limits.password.max)
  .refine((p) => p.trim().length >= limits.password.min)
const loginName = z
  .string()
  .trim()
  .min(limits.username.min)
  .max(limits.username.max)
  .regex(/^[\p{L}\p{N}_. -]+$/u)
  .transform((n) => n.normalize('NFC').toLowerCase())
const credentials = z.strictObject({ name: loginName, password })
const role = z.enum(['manager', 'staff'])
const adminAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), ...credentials.shape, role }),
  z.strictObject({ action: z.literal('role'), id: z.uuid(), role }),
  z.strictObject({ action: z.literal('active'), id: z.uuid(), active: z.boolean() }),
  z.strictObject({ action: z.literal('reset'), id: z.uuid(), password }),
  z.strictObject({ action: z.literal('signout'), id: z.uuid() }),
])
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')

export async function passwordHash(secret: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + '.' + ((await promisify(scrypt)(secret, salt, 64)) as Buffer).toString('hex')
}
async function matches(secret: string, stored: string) {
  const [salt, digest] = stored.split('.')
  const computed = (await promisify(scrypt)(secret, salt, 64)) as Buffer
  return timingSafeEqual(computed, Buffer.from(digest, 'hex'))
}
export async function provisioned(c: PoolClient) {
  return (await c.query('SELECT 1 FROM members LIMIT 1')).rowCount !== 0
}
export async function login(
  c: PoolClient,
  body: unknown,
  bootstrap: boolean,
  prior: string,
  cloud?: Supabase,
) {
  const { name, password } = credentials.parse(body)
  if (bootstrap) {
    if (cloud) throw new InventoryError('forbidden')
    await c.query('LOCK TABLE members IN SHARE ROW EXCLUSIVE MODE')
    if (await provisioned(c)) throw new InventoryError('forbidden')
    await c.query("INSERT INTO members(name,password_hash,role) VALUES($1,$2,'admin')", [
      name,
      await passwordHash(password),
    ])
  }
  const user = (
    await c.query(
      cloud
        ? 'SELECT m.id,u.email FROM members m JOIN auth.users u ON u.id=m.id WHERE m.name=$1 AND m.active FOR SHARE OF m'
        : 'SELECT id,password_hash FROM members WHERE name=$1 AND active FOR SHARE',
      [name],
    )
  ).rows[0]
  if (!user) throw new InventoryError('login')
  if (cloud) await cloud.verify(user.id, user.email, password)
  else if (!(await matches(password, user.password_hash))) throw new InventoryError('login')
  const token = randomBytes(32).toString('hex')
  await c.query('DELETE FROM sessions WHERE expires<=now() OR digest=$1', [hash(prior)])
  await c.query('INSERT INTO sessions(digest,member_id) VALUES($1,$2)', [hash(token), user.id])
  return token
}

export async function session(c: PoolClient, token: string): Promise<Member | undefined> {
  if (!token) return
  return (
    await c.query(
      `SELECT m.id,m.name,m.role FROM sessions s JOIN members m ON m.id=s.member_id
    WHERE s.digest=$1 AND s.expires>now() AND m.active FOR SHARE OF m,s`,
      [hash(token)],
    )
  ).rows[0]
}

export function requireAdmin(member: Member) {
  if (member.role !== 'admin') throw new InventoryError('forbidden')
}

export async function team(c: PoolClient, member: Member, body?: unknown, cloud?: Supabase) {
  requireAdmin(member)
  if (body !== undefined) {
    const command = adminAction.parse(body)
    if (command.action === 'add') {
      if (cloud) {
        if ((await c.query('SELECT 1 FROM members WHERE name=$1', [command.name])).rowCount)
          throw new InventoryError('duplicate')
        const id = await cloud.create(command.password)
        await c.query('INSERT INTO members(id,name,role) VALUES($1,$2,$3)', [
          id,
          command.name,
          command.role,
        ])
      } else
        await c.query('INSERT INTO members(name,password_hash,role) VALUES($1,$2,$3)', [
          command.name,
          await passwordHash(command.password),
          command.role,
        ])
    } else {
      const { id, action } = command
      const found = await c.query("SELECT id FROM members WHERE id=$1 AND role<>'admin' FOR UPDATE", [
        id,
      ])
      if (!found.rowCount) throw new InventoryError('forbidden')
      if (action === 'role') await c.query('UPDATE members SET role=$1 WHERE id=$2', [command.role, id])
      if (action === 'active')
        await c.query('UPDATE members SET active=$1 WHERE id=$2', [command.active, id])
      if (action === 'reset' && cloud) await cloud.password(id, command.password)
      else if (action === 'reset')
        await c.query('UPDATE members SET password_hash=$1 WHERE id=$2', [
          await passwordHash(command.password),
          id,
        ])
      if (action !== 'role') await c.query('DELETE FROM sessions WHERE member_id=$1', [id])
    }
  }
  return (await c.query('SELECT id,name,role,active FROM members ORDER BY role,name')).rows
}

export async function changePassword(
  c: PoolClient,
  member: Member,
  body: unknown,
  token: string,
  cloud?: Supabase,
) {
  const { current, next } = z.strictObject({ current: password, next: password }).parse(body)
  if (cloud) {
    const user = (await c.query('SELECT email FROM auth.users WHERE id=$1', [member.id])).rows[0]
    await cloud.verify(member.id, user.email, current)
    await cloud.password(member.id, next)
  } else {
    const stored = (await c.query('SELECT password_hash FROM members WHERE id=$1', [member.id])).rows[0]
      .password_hash
    if (!(await matches(current, stored))) throw new InventoryError('login')
    await c.query('UPDATE members SET password_hash=$1 WHERE id=$2', [
      await passwordHash(next),
      member.id,
    ])
  }
  await c.query('DELETE FROM sessions WHERE member_id=$1 AND digest<>$2', [member.id, hash(token)])
}
