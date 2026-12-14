import type { Product } from '../inventory.ts'

export type Period = 'day' | 'week' | 'month'

// Use UTC dates as calendar labels for Paris days. No elapsed-hour arithmetic across DST.
const paris = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function parisDay(at: number) {
  return Date.parse(paris.format(at) + 'T00:00:00Z')
}

export function periodStart(day: number, period: Period, offset = 0) {
  const date = new Date(day)
  date.setUTCHours(0, 0, 0, 0)
  if (period === 'month') date.setUTCMonth(date.getUTCMonth() + offset, 1)
  else if (period === 'week')
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + offset * 7)
  else date.setUTCDate(date.getUTCDate() + offset)
  return date.getTime()
}

function emptySales() {
  return { sales: 0, units: 0n, cents: 0n }
}

export function summarize(items: Product[]) {
  const stock = { products: 0, units: 0n, cents: 0n }
  const days = new Map<number, ReturnType<typeof emptySales>>()
  for (const item of items) {
    if (!item.archived) {
      stock.products++
      stock.units += BigInt(item.count)
      stock.cents += BigInt(item.count) * BigInt(item.cents)
    }
    if (item.salesDays) {
      for (const row of item.salesDays) {
        const day = Date.parse(row.day + 'T00:00:00Z')
        const totals = days.get(day) ?? emptySales()
        totals.sales += row.sales
        totals.units += BigInt(row.units)
        totals.cents += BigInt(row.cents)
        days.set(day, totals)
      }
      continue
    }
    // A reversal cancels the sale on its original day, even if recorded later.
    const reversed = new Set(item.history.map((m) => m.reverses).filter(Boolean))
    for (const m of item.history) {
      if (m.kind !== 'sell' || reversed.has(m.key)) continue
      const day = parisDay(m.at)
      const totals = days.get(day) ?? emptySales()
      totals.sales++
      totals.units += BigInt(-m.delta)
      totals.cents += BigInt(-m.delta) * BigInt(m.cents)
      days.set(day, totals)
    }
  }
  function salesFor(start: number, period: Period) {
    const end = periodStart(start, period, 1)
    const totals = emptySales()
    for (const [day, values] of days) {
      if (day < start || day >= end) continue
      totals.sales += values.sales
      totals.units += values.units
      totals.cents += values.cents
    }
    return totals
  }
  return { stock, salesFor }
}
