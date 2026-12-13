import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdirSync } from 'node:fs'
import { failure } from '../server/api.ts'
import { migrations } from '../server/migrations.ts'
import { InventoryError, isRejectedChange, responseError, errorCode } from '../src/inventory.ts'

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
  const files = readdirSync('server')
    .filter((file) => /^\d{3}_.*\.sql$/.test(file))
    .sort()
  assert.deepEqual(migrations, files)
  assert.equal(new Set(files.map((file) => file.slice(0, 3))).size, files.length)
})
