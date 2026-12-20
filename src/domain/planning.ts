import { isoDate, lastDayOfMonth, type DateRange } from './filters'
import { sumAmounts } from '../lib/money'
import { getOccurrenceDates } from './recurring'
import type { RecurringRule, RecurringException, Transaction, Activity } from '../lib/types'

export function shiftMonths(range: DateRange, offset: number) {
  const shift = (d: string) => {
    const [y, m] = d.split('-').map(Number)
    return isoDate(new Date(y, m - 1 + offset, 1))
  }
  return { from: shift(range.from), to: lastDayOfMonth(shift(range.to).slice(0, 7)) }
}
export function savingsRate(rows: Activity[]) {
  const income = sumAmounts(rows.filter((r) => r.type === 'income').map((r) => r.amount))
  const spent = sumAmounts(rows.filter((r) => r.type === 'expense').map((r) => r.amount))
  return income ? sumAmounts([income, -spent]) / income : null
}
export function forecast(
  rules: RecurringRule[],
  exceptions: RecurringException[],
  booked: Transaction[],
  today: Date,
  end: Date,
) {
  const seen = new Set(exceptions.map((e) => e.rule_id + e.occurrence_date))
  for (const tx of booked) if (tx.recurring_rule_id) seen.add(tx.recurring_rule_id + tx.date)
  const upcoming = rules
    .filter((r) => r.active && r.type !== 'transfer')
    .flatMap((r) =>
      getOccurrenceDates(r, today, end)
        .filter((d) => !seen.has(r.id + isoDate(d)))
        .map((d) => ({ ...r, date: isoDate(d) })),
    )
  return [
    ...upcoming,
    ...booked.filter(
      (t) => t.type !== 'transfer' && t.date > isoDate(today) && t.date <= isoDate(end),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date))
}
