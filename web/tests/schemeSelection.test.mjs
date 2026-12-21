import { test } from 'node:test'
import assert from 'node:assert/strict'
import { branchSchemes, selectScheme } from '../src/features/pawning/schemeSelection.ts'

const scheme = (id, min, max, metal = 'gold') => ({
  id, metal, is_active: true, branches: [{ id: 1 }],
  current_version: { min_amount: min, max_amount: max },
})
const small = scheme(1, '0', '9999.99')
const large = scheme(2, '10000', null)

test('only active schemes in the working branch qualify', () => {
  const schemes = [small, { ...large, is_active: false }, { ...large, branches: [{ id: 2 }] }, { ...large, current_version: null }]
  assert.deepEqual(branchSchemes(schemes, 1), [small])
})

test('changing amount and metal selects the sole matching scheme in either direction', () => {
  const silver = scheme(3, '0', null, 'silver')
  const match = (amount, isSilver = false) => selectScheme([small, large, silver], isSilver, amount, '', false).selected
  assert.equal(match('9999.99'), small)
  assert.equal(match('10000'), large)
  assert.equal(match('10000.01'), large)
  assert.equal(match('5000'), small)
  assert.equal(match('5000', true), silver)
})

test('overlaps require a choice, unmatched amounts cannot be selected, and opening tickets stay manual', () => {
  const all = scheme(4, '0', null)
  assert.equal(selectScheme([small, all], false, '5000', '', false).selected, undefined)
  assert.equal(selectScheme([small, all], false, '5000', '4', false).selected, all)
  assert.equal(selectScheme([small], false, '10000', '1', false).selected, undefined)
  assert.equal(selectScheme([small], false, '5000', '', true).selected, undefined)
})
