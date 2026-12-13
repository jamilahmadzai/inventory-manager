import { useCallback, useEffect, useRef, useState } from 'react'
import type { Member, Product } from './inventory.ts'
import { sync, type Snapshot } from './store.ts'

const pollInterval = 4000
const maxRetryDelay = 30000

// Reads and confirmed writes share one revision guard. Keep the merge base current
// synchronously so a second request never depends on a React render finishing.
export function useInventorySync(initialUser: Member) {
  const [user, setUser] = useState(initialUser)
  const [shop, setShop] = useState('')
  const latest = useRef<Snapshot | undefined>(undefined)
  const [items, setItems] = useState<Product[]>([])
  const [lastSync, setLastSync] = useState<Date>()
  const [issue, setIssue] = useState<'offline' | 'server'>()
  const [refreshing, setRefreshing] = useState(false)
  const retry = useRef<() => void>(() => {})
  const refresh = useCallback(
    (data: Snapshot) => {
      if (data.user.id !== initialUser.id) {
        window.location.reload()
        return
      }
      if (latest.current && BigInt(data.revision) < BigInt(latest.current.revision)) return
      setUser(data.user)
      if (data.items) {
        latest.current = data
        setItems(data.items)
      }
      // Older installations used the previous app name as the initial shop label.
      setShop(data.name === 'Inventory Manager' ? 'Pamir Inventory' : data.name)
      setLastSync(new Date())
      setIssue(navigator.onLine ? undefined : 'offline')
    },
    [initialUser.id],
  )
  useEffect(() => {
    let generation = 0
    let reading = false
    let delay = pollInterval
    let timer: number | undefined
    const offline = () => {
      generation++
      reading = false
      clearTimeout(timer)
      setRefreshing(false)
      setIssue('offline')
    }
    async function read() {
      if (!navigator.onLine) return offline()
      if (reading || document.hidden) return
      const current = generation
      const base = latest.current
      clearTimeout(timer)
      reading = true
      try {
        const data = await sync(base)
        if (current !== generation) return
        refresh(data)
        delay = pollInterval
      } catch {
        if (current !== generation) return
        // A successful write may have superseded a slow, failed poll.
        if (latest.current === base) setIssue(navigator.onLine ? 'server' : 'offline')
        delay = Math.min(delay * 2, maxRetryDelay)
      } finally {
        if (current === generation) {
          reading = false
          setRefreshing(false)
          timer = window.setTimeout(read, delay)
        }
      }
    }
    retry.current = () => {
      if (!document.hidden) setRefreshing(true)
      void read()
    }
    window.addEventListener('offline', offline)
    window.addEventListener('online', read)
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', read)
    void read()
    return () => {
      generation++
      window.clearTimeout(timer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', read)
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [refresh])

  return {
    user,
    shop,
    items,
    lastSync,
    issue,
    refreshing,
    retry: () => retry.current(),
    refresh,
    latest: () => latest.current,
  }
}
