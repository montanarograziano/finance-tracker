import { describe, it, expect } from 'vitest'
import { forecast, savingsRate, shiftMonths } from './planning'
import type { RecurringRule, RecurringException, Transaction } from '../lib/types'

describe('planning', () => {
  it('compares whole calendar months across leap years', () => {
    expect(shiftMonths({ from: '2024-03-01', to: '2024-04-30' }, -2)).toEqual({
      from: '2024-01-01',
      to: '2024-02-29',
    })
  })
  it('keeps transfers out of the savings rate and treats no income as undefined', () => {
    const base = { date: '2024-04-01', category_id: null }
    expect(savingsRate([])).toBeNull()
    expect(
      savingsRate([
        { ...base, type: 'income', amount: 100 },
        { ...base, type: 'expense', amount: 35 },
        { ...base, type: 'transfer', amount: 50 },
      ]),
    ).toBe(0.65)
  })
  it('counts booked recurring entries once and excludes skipped payments and transfers', () => {
    const rule = {
      id: 'a',
      active: true,
      start_date: '2024-01-01',
      frequency: 'monthly',
      type: 'expense',
      day_of_month: 10,
      amount: 10,
    } as RecurringRule
    const skip = { rule_id: 'b', occurrence_date: '2024-02-10' } as RecurringException
    const booked = {
      recurring_rule_id: 'a',
      type: 'expense',
      date: '2024-02-10',
      amount: 11,
    } as Transaction
    expect(
      forecast(
        [rule, { ...rule, id: 'b' }, { ...rule, id: 'c', type: 'transfer' }],
        [skip],
        [booked],
        new Date(2024, 1, 1),
        new Date(2024, 1, 28),
      ),
    ).toEqual([booked])
  })
})
