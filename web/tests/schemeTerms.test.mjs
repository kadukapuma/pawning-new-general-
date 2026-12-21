import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addType, blankForm, changeType, blankType, exampleRows, formErrors, formFrom, nextCode, problems, removeType, toPayload } from '../src/features/masters/schemeTerms.ts'
import { earlyRates } from '../src/lib/earlyRates.ts'

const small = { ...blankType, from: '0', to: '9999.99', rate: '4', early: true, early_rate: '1', early_days: '7', early_months: '2' }
const large = { ...blankType, from: '10000', rate: '5', early: true, early_rate: '2', early_days: '5', early_months: '1' }
const filled = { ...blankForm, types: [small, large], max_loan_percent: '75' }
const row = (month, days, rate) => ({ month, days, rate })
const version = {
  min_amount: '0.00', max_amount: null, rate3: '4.0000', early_rates: [row(1, 7, '1.0000'), row(2, 7, '1.0000')],
  amount_rates: [{ from: '10000.00', rate: '5.0000', early_rates: [row(1, 5, '2.0000')] }],
  early_days: 0, early_months: 0, early_rate: '0.0000',
  max_loan_percent: '75.0000', max_term_months: 12, service_charge: '50.00', stamp_duty: '0.00',
  min_capital_after_part_payment: '1000.00', postage_charge: '150.00', letter_2_days: 21, letter_3_days: 21, forfeit_reminder_days: 7,
}

test('a new form has both loan types and only asks for the early rates and maximum loan', () => {
  assert.deepEqual(blankForm.types.map((t) => [t.from, t.rate]), [['0', '4'], ['10000', '5']])
  assert.deepEqual(Object.keys(problems(blankForm)), [
    'types.0.early_rate', 'types.0.early_days', 'types.1.early_rate', 'types.1.early_days', 'max_loan_percent',
  ])
  assert.deepEqual(problems(filled), {})
})

test('each loan type sends its own early rows', () => {
  const p = toPayload(filled)
  assert.deepEqual(p.early_rates, [row(1, 7, '1'), row(2, 7, '1')])
  assert.deepEqual(p.amount_rates, [{ from: '10000', rate: '5', early_rates: [row(1, 5, '2')] }])
  const off = toPayload({ ...filled, types: [small, { ...large, early: false }] })
  assert.deepEqual([off.early_rates.length, off.amount_rates[0].early_rates], [2, []])
})

test('saved terms survive a round trip, including skipped months', () => {
  const v = { ...version, amount_rates: [{ ...version.amount_rates[0], early_rates: [row(1, 5, '2.0000'), row(3, 9, '1.5000')] }] }
  const f = formFrom(v)
  assert.deepEqual(f.types.map((t) => [t.early, t.early_varies]), [[true, false], [true, true]])
  assert.deepEqual(problems(f), {})
  assert.deepEqual(toPayload(f, v).amount_rates[0].early_rates, [row(1, 5, '2'), row(3, 9, '1.5')])
  assert.equal(formFrom({ ...version, early_rates: [] }).types[0].early, false)
})

test('early rates come from the type that covers the amount, or are shared in older versions', () => {
  assert.equal(earlyRates(version, '9999.99').length, 2)
  assert.deepEqual(earlyRates(version, '10000'), [row(1, 5, '2.0000')])
  assert.deepEqual(earlyRates({ ...version, amount_rates: [{ from: '10000', rate: '5', early_rates: [] }] }, 10000), [])
  assert.equal(earlyRates({ ...version, amount_rates: [{ from: '10000', rate: '5' }] }, 10000).length, 2)
  assert.deepEqual(earlyRates({ early_rates: null, early_days: 7, early_months: 2, early_rate: '1' }, 500), [row(1, 7, '1'), row(2, 7, '1')])
})

test('adding months to a varied table leaves the new ones at the full rate', () => {
  const t = { ...small, early_varies: true, early_cells: [{ rate: '1', days: '7' }], early_months: '3' }
  assert.deepEqual(toPayload({ ...filled, types: [t] }).early_rates, [row(1, 7, '1')])
})

test('a change keeps the current letter settings', () => {
  const p = toPayload(formFrom(version), version)
  assert.deepEqual([p.postage_charge, p.letter_2_days, p.forfeit_reminder_days], ['150.00', 21, 7])
})

test('amounts must rise and each early rate stays below its own monthly rate', () => {
  const at = (rate) => Object.keys(problems({ ...filled, types: [{ ...small, early_rate: rate }, { ...large, early_rate: rate }] }))
  assert.deepEqual(at('4.5'), ['types.0.early_rate'])
  assert.deepEqual(at('5'), ['types.0.early_rate', 'types.1.early_rate'])
  const keys = (types) => Object.keys(problems({ ...filled, types }))
  assert.deepEqual(keys(changeType([small, large], 1, { to: '5000' })), ['types.1.to'])
  assert.deepEqual(keys(changeType([{ ...small, from: '500' }, large], 0, { to: '400' })), ['types.0.to'])
  assert.deepEqual(keys(changeType([small, large], 0, { to: '' })), ['types.0.to', 'types.1.from'])
})

test('either end of a type can be changed and its neighbour follows', () => {
  const amounts = (types) => types.map((t) => [t.from, t.to])
  assert.deepEqual(amounts(changeType([small, large], 0, { to: '24999.99' })), [['0', '24999.99'], ['25000', '']])
  assert.deepEqual(amounts(changeType([small, large], 0, { to: '10000' })), [['0', '10000'], ['10000.01', '']])
  assert.deepEqual(amounts(changeType([small, large], 1, { from: '15000' })), [['0', '14999.99'], ['15000', '']])
  const limited = changeType([small, large], 1, { to: '50000' })
  assert.equal(toPayload({ ...filled, types: limited }).max_amount, '50000')
  assert.deepEqual(amounts(addType(limited)), [['0', '9999.99'], ['10000', '50000'], ['50000.01', '']])
  assert.deepEqual(amounts(formFrom({ ...version, min_amount: '500.00', max_amount: '50000.00' }).types), [['500', '9999.99'], ['10000', '50000']])
})

test('removing a type leaves no amount without a rate', () => {
  assert.deepEqual(removeType([small, large], 0), [{ ...large, from: '0' }])
  assert.deepEqual(removeType([small, large], 1), [{ ...small, to: '' }])
})

test('API errors land on the matching field', () => {
  const varied = { ...large, early_varies: true, early_months: '3', early_cells: [{ rate: '', days: '' }, { rate: '1', days: '5' }] }
  assert.deepEqual(formErrors({ ...filled, types: [small, varied] }, {
    rate3: 'a', 'early_rates.1.rate': 'b', 'amount_rates.0.from': 'c', 'amount_rates.0.early_rates.0.days': 'd', max_amount: 'e',
  }), { 'types.0.rate': 'a', 'types.0.early_rate': 'b', 'types.1.from': 'c', 'types.1.early.2.days': 'd', 'types.1.to': 'e' })
})

test('the example uses the rates of the matching type', () => {
  assert.deepEqual(exampleRows(filled, 5000).map((r) => [r.early?.interest, r.full]), [[50, 200], [250, 400], [undefined, 600]])
  assert.deepEqual(exampleRows(filled, 10000).map((r) => [r.early?.interest, r.full]), [[200, 500], [undefined, 1000], [undefined, 1500]])
  assert.equal(exampleRows(filled, 9999.99)[0].full, 400)
})

test('codes do not repeat', () => {
  assert.equal(nextCode('gold', []), 'GOLD')
  assert.equal(nextCode('gold', [{ code: 'GOLD' }, { code: 'gold-2' }]), 'GOLD-3')
})
