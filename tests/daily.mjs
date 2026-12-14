import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { onRequest } from '../functions/_middleware.ts'
import { dailyBackup } from '../server/daily.ts'
import { restoreCopy } from '../server/restore.ts'
import { unseal } from '../src/archive.ts'

// Only the provider boundaries and clock are simulated. Exercise the installed SQL, the
// scheduled command, encrypted bytes, Pages authorization and restore against real Postgres.
export async function checkDaily({ db, connect, ask, admin, token, raw, host }) {
  await db.query(`
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA vault;
    CREATE TABLE vault.secrets(name text UNIQUE, decrypted_secret text);
    CREATE VIEW vault.decrypted_secrets AS SELECT * FROM vault.secrets;
    CREATE FUNCTION vault.create_secret(text,text) RETURNS void LANGUAGE sql AS
      'INSERT INTO vault.secrets VALUES($2,$1)';
    CREATE TABLE storage.objects(bucket_id text,name text,PRIMARY KEY(bucket_id,name));
    INSERT INTO storage.buckets VALUES('pamir-backups',false);
    CREATE SCHEMA cron;
    CREATE TABLE cron.job(jobname text PRIMARY KEY, schedule text, command text, active boolean DEFAULT true);
    CREATE FUNCTION cron.schedule(text,text,text) RETURNS void LANGUAGE sql AS
      'INSERT INTO cron.job VALUES($1,$2,$3) ON CONFLICT DO NOTHING';
    CREATE FUNCTION cron.unschedule(text) RETURNS void LANGUAGE sql AS
      'DELETE FROM cron.job WHERE jobname=$1';
    CREATE SCHEMA net;
    CREATE TABLE net.requests(url text, headers jsonb);
    CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int)
      RETURNS void LANGUAGE sql AS 'INSERT INTO net.requests VALUES($1,$2)';
    CREATE TABLE public.clock(at_time timestamptz);
    INSERT INTO public.clock VALUES('2026-03-26T21:00Z');
    CREATE FUNCTION public.test_now() RETURNS timestamptz LANGUAGE sql STABLE AS
      'SELECT at_time FROM public.clock';
  `)
  const clock = (s) => s.replaceAll('now()', 'public.test_now()')
  const install = clock(readFileSync('server/sql/daily.sql', 'utf8'))
    .replaceAll('PROJECT_REF', 'mock')
    .replace(/^CREATE EXTENSION .*$/gm, '')
  await db.query(install)
  await db.query(install)
  await db.query(
    (await db.query("SELECT command FROM cron.job WHERE jobname='pamir-first-backup'")).rows[0].command,
  )
  assert.equal((await db.query('SELECT FROM cron.job')).rowCount, 1)
  const { schedule, command } = (await db.query('SELECT * FROM cron.job')).rows[0]
  assert.equal(schedule, '0 20,21,22 * * *')
  const phrase = (await db.query('SELECT decrypted_secret FROM vault.secrets')).rows[0].decrypted_secret
  const forbidden = await db.query(`SELECT FROM pg_roles WHERE
    rolname IN ('inventory_member','anon','authenticated','service_role')
    AND has_schema_privilege(rolname,'pamir_backup','USAGE')`)
  assert.equal(forbidden.rowCount, 0)
  const next = async (when) => {
    await db.query('UPDATE public.clock SET at_time=$1', [when])
    await db.query(command)
    const { rows } = await db.query('DELETE FROM net.requests RETURNING *')
    assert.ok(rows.length <= 1)
    if (!rows.length) return
    assert.equal(rows[0].url, 'https://mock.supabase.co/functions/v1/pamir-backup')
    return rows[0].headers['X-Pamir-Run']
  }
  const settings = { origin: 'https://mock.supabase.co', key: 'sb_secret_' + randomUUID() }
  const run = async (ticket) => {
    const client = await db.connect()
    try {
      return await dailyBackup(
        { query: (sql, args) => client.query(clock(sql), args) },
        ticket,
        settings,
      )
    } finally {
      client.release()
    }
  }
  const status = async () => (await ask('backup', admin)).data.daily
  const backups = new Map()
  const original = globalThis.fetch
  let fault
  let writes = 0
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname
    assert.equal(init.headers.apikey, settings.key)
    if (path.includes('/inventory/')) {
      if (fault === 'photo') return new Response(new Uint8Array(raw.length))
      return original(url, init)
    }
    assert.ok(path.startsWith('/storage/v1/object/'))
    const name = path.split('/').pop()
    if (init.method === 'DELETE') {
      assert.equal(name, 'pamir-backups')
      const [old] = JSON.parse(init.body).prefixes
      assert.ok(backups.has(old))
      if (fault !== 'cleanup') {
        backups.delete(old)
        await db.query("DELETE FROM storage.objects WHERE bucket_id='pamir-backups' AND name=$1", [old])
      }
      return Response.json([])
    }
    assert.match(name, /^\d{4}-\d{2}-\d{2}-[0-9a-f]{64}\.imbackup$/)
    if (init.method === 'POST') {
      if (fault === 'upload') return new Response('', { status: 413 })
      assert.equal(init.body.type, 'application/octet-stream')
      assert.equal(backups.has(name), false)
      await db.query("INSERT INTO storage.objects VALUES('pamir-backups',$1)", [name])
      backups.set(name, new Uint8Array(await init.body.arrayBuffer()))
      writes++
      return Response.json({})
    }
    assert.match(path, /authenticated\/pamir-backups\//)
    const bytes = backups.get(name).slice()
    if (fault === 'corrupt') bytes[bytes.length - 1] ^= 1
    return new Response(bytes)
  }
  try {
    const first = await next('2026-03-26T21:00Z')
    assert.equal(await run(randomUUID()), false)
    assert.deepEqual((await Promise.all([run(first), run(first)])).sort(), [false, true])
    assert.equal(await run(first), false)
    assert.equal(await next('2026-03-26T22:00Z'), undefined)
    // An unrelated object in the same bucket must never count or be deleted.
    await db.query("INSERT INTO storage.objects VALUES('pamir-backups','manual.imbackup')")
    for (const day of ['03-27', '03-28', '03-29', '03-30', '03-31', '04-01']) {
      const hour = day < '03-29' ? '21' : '20'
      if (hour === '21') assert.equal(await next('2026-' + day + 'T20:00Z'), undefined)
      assert.equal(await run(await next('2026-' + day + 'T' + hour + ':00Z')), true)
    }
    assert.equal(backups.size, 7)
    const good = [...backups.keys()]
    const expired = await next('2026-04-02T20:00Z')
    await db.query("UPDATE public.clock SET at_time=at_time+interval '6 minutes'")
    assert.equal(await run(expired), false)
    assert.equal((await status()).problem, true)
    for (const [minute, reason] of [
      ['10', 'photo'],
      ['20', 'upload'],
      ['30', 'corrupt'],
    ]) {
      fault = reason
      const ticket = await next('2026-04-02T20:' + minute + 'Z')
      await assert.rejects(run(ticket))
      assert.ok(good.every((key) => backups.has(key)))
      assert.equal(backups.size, 7)
      assert.equal((await status()).copies.length, 7)
    }
    fault = 'cleanup'
    await assert.rejects(run(await next('2026-04-02T20:40Z')), /cleanup/)
    assert.equal(backups.size, 8)
    const before = writes
    fault = undefined
    assert.equal(await run(await next('2026-04-02T21:00Z')), true)
    assert.equal(writes, before)
    assert.equal(backups.size, 7)
    assert.equal(backups.has(good[0]), false)
    assert.equal(await run(await next('2026-04-03T20:00Z')), true)
    assert.equal(backups.size, 7)
    assert.equal(backups.has(good[1]), false)
    assert.equal(
      (await db.query("SELECT FROM storage.objects WHERE name='manual.imbackup'")).rowCount,
      1,
    )
    const daily = await status()
    assert.equal(daily.problem, false)
    assert.deepEqual(
      daily.copies.map((p) => p.day),
      [...backups.keys()].map((s) => s.slice(0, 10)).reverse(),
    )
    assert.equal(JSON.stringify(daily).includes(phrase), false)
    const day = daily.copies.at(-1).day
    const download = (session, date) =>
      onRequest({
        request: new Request('https://inventory.example/api/backup/' + date, {
          headers: { Cookie: '__Host-inventory=' + session },
        }),
        env: {
          APP_ORIGIN: 'https://inventory.example',
          SUPABASE_URL: settings.origin,
          SUPABASE_SECRET_KEY: settings.key,
          HYPERDRIVE: {
            connectionString:
              'postgresql://tester@localhost:55474/postgres?host=' + encodeURIComponent(host),
          },
        },
      })
    assert.equal((await download('', day)).status, 401)
    assert.equal((await download(token, day)).status, 403)
    await db.query("UPDATE members SET role='manager' WHERE role='staff'")
    assert.equal((await download(token, day)).status, 403)
    await db.query("UPDATE members SET role='staff' WHERE role='manager'")
    assert.equal((await download(admin, '2026-03-26')).status, 404)
    assert.equal((await download(admin, 'manual.imbackup')).status, 400)
    const response = await download(admin, day)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('Content-Disposition'), /attachment;.*\.imbackup/)
    assert.match(response.headers.get('Cache-Control'), /no-store/)
    const bytes = new Uint8Array(await response.arrayBuffer())
    await assert.rejects(unseal(bytes, randomUUID()))
    const opened = await unseal(bytes, phrase)
    assert.equal(opened.data.created.slice(0, 10), day)
    assert.equal(
      opened.data.members.some((m) => 'password_hash' in m),
      false,
    )
    const recovery = await restoreCopy(bytes, phrase, randomUUID(), connect)
    const restored = connect(recovery.name)
    try {
      assert.equal(recovery.movements, 3)
      const product = (await restored.query('SELECT count,photo FROM products')).rows[0]
      assert.equal(product.count, '10')
      assert.deepEqual(product.photo, raw)
    } finally {
      await restored.end()
    }
    const savedNames = [...backups.keys()]
    await db.query("UPDATE storage.buckets SET public=true WHERE id='pamir-backups'")
    await assert.rejects(run(await next('2026-04-04T20:00Z')), /configuration/)
    await db.query("UPDATE storage.buckets SET public=false WHERE id='pamir-backups'")
    await db.query('UPDATE vault.secrets SET decrypted_secret=$1', [randomUUID()])
    await assert.rejects(run(await next('2026-04-04T21:00Z')), /configuration/)
    assert.deepEqual([...backups.keys()], savedNames)
    await db.query('UPDATE vault.secrets SET decrypted_secret=$1', [phrase])
    assert.equal(await run(await next('2026-04-04T21:10Z')), true)
    assert.equal((await status()).problem, false)
    await db.query('UPDATE cron.job SET active=false')
    assert.equal((await status()).problem, true)
    console.log(
      'Passed 10 Paris dates across DST, seven-copy rotation, retry, failed photos, upload, tampering, deletion, access, key and bucket checks, download and isolated restore.',
    )
  } finally {
    globalThis.fetch = original
  }
}
