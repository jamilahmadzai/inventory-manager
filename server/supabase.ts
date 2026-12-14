import { createHash, randomUUID } from 'node:crypto'
import { InventoryError } from '../src/inventory.ts'

// These credentials are server bindings. Never pass them to Vite or the browser.
export function supabase(origin: string, key: string) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin) || !key?.startsWith('sb_secret_'))
    throw new InventoryError('offline')
  async function send(path: string, method: string, data?: object, timeout = 6000) {
    const file = Buffer.isBuffer(data)
    const result = await fetch(origin + path, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
      headers: {
        apikey: key,
        'Content-Type': file ? 'image/jpeg' : 'application/json',
        ...(file ? { 'x-upsert': 'true' } : {}),
      },
      body: file ? new Uint8Array(data) : JSON.stringify(data),
    })
    if (result.status === 429) throw new InventoryError('locked')
    if (!result.ok) {
      if (result.status === 400 && path.includes('/token?')) throw new InventoryError('login')
      throw new InventoryError(result.status === 422 ? 'invalid' : 'offline')
    }
    return result
  }
  return {
    async verify(id: string, email: string, password: string) {
      const result = await send('/auth/v1/token?grant_type=password', 'POST', { email, password })
      if ((await result.json()).user?.id !== id) throw new InventoryError('login')
    },
    async create(password: string) {
      // Staff use usernames. Auth needs a unique identifier and sends no invitation.
      const email = randomUUID() + '@' + new URL(origin).hostname
      const result = await send('/auth/v1/admin/users', 'POST', { email, password, email_confirm: true })
      const { id } = await result.json()
      if (!id) throw new InventoryError('offline')
      return id as string
    },
    async password(id: string, password: string) {
      await send('/auth/v1/admin/users/' + id, 'PUT', { password })
    },
    async upload(data: Buffer) {
      const digest = createHash('sha256').update(data).digest('hex')
      await send('/storage/v1/object/inventory/' + digest + '.jpg', 'POST', data)
      return digest
    },
    async download(digest: string) {
      const result = await send('/storage/v1/object/authenticated/inventory/' + digest + '.jpg', 'GET')
      const data = Buffer.from(await result.arrayBuffer())
      if (createHash('sha256').update(data).digest('hex') !== digest) throw new InventoryError('offline')
      return data
    },
    async archive(name: string) {
      if (!/^\d{4}-\d{2}-\d{2}-[a-f0-9]{64}\.imbackup$/.test(name)) throw new InventoryError('invalid')
      return (
        await send('/storage/v1/object/authenticated/pamir-backups/' + name, 'GET', undefined, 90000)
      ).body
    },
  }
}
export type Supabase = ReturnType<typeof supabase>
