'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { satisfies, validRange } = require('../src/semver')
// Expected values generated with the real `semver` package (the one npm uses).
const cases = require('./semver-cases.json')

test('matches the semver package on every saved case', () => {
  const wrong = cases.filter(([r, v, exp]) => satisfies(v, r) !== exp)
  assert.deepStrictEqual(wrong, [])
})

test('ranges that matter for Capacitor 9', () => {
  assert.strictEqual(satisfies('9.0.0', '^8.0.0'), false)
  assert.strictEqual(satisfies('9.0.0', '>=8.0.0'), true)
  assert.strictEqual(satisfies('9.0.0', '^8.0.0 || ^9.0.0'), true)
  assert.strictEqual(satisfies('9.0.0', '^9.0.0-rc.1'), true)
})

test('validRange', () => {
  assert.ok(validRange('5.x'))
  assert.ok(validRange('>=4 <6'))
  assert.ok(!validRange('foo'))
  assert.ok(!validRange(''))
})
