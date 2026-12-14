import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canAmend, unitPrice, whole, findCode, money, isShared } from '../src/inventory.ts'
import { changeStock, updateReference } from '../server/products.ts'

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
test('deliveries and sales change one balance, preserving unit price and both codes', () => {
  const { product: initial } = changeStock([], first)
  assert.equal(findCode([initial], '001'), initial)
  assert.equal(findCode([initial], '002'), initial)
  const delivery = changeStock([initial], { ...next('d', 'receive', 24, 120), cases: 1 })
  assert.equal(delivery.delta, 24)
  const sale = changeStock([delivery.product], next('one', 'sell', 2, 144))
  assert.equal(sale.delta, -2)
  assert.deepEqual(sale.product, { ...initial, count: 142 })
  assert.equal(initial.count, 120)
})
test('reject duplicate names, code collisions, stale sales and negative balances', () => {
  const { product: initial } = changeStock([], { ...first, quantity: 1 })
  for (const create of [
    { name: ' olive  500 ML ', cents: 99 },
    { name: 'Tea', cents: 99, code: '002' },
  ]) {
    assert.throws(
      () => changeStock([initial], { ...first, key: 'next', target: { create } }),
      /duplicate/,
    )
  }
  assert.throws(() => changeStock([initial], next('big', 'sell', 2, 1)), /insufficient/)
  const { product: sold } = changeStock([initial], next('sale', 'sell', 1, 1))
  assert.equal(sold.count, 0)
  assert.throws(() => changeStock([sold], next('racing', 'sell', 1, 1)), /changed/)
  assert.throws(() => changeStock([sold], next('fraction', 'receive', 0.1, 0)), /invalid/)
  assert.throws(() => changeStock([sold], { ...next('cases', 'receive', 23, 0), cases: 1 }), /invalid/)
})
test('reject unsafe balances and receipt totals without changing the product', () => {
  const { product: item } = changeStock([], first)
  const max = Number.MAX_SAFE_INTEGER
  assert.throws(() => changeStock([item], next('overflow', 'receive', max, 120)), /invalid/)
  assert.throws(() => changeStock([], { ...first, quantity: max }), /invalid/)
  assert.equal(item.count, 120)
})
test('ignore accents for new names and renames without changing older distinct records', () => {
  const row = (id, name) => ({ id, name, cents: 100, count: 4 })
  const items = [row('one', 'Café 250 g'), row('two', 'Tea')]
  const rename = { id: 'two', name: 'CAFE  250 G', version: 0 }
  assert.throws(() => updateReference(items, rename, 'manager'), /duplicate/)
  // An outdated barcode edit must still trigger a refresh before resolving a duplicate name.
  assert.throws(() => updateReference(items, { ...rename, unblockCode: 'OLD' }, 'manager'), /changed/)
  assert.throws(() => updateReference(items, { ...rename, labelName: 'No photo' }, 'manager'), /invalid/)
  const legacy = [...items, row('three', 'Cafe 250 g')]
  const changed = updateReference(legacy, { id: 'one', category: 'Drinks', version: 0 }, 'manager')
  assert.equal(changed.id, 'one')
  assert.equal(changed.category, 'Drinks')
  assert.deepEqual(legacy[2], row('three', 'Cafe 250 g'))
})
test('a UPC and the equivalent EAN scan resolve to one product', () => {
  const create = { ...product, code: '012345678905' }
  const { product: existing } = changeStock([], { ...first, target: { create } })
  assert.equal(findCode([existing], '0012345678905'), existing)
  const target = { create: { name: 'Second', cents: 100, code: '0012345678905' } }
  assert.throws(() => changeStock([existing], { ...first, key: 'd', target }), /duplicate/)
})

test('reference edits preserve the latest stock, reject stale changes and cannot claim another code', () => {
  const { product: received } = changeStock([], first)
  const { product: sold } = changeStock([received], next('sale', 'sell', 1, 120))
  const photo = { photo: 'reference', signature: Array(300).fill(24) }
  const edited = updateReference([sold], { id: 'new', version: 0, photo }, 'staff')
  assert.equal(edited.count, 119)
  assert.equal(edited.cents, 650)
  assert.equal(edited.photo, photo.photo)
  assert.equal(sold.photo, undefined)
  assert.throws(
    () => updateReference([edited], { id: 'new', version: 0, markShared: true }, 'staff'),
    /changed/,
  )
  const other = { id: 'next', name: 'Second', cents: 100, count: 120 }
  for (const linkCode of ['001', '002']) {
    assert.throws(
      () => updateReference([other, edited], { id: 'next', version: 0, linkCode }, 'staff'),
      /duplicate/,
    )
  }
  const flagged = updateReference([other, edited], { id: 'new', version: 1, markShared: true }, 'staff')
  const items = [other, flagged]
  assert.equal(findCode(items, '001'), undefined)
  assert.equal(isShared(items, '001'), true)
  assert.throws(
    () => updateReference(items, { id: 'next', version: 0, linkCode: '001' }, 'staff'),
    /duplicate/,
  )
  const target = { create: { name: 'Third', cents: 100, code: '001' } }
  assert.throws(() => changeStock(items, { ...first, key: 'third', target }), /duplicate/)
  assert.equal(findCode(items, '002')?.id, 'new')
})

test('catalogue changes preserve balances, enforce role, reserve codes and reject stale edits', () => {
  const { product: initial } = changeStock([], first)
  const base = { id: 'new', version: 0 }
  for (const edit of [
    { name: 'Renamed' },
    { linkCode: '003' },
    { linkCode: null },
    { carton: null },
    { carton: { code: '003', units: 5 } },
    { archived: true },
    { unblockCode: '004' },
    { category: 'Drinks' },
    { category: null },
    { labelName: 'New label' },
  ]) {
    assert.throws(() => updateReference([initial], { ...base, ...edit }, 'staff'), /forbidden/)
  }
  const edited = updateReference(
    [initial],
    { ...base, name: 'Olive', category: 'Food', linkCode: '003', carton: { code: '004', units: 5 } },
    'manager',
  )
  assert.equal(edited.count, 120)
  assert.equal(edited.category, 'Food')
  assert.equal(findCode([edited], '001'), undefined)
  assert.equal(findCode([edited], '002'), undefined)
  assert.throws(() => updateReference([edited], { ...base, archived: true }, 'admin'), /changed/)
  assert.throws(() => changeStock([edited], next('sale', 'sell', 1, 120)), /changed/)
  const archived = updateReference([edited], { ...base, version: 1, archived: true }, 'manager')
  const target = { id: 'new', referenceVersion: 2, cents: 650, expectedCount: 120 }
  for (const mode of ['receive', 'sell']) {
    assert.throws(() => changeStock([archived], { key: 'next', mode, target, quantity: 1 }), /changed/)
  }
  for (const create of [
    { name: ' OLIVE ' },
    { name: 'New', code: '004' },
    { name: 'New', code: '003' },
  ]) {
    assert.throws(
      () =>
        changeStock([archived], { ...first, key: 'next', target: { create: { ...create, cents: 30 } } }),
      /duplicate/,
    )
  }
  const restored = updateReference([archived], { ...base, version: 2, archived: false }, 'manager')
  assert.equal(restored.carton.units, 5)
  assert.equal(restored.count, 120)
  const cleared = updateReference([restored], { ...base, version: 3, category: null }, 'admin')
  assert.equal(cleared.category, undefined)
  assert.equal(cleared.count, restored.count)
})

test('unblock only the owning product, keep unit and case codes distinct, allow one-step correction', () => {
  const { product: item } = changeStock([], first)
  const blocked = updateReference([item], { id: 'new', version: 0, markShared: true }, 'staff')
  const base = { id: 'new', version: 1 }
  assert.throws(() => updateReference([blocked], { ...base, unblockCode: '123' }, 'admin'), /changed/)
  assert.throws(() => updateReference([blocked], { ...base, linkCode: '002' }, 'admin'), /duplicate/)
  const restored = updateReference([blocked], { ...base, unblockCode: '001', linkCode: '001' }, 'admin')
  assert.equal(isShared([restored], '001'), false)
  assert.equal(findCode([restored], '001').id, 'new')
  const cleared = updateReference(
    [restored],
    { id: 'new', version: 2, linkCode: null, carton: null },
    'manager',
  )
  assert.equal(cleared.code, undefined)
  assert.equal(cleared.carton, undefined)
  assert.equal(isShared([cleared], '001'), false)
})
