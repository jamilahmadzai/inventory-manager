import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { failure } from '../server/api.ts'
import { changeSchema, referenceSchema } from '../server/products.ts'
import { migrations } from '../server/migrations.ts'
import { InventoryError, isRejectedChange, responseError, errorCode } from '../src/inventory.ts'

test('request validation rejects malformed stock and reference data before applying product rules', () => {
  const key = randomUUID()
  const create = { name: '  Tea  ', cents: 100, code: ' UNIT ' }
  const delivery = { key, mode: 'receive', quantity: 1, target: { create } }
  assert.deepEqual(changeSchema.parse(delivery).target.create, { name: 'Tea', cents: 100, code: 'UNIT' })
  for (const bad of [{ mode: 'other' }, { quantity: 0 }, { quantity: 1.1 }, { cases: -1 }, { key: '' }])
    assert.equal(changeSchema.safeParse({ ...delivery, ...bad }).success, false)
  for (const bad of [
    { name: '  ' },
    { cents: 0 },
    { cents: 1.5 },
    { code: ' ' },
    { carton: { code: 'BOX', units: 1 } },
    { labelName: 'No photo' },
    { signature: [1] },
    { photo: 'invalid' },
  ]) {
    const target = { create: { ...create, ...bad } }
    assert.equal(changeSchema.safeParse({ ...delivery, target }).success, false)
  }
  for (const bad of [{ name: '' }, { linkCode: '  ' }, { carton: { code: 'BOX', units: 2.5 } }])
    assert.equal(referenceSchema.safeParse({ id: key, version: 0, ...bad }).success, false)
})

test('only final business rejections can clear a pending request', () => {
  for (const [code, status] of Object.entries({
    invalid: 400,
    forbidden: 403,
    changed: 409,
    duplicate: 409,
    insufficient: 409,
  })) {
    const result = failure(new InventoryError(code))
    assert.deepEqual(result, { error: code, status })
    assert.equal(isRejectedChange(responseError(result.error)), true)
  }
  for (const [code, status] of Object.entries({ locked: 429, login: 401, offline: 503 })) {
    const result = failure(new InventoryError(code))
    assert.deepEqual(result, { error: code, status })
    assert.equal(isRejectedChange(responseError(result.error)), false)
  }
})

test('unexpected replies and non-application errors leave recovery available', () => {
  for (const unknown of [null, undefined, {}, ['invalid'], 'unexpected', new Error('changed')]) {
    assert.equal(isRejectedChange(unknown), false)
    assert.equal(errorCode(responseError(unknown)), 'offline')
    assert.deepEqual(failure(unknown), { error: 'offline', status: 503 })
  }
})

test('the local and hosted installer list includes every numbered migration in order', () => {
  const files = readdirSync('server/sql')
    .filter((file) => /^\d{3}_.*\.sql$/.test(file))
    .sort()
  assert.deepEqual(migrations, files)
  assert.equal(new Set(files.map((file) => file.slice(0, 3))).size, files.length)
})
