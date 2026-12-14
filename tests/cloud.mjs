// Run with npm run test:cloud. Uses a disposable local cluster and simulated Auth and Storage.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { Pool } from 'pg'
import { api } from '../server/api.ts'
import { restoreCopy } from '../server/restore.ts'
import { seal, unseal } from '../src/archive.ts'
import { transaction } from '../server/transaction.ts'
import { currentInventory, onRequest } from '../functions/_middleware.ts'
import { supabase } from '../server/supabase.ts'
import { checkDaily } from './daily.mjs'

const origin = 'https://inventory.example'
const env = { APP_ORIGIN: origin }
const get = (url) => onRequest({ request: new Request(origin + url), env })
for (const path of [
  '/api/inventory',
  '/api/history/' + randomUUID(),
  '/manifest.webmanifest',
  '/api/backup',
  '/api/team',
  '/api/photo/' + randomUUID(),
])
  assert.equal((await get(path)).status, 401)
assert.deepEqual(await (await get('/api/session')).json(), { setup: false })
assert.equal(
  (
    await onRequest({
      env,
      request: new Request(origin + '/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
      }),
    })
  ).status,
  403,
)

mkdirSync('.cache', { recursive: true })
const host = mkdtempSync(resolve('.cache/pg-'))
const cluster = host + '/db'
const connect = (database = 'postgres') => new Pool({ database, host, port: 55474, user: 'tester' })
const db = connect()
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'pipe' })
run(
  'initdb',
  '-D',
  cluster,
  '--no-locale',
  '--encoding=UTF8',
  '-U',
  'tester',
  '--auth-local=trust',
  '--auth-host=reject',
)
run(
  'pg_ctl',
  '-D',
  cluster,
  'start',
  '-w',
  '-l',
  host + '/postgres.log',
  '-o',
  `-c listen_addresses='' -p 55474 -k "${host}"`,
)
const realFetch = globalThis.fetch
try {
  const owner = randomUUID()
  const pass = randomUUID()
  const files = new Map()
  let uploadFailure
  const logins = new Map([['owner@example.invalid', { id: owner, password: pass }]])
  await db.query(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
    CREATE TABLE storage.buckets(id text,public boolean);
    INSERT INTO storage.buckets VALUES('inventory',false);
    INSERT INTO auth.users VALUES('${owner}','owner@example.invalid',now(),null);`)
  await db.query(run(process.execPath, 'server/cloud-setup.mjs').toString())
  const cloud = supabase('https://mock.supabase.co', 'sb_secret_' + randomUUID())
  globalThis.fetch = async (target, init) => {
    const url = new URL(target)
    assert.equal(url.host, 'mock.supabase.co')
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const file = url.pathname.split('/').pop()
      if (init.method === 'POST' && uploadFailure) return new Response(null, { status: uploadFailure })
      if (init.method === 'POST') files.set(file, init.body)
      return new Response(files.get(file))
    }
    const { email, password } = JSON.parse(init.body)
    if (url.pathname === '/auth/v1/admin/users') {
      const id = randomUUID()
      await db.query('INSERT INTO auth.users VALUES($1,$2,now(),null)', [id, email])
      logins.set(email, { password, id })
      return Response.json({ id })
    }
    assert.equal(url.pathname, '/auth/v1/token')
    const user = logins.get(email)
    return user?.password === password
      ? Response.json({ user: { id: user.id } })
      : Response.json({}, { status: 400 })
  }
  const ask = (path, token, body) =>
    transaction(db, (c) =>
      api(c, {
        url: new URL('/api/' + path, origin),
        post: body !== undefined,
        token,
        body,
        cloud,
        compact: true,
      }),
    )
  await assert.rejects(ask('setup', '', { name: 'admin', password: pass }), /forbidden/)
  await assert.rejects(ask('login', '', { name: 'admin', password: randomUUID() }), /login/)
  const admin = (await ask('login', '', { name: 'admin', password: pass })).cookie
  assert.deepEqual((await ask('inventory', admin)).data.items, [])
  const staff = { name: 'staff', password: randomUUID() }
  const addStaff = { ...staff, action: 'add', role: 'staff' }
  assert.equal((await ask('team', '', addStaff)).status, 401)
  await assert.rejects(ask('login', '', staff), /login/)
  const team = (await ask('team', admin, addStaff)).data
  const firstLogin = (await ask('login', '', staff)).cookie
  assert.equal((await ask('inventory', firstLogin)).data.user.role, 'staff')
  await assert.rejects(ask('team', firstLogin, { ...addStaff, name: 'other' }), /forbidden/)
  await ask('logout', firstLogin, {})
  const token = (await ask('login', '', staff)).cookie
  const before = (await ask('inventory', token)).data
  const latest = () => currentInventory(db, token, before.user.id, before.revision)
  const { items, ...status } = before
  assert.deepEqual(await (await latest()).json(), status)
  assert.equal((await currentInventory(db, token, randomUUID(), before.revision)).status, 401)
  await assert.rejects(ask('backup', token), /forbidden/)
  const key = randomUUID()
  const raw = Buffer.from([255, 216, 255, 1, 2, 3, 255, 217])
  await ask('prepare', token, {
    key,
    mode: 'receive',
    quantity: 10,
    target: {
      create: {
        name: 'Soap',
        cents: 250,
        photo: 'data:image/jpeg;base64,' + raw.toString('base64'),
        signature: Array(300).fill(100),
      },
    },
  })
  // A transient upload failure must leave the same request available for explicit retry.
  for (const [status, reason] of [
    [503, 'offline'],
    [429, 'locked'],
  ]) {
    uploadFailure = status
    await assert.rejects(ask('commit', token, { key }), { message: reason })
    assert.equal((await ask('recovery', token, { key })).data.state, 'pending')
    assert.deepEqual((await ask('inventory', token)).data.items, [])
  }
  uploadFailure = undefined
  const [item] = (await ask('commit', token, { key })).data.items
  const replay = await ask('commit', token, { key })
  assert.deepEqual(replay.data.items, [item])
  assert.equal(item.count, 10)
  assert.equal(await latest(), undefined)
  assert.equal(files.size, 1)
  assert.deepEqual((await ask('photo/' + item.id, admin)).image, raw)
  assert.equal((await ask('backup', admin, { action: 'create' })).data.products[0].size, raw.length)
  const sale = randomUUID()
  await ask('stock', token, {
    mode: 'sell',
    quantity: 1,
    key: sale,
    target: { id: item.id, cents: 250, expectedCount: 10 },
  })
  await db.query("UPDATE movements SET recorded='2026-03-29T22:00:00Z' WHERE request_id=$1", [sale])
  const product = (await ask('inventory', admin)).data.items[0]
  assert.equal(product.count, 9)
  assert.equal(product.history.length, 1)
  assert.deepEqual(product.salesDays, [{ day: '2026-03-30', sales: 1, units: '1', cents: '250' }])
  assert.deepEqual((await ask('inventory', token)).data.items[0].salesDays, [])
  const history = 'history/' + item.id
  assert.equal((await ask(history, token)).data.history.length, 2)
  await assert.rejects(ask(history + '?from=' + randomUUID(), token), /invalid/)
  await assert.rejects(ask('reference', token, { id: item.id, version: 0, archived: true }), /forbidden/)
  await assert.rejects(
    ask('reference', token, { id: item.id, version: 0, category: 'Care' }),
    /forbidden/,
  )
  await ask('reference', admin, {
    id: item.id,
    version: 0,
    name: 'Soap 250 g',
    linkCode: 'SOAP',
    category: 'Personal care',
  })
  await ask('reference', admin, { id: item.id, version: 1, archived: true })
  const archived = (await ask('inventory', token)).data.items[0]
  assert.equal(archived.archived, true)
  assert.equal(archived.name, 'Soap 250 g')
  assert.equal(archived.category, 'Personal care')
  assert.equal(archived.count, 9)
  assert.deepEqual((await ask('photo/' + item.id, admin)).image, raw)
  await ask('reference', admin, { id: item.id, version: 2, archived: false })
  await ask('adjust', admin, {
    kind: 'reverse',
    original: sale,
    id: item.id,
    key: randomUUID(),
    reason: 'Correction',
    count: 9,
    cents: 250,
  })
  assert.deepEqual((await ask('inventory', admin)).data.items[0].salesDays, [])
  assert.equal(
    (await ask(history + '?from=' + sale, token)).data.history[0].reversedBy,
    (await ask(history, token)).data.history[0].key,
  )
  // Rehearse a hosted export and isolated local recovery in this disposable cluster.
  const snapshot = (await ask('backup', admin, { action: 'create' })).data
  const phrase = randomUUID()
  const archive = await seal(
    snapshot,
    phrase,
    async (id) => new Uint8Array((await ask('photo/' + id, admin)).image),
  )
  const bytes = new Uint8Array(await archive.blob.arrayBuffer())
  const opened = await unseal(bytes, phrase)
  assert.equal(opened.digest, archive.digest)
  assert.equal((await ask('backup', admin)).data.due, true)
  const verify = async () =>
    (await ask('backup', admin, { action: 'verify', digest: opened.digest })).data
  const verified = await verify()
  assert.equal(verified.due, false)
  assert.equal(verified.pending, null)
  await db.query("UPDATE backup_exports SET created_at=now()-interval '25 hours' WHERE digest=$1", [
    opened.digest,
  ])
  assert.equal((await verify()).due, true)
  const recovered = await restoreCopy(bytes, phrase, randomUUID(), connect)
  const copy = connect(recovered.name)
  try {
    assert.equal(recovered.movements, 3)
    const product = (await copy.query('SELECT count,photo,details FROM products')).rows[0]
    assert.equal(product.count, '10')
    assert.deepEqual(product.photo, raw)
    assert.equal(product.details.category, 'Personal care')
    assert.equal((await copy.query('SELECT role FROM members WHERE active')).rows[0].role, 'admin')
    assert.equal((await copy.query('SELECT FROM members WHERE active')).rowCount, 1)
    assert.equal((await copy.query('SELECT FROM sessions')).rowCount, 0)
    assert.equal((await copy.query('SELECT FROM movements WHERE reverses=$1', [sale])).rowCount, 1)
  } finally {
    await copy.end()
  }
  await checkDaily({ db, connect, ask, admin, token, raw, host })
  assert.equal((await ask('inventory', token)).data.items[0].count, 10)
  await ask('team', admin, {
    action: 'active',
    id: team.find((m) => m.role === 'staff').id,
    active: false,
  })
  await assert.rejects(ask('login', '', staff), /login/)
  assert.equal((await latest()).status, 401)
  assert.equal((await ask('photo/' + item.id, token)).status, 401)
  assert.equal((await ask(history, token)).status, 401)
  console.log(
    'Passed hosted access, installer, membership, photo, backup, isolated restore, receipt, sale and revocation checks with simulated providers.',
  )
} finally {
  globalThis.fetch = realFetch
  await db.end()
  run('pg_ctl', '-D', cluster, 'stop', '-m', 'fast', '-w')
  rmSync(host, { recursive: true })
}
