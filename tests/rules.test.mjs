import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canAmend,
  unitPrice,
  whole,
  apply,
  findCode,
  money,
  updateReference,
  isShared,
} from '../src/inventory.ts'
const product = { name: 'Olive 500 ml', code: '001', cents: 650, carton: { code: '002', units: 24 } }
const first = { key: 'new', mode: 'receive', quantity: 120, target: { create: product } }
const next = (key, mode, quantity, expectedCount) => ({
  key,
  mode,
  quantity,
  target: { id: 'new', cents: 650, expectedCount },
})
test('Euro cents, decimal separators, valid whole items', () => {
  assert.equal(unitPrice(' 6,50 '), 650)
  assert.equal(unitPrice('6.5'), 650)
  assert.equal(unitPrice('0.01'), 1)
  assert.match(money(650, 'fr'), /6,50\s€/)
  assert.equal(money(650, 'en'), '€6.50')
  for (const s of ['0', '-1', '1,234', '1.999', '1e3', '1.4.0', '', '9999999999999999999999']) {
    assert.equal(unitPrice(s), null)
    assert.equal(whole(s), null)
  }
  assert.equal(whole('0.5'), null)
  assert.equal(whole('12'), 12)
})
test('Only Admin and designated managers can amend', () => {
  assert.equal(canAmend('staff'), false)
  assert.equal(canAmend('admin'), true)
  assert.equal(canAmend('manager'), true)
})
test('New deliveries share a count, preserve unit price, and record each sale once', () => {
  const initial = apply([], first, 1)
  assert.equal(apply(initial, first, 2), initial)
  assert.equal(findCode(initial, '001'), findCode(initial, '002'))
  const delivery = next('d', 'receive', 24, 120)
  const updated = apply(initial, delivery, 3)
  const sales = apply(apply(updated, next('one', 'sell', 1, 144), 4), next('two', 'sell', 1, 143), 5)
  assert.equal(apply(sales, delivery, 6), sales)
  assert.equal(sales[0].count, 142)
  assert.deepEqual(
    sales[0].history.map((m) => m.balance),
    [142, 143, 144, 120],
  )
  assert.ok(sales[0].history.every((m) => m.cents === 650))
  assert.throws(() => apply(sales, { ...delivery, quantity: 3 }, 7), /changed/)
})
test('Reject duplicate names, code collisions, stale sales and negative balances', () => {
  const initial = apply([], { ...first, quantity: 1 }, 0)
  for (const create of [
    { name: ' olive  500 ML ', cents: 99 },
    { name: 'Tea', cents: 99, code: '002' },
  ]) {
    assert.throws(() => apply(initial, { ...first, key: 'next', target: { create } }, 1), /duplicate/)
  }
  assert.throws(() => apply(initial, next('big', 'sell', 2, 1), 2), /insufficient/)
  const sold = apply(initial, next('sale', 'sell', 1, 1), 3)
  assert.equal(sold[0].count, 0)
  assert.throws(() => apply(sold, next('racing', 'sell', 1, 1), 4), /changed/)
  assert.throws(() => apply(sold, next('fraction', 'receive', 0.1, 0), 5), /invalid/)
  assert.equal(sold[0].history.length, 2)
})
test('ignore accents for new names and renames without changing older distinct records', () => {
  const product = (id, name) => ({ id, name, history: [], cents: 100, count: 4 })
  const items = [product('one', 'Café 250 g'), product('two', 'Tea')]
  assert.throws(
    () => updateReference(items, { id: 'two', name: 'CAFE  250 G', version: 0 }, 'manager'),
    /duplicate/,
  )
  const legacy = [...items, product('three', 'Cafe 250 g')]
  const changed = updateReference(legacy, { id: 'one', category: 'Drinks', version: 0 }, 'manager')
  assert.equal(changed.length, 3)
  assert.equal(changed.find((p) => p.id === 'three').count, 4)
})
test('A 12-digit UPC and the equivalent EAN scan resolve to one product', () => {
  const existing = apply([], { ...first, target: { create: { ...product, code: '012345678905' } } }, 0)
  assert.equal(findCode(existing, '0012345678905')?.name, product.name)
  assert.throws(
    () =>
      apply(
        existing,
        {
          ...first,
          key: 'd',
          target: { create: { name: 'Second', cents: 100, code: '0012345678905' } },
        },
        1,
      ),
    /duplicate/,
  )
})

test('reference edits preserve the latest stock, reject stale changes and cannot claim another code', () => {
  const received = apply([], first, 1)
  const sold = apply(received, next('sale', 'sell', 1, 120), 2)
  const photo = { photo: 'reference', signature: Array(300).fill(24) }
  const edited = updateReference(sold, { id: 'new', version: 0, photo })
  assert.equal(edited[0].count, 119)
  assert.equal(edited[0].cents, 650)
  assert.deepEqual(edited[0].history, sold[0].history)
  assert.throws(() => updateReference(edited, { id: 'new', version: 0, markShared: true }), /changed/)
  const second = apply(
    edited,
    { ...first, key: 'next', target: { create: { name: 'Second', cents: 100 } } },
    3,
  )
  for (const code of ['001', '002']) {
    assert.throws(() => updateReference(second, { id: 'next', version: 0, linkCode: code }), /duplicate/)
  }
  const flagged = updateReference(second, { id: 'new', version: 1, markShared: true })
  assert.equal(findCode(flagged, '001'), undefined)
  assert.equal(isShared(flagged, '001'), true)
  assert.throws(() => updateReference(flagged, { id: 'next', version: 0, linkCode: '001' }), /duplicate/)
  assert.throws(
    () =>
      apply(
        flagged,
        { ...first, key: 'third', target: { create: { name: 'Third', cents: 100, code: '001' } } },
        4,
      ),
    /duplicate/,
  )
  assert.equal(findCode(flagged, '002')?.id, 'new')
})

test('catalogue changes preserve balances, enforce role, reserve codes and reject stale edits', () => {
  const initial = apply([], first, 1)
  const base = { id: 'new', version: 0 }
  for (const edit of [
    { name: 'Renamed' },
    { linkCode: '003' },
    { linkCode: null },
    { carton: null },
    { carton: { code: '003', units: 5 } },
    { archived: true },
    { unblockCode: '004' },
  ]) {
    assert.throws(() => updateReference(initial, { ...base, ...edit }, 'staff'), /forbidden/)
  }
  const edited = updateReference(
    initial,
    { ...base, name: 'Olive', linkCode: '003', carton: { code: '004', units: 5 } },
    'manager',
  )
  assert.equal(edited[0].history, initial[0].history)
  assert.equal(edited[0].count, 120)
  assert.equal(findCode(edited, '001'), undefined)
  assert.equal(findCode(edited, '002'), undefined)
  assert.throws(() => updateReference(edited, { ...base, archived: true }, 'admin'), /changed/)
  assert.throws(() => apply(edited, next('sale', 'sell', 1, 120), 2), /changed/)
  const archived = updateReference(edited, { ...base, version: 1, archived: true }, 'manager')
  const target = { id: 'new', referenceVersion: 2, cents: 650, expectedCount: 120 }
  for (const mode of ['receive', 'sell']) {
    assert.throws(() => apply(archived, { key: 'next', mode, target, quantity: 1 }, 3), /changed/)
  }
  for (const create of [
    { name: ' OLIVE ' },
    { name: 'New', code: '004' },
    { name: 'New', code: '003' },
  ]) {
    assert.throws(
      () => apply(archived, { ...first, key: 'next', target: { create: { ...create, cents: 30 } } }, 4),
      /duplicate/,
    )
  }
  const restored = updateReference(archived, { ...base, version: 2, archived: false }, 'manager')
  assert.equal(restored[0].history, initial[0].history)
  assert.equal(restored[0].carton.units, 5)
  assert.equal(restored[0].count, 120)
})

test('unblock only the owning product, keep unit and case codes distinct, allow one-step correction', () => {
  const items = apply([], first, 1)
  const blocked = updateReference(items, { id: 'new', version: 0, markShared: true })
  const base = { id: 'new', version: 1 }
  assert.throws(() => updateReference(blocked, { ...base, unblockCode: '123' }, 'admin'), /changed/)
  assert.throws(() => updateReference(blocked, { ...base, linkCode: '002' }, 'admin'), /duplicate/)
  const restored = updateReference(blocked, { ...base, unblockCode: '001', linkCode: '001' }, 'admin')
  assert.equal(isShared(restored, '001'), false)
  assert.equal(findCode(restored, '001').id, 'new')
  const cleared = updateReference(
    restored,
    { id: 'new', version: 2, linkCode: null, carton: null },
    'manager',
  )
  assert.equal(cleared[0].code, undefined)
  assert.equal(cleared[0].carton, undefined)
  assert.equal(isShared(cleared, '001'), false)
})
