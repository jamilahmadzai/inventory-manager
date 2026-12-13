import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, money, updateReference } from '../src/inventory.ts'
import { parisDay, periodStart, summarize } from '../src/reports.ts'

test('Paris calendar days, Monday weeks, leap February and daylight saving boundaries', () => {
  const local = (iso) => parisDay(Date.parse(iso))
  assert.equal(local('2026-03-29T21:59:59Z'), Date.UTC(2026, 2, 29))
  const monday = local('2026-03-29T22:00:00Z')
  assert.equal(monday, Date.UTC(2026, 2, 30))
  assert.equal(periodStart(monday, 'week'), monday)
  assert.equal(periodStart(monday - 1, 'week'), Date.UTC(2026, 2, 23))
  assert.equal(periodStart(monday, 'week', 1), Date.UTC(2026, 3, 6))
  assert.equal(local('2026-10-25T22:59:59Z'), Date.UTC(2026, 9, 25))
  assert.equal(local('2026-10-25T23:00:00Z'), Date.UTC(2026, 9, 26))
  assert.equal(periodStart(Date.UTC(2024, 2, 31), 'month', -1), Date.UTC(2024, 1, 1))
  assert.equal(periodStart(Date.UTC(2024, 1, 29), 'month', 1), Date.UTC(2024, 2, 1))
})

test('inventory uses active balances, historical revenue keeps archived sales and excludes reversals', () => {
  const at = Date.UTC(2026, 0, 1)
  const sale = (key, hours, delta) => ({
    kind: 'sell',
    at: at + hours * 3600000,
    cents: 109,
    delta,
    key,
  })
  const { stock, salesFor } = summarize([
    {
      count: 4,
      cents: 500,
      history: [
        sale('a', 1, -3),
        sale('b', 23, -2),
        sale('c', -2, -4),
        sale('d', 12, -9),
        { kind: 'correction', at: at + 40 * 86400000, delta: 9, reverses: 'd' },
        { kind: 'correction', at, delta: -5 },
        { kind: 'receive', at, delta: 20 },
        { kind: 'price', at, delta: 0 },
      ],
    },
    { archived: true, count: 12, cents: 750, history: [sale('e', 6, -1)] },
    { count: 0, cents: 900, history: [] },
  ])
  assert.deepEqual(stock, { products: 2, units: 4n, cents: 2000n })
  assert.deepEqual(salesFor(at, 'day'), { sales: 2, units: 4n, cents: 436n })
  assert.deepEqual(salesFor(periodStart(at, 'week'), 'week'), { sales: 4, units: 10n, cents: 1090n })
  assert.deepEqual(salesFor(at, 'month'), { sales: 3, units: 6n, cents: 654n })
  assert.deepEqual(salesFor(Date.UTC(2026, 1, 1), 'month'), { sales: 0, units: 0n, cents: 0n })
  assert.equal(money(9007199254740993n, 'en'), '€90,071,992,547,409.93')
})

test('staff set initial categories, only managers and admins can change or clear them', () => {
  const create = { name: 'Tea', cents: 650, category: 'Drinks' }
  const command = { key: 'id', target: { create }, mode: 'receive', quantity: 3 }
  const initial = apply([], command, 1)
  const edit = { id: 'id', version: 0, category: 'Tea' }
  assert.throws(() => updateReference(initial, edit, 'staff'), /forbidden/)
  assert.throws(() => updateReference(initial, { ...edit, category: null }, 'staff'), /forbidden/)
  const changed = updateReference(initial, edit, 'manager')
  assert.equal(changed[0].category, 'Tea')
  assert.throws(() => updateReference(changed, edit, 'manager'), /changed/)
  const cleared = updateReference(changed, { ...edit, version: 1, category: null }, 'admin')
  assert.equal(cleared[0].category, undefined)
  assert.equal(cleared[0].history, initial[0].history)
})
