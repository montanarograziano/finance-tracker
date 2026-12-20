import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  useAccountBalances,
  useCategories,
  useInvestments,
  useRecurringRules,
  useTransactions,
} from '../data/hooks'
import { usePlans, usePlanChange, useExceptions } from '../data/plans'
import { forecast } from '../domain/planning'
import { isoDate, rangeForPreset } from '../domain/filters'
import { expensesByCategory } from '../domain/aggregations'
import { formatEur, formatPct, sumAmounts } from '../lib/money'
import { nextOccurrenceDate } from '../domain/recurring'

export default function PlanningPage() {
  const { t } = useTranslation()
  const today = new Date()
  const end = new Date(today)
  end.setDate(end.getDate() + 30)
  const accounts = useAccountBalances(),
    categories = useCategories(),
    rules = useRecurringRules(),
    investments = useInvestments(),
    plans = usePlans()
  const month = useTransactions(rangeForPreset('current-month', today))
  const future = useTransactions({ from: isoDate(today), to: isoDate(end) })
  const exceptions = useExceptions(isoDate(today), isoDate(end))
  const change = usePlanChange()
  const [statement, setStatement] = useState('')
  const [selected, setSelected] = useState('')
  const [kind, setKind] = useState('budget')
  const queries = [accounts, categories, rules, investments, plans, month, future, exceptions]
  if (queries.some((q) => q.isError)) return <p role="alert">{t('tools.loadError')}</p>
  if (queries.some((q) => q.isLoading)) return <p>{t('common.loading')}</p>
  const balances = accounts.data ?? []
  const account = balances.find((a) => a.id === selected) ?? balances[0]
  const spending = new Map(expensesByCategory(month.data ?? []).map((e) => [e.categoryId, e.total]))
  const active = (rules.data ?? []).filter(
    (r) => r.active && r.type === 'expense' && nextOccurrenceDate(r, today),
  )
  const annual = active.map((r) => r.amount * (r.frequency === 'monthly' ? 12 : 1))
  const events = forecast(rules.data ?? [], exceptions.data ?? [], future.data ?? [], today, end)
  const flow = sumAmounts(events.map((e) => (e.type === 'expense' ? -e.amount : e.amount)))
  const accountOptions = balances.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  ))
  const positions = investments.data ?? []
  const cost = sumAmounts(positions.map((i) => i.cost_basis))
  const gain = sumAmounts([...positions.map((i) => i.current_value), -cost])
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">{t('tools.plan')}</h1>
      {change.isError && <p role="alert">{t('tools.saveError')}</p>}
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <section className="card min-w-0 break-words space-y-4 p-5">
          <h2 className="font-semibold">{t('tools.targets')}</h2>
          {plans.data?.map((p) => {
            const cat = categories.data?.find((c) => c.id === p.category_id)
            const linked = balances.find((a) => a.id === p.account_id)
            const current = linked?.balance ?? spending.get(p.category_id ?? '') ?? 0
            return (
              <div key={p.id} className="border-b border-slate-400/20 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    {p.label} {p.kind === 'match' ? '→ ' : ''}
                    {cat?.name ?? linked?.name} {p.target_date}
                  </span>
                  <button
                    className="btn-secondary"
                    disabled={change.isPending}
                    onClick={() => {
                      if (confirm(t('tools.remove'))) change.mutate({ table: 'plans', id: p.id })
                    }}
                  >
                    {t('transactions.deleteBtn')}
                  </button>
                </div>
                {p.amount && (
                  <div className="money-blur">
                    <span className={p.kind === 'budget' && current > p.amount ? 'text-neg' : ''}>
                      {formatEur(current)} / {formatEur(p.amount)} · {formatPct(current / p.amount)}
                    </span>
                    <progress
                      aria-label={p.label || cat?.name}
                      value={Math.max(0, Math.min(current, p.amount))}
                      max={p.amount}
                    />
                  </div>
                )}
              </div>
            )
          })}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const values = Object.fromEntries(new FormData(form)) as Record<string, string>
              if (values.label !== undefined && !values.label.trim()) return
              change.mutate(
                { table: 'plans', values: { ...values, kind, label: values.label?.trim() ?? '' } },
                { onSuccess: () => form.reset() },
              )
            }}
          >
            <select
              className="input"
              aria-label={t('tools.targets')}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {['budget', 'goal', 'match'].map((k) => (
                <option key={k} value={k}>
                  {t('tools.' + k)}
                </option>
              ))}
            </select>
            {kind !== 'budget' && (
              <input
                className="input"
                required
                name="label"
                placeholder={t(kind === 'goal' ? 'tools.goal' : 'tools.contains')}
                aria-label={t('transactionForm.description')}
              />
            )}
            {kind === 'goal' ? (
              <>
                <select
                  className="input"
                  required
                  name="account_id"
                  aria-label={t('transactionForm.account')}
                >
                  {accountOptions}
                </select>
                <label>
                  {t('tools.due')}
                  <input className="input" type="date" name="target_date" required />
                </label>
              </>
            ) : (
              <select
                className="input"
                required
                name="category_id"
                aria-label={t('transactionForm.category')}
              >
                {categories.data
                  ?.filter((c) => kind === 'match' || c.type === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {t('transactionForm.' + c.type)}
                    </option>
                  ))}
              </select>
            )}
            {kind !== 'match' && (
              <input
                className="input"
                type="number"
                step=".01"
                min=".01"
                required
                name="amount"
                aria-label={t('transactionForm.amount')}
                placeholder={t('transactionForm.amount')}
              />
            )}
            <button className="btn-primary" disabled={change.isPending}>
              {t('transactionForm.save')}
            </button>
          </form>
        </section>
        <section className="card min-w-0 break-words space-y-3 p-5">
          <h2 className="font-semibold">{t('tools.forecast')}</h2>
          <p className="money-blur text-2xl font-semibold">{formatEur(flow)}</p>
          <ul className="max-h-64 overflow-auto">
            {events.map((e) => (
              <li className="flex justify-between gap-2 py-1 text-sm" key={e.id + e.date}>
                <span>
                  {e.date} · {e.description}
                </span>
                <span className="money-blur">
                  {formatEur(e.type === 'expense' ? -e.amount : e.amount)}
                </span>
              </li>
            ))}
          </ul>
          <h2 className="font-semibold">{t('tools.annual')}</h2>
          <strong className="money-blur">{formatEur(sumAmounts(annual))}</strong>
          {active.map((r, i) => (
            <div className="flex justify-between" key={r.id}>
              {r.description}
              <span className="money-blur">{formatEur(annual[i])}</span>
            </div>
          ))}
        </section>
        <section className="card min-w-0 break-words space-y-3 p-5">
          <h2 className="font-semibold">{t('tools.reconcile')}</h2>
          <select
            className="input"
            aria-label={t('transactionForm.account')}
            value={account?.id ?? ''}
            onChange={(e) => {
              setSelected(e.target.value)
              setStatement('')
            }}
          >
            {accountOptions}
          </select>
          <label>
            {t('tools.statement')}
            <input
              className="input money-blur"
              type="number"
              step=".01"
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
            />
          </label>
          {account && (
            <p>
              {t('tools.ledger')} <span className="money-blur">{formatEur(account.balance)}</span>
            </p>
          )}
          {account && statement !== '' && (
            <output>
              {t('tools.difference')}{' '}
              <span className="money-blur">
                {formatEur(sumAmounts([Number(statement), -account.balance]))}
              </span>
            </output>
          )}
        </section>
        <section className="card min-w-0 break-words space-y-3 p-5">
          <h2 className="font-semibold">{t('tools.returns')}</h2>
          <p className="money-blur text-xl">
            {formatEur(gain)} · {cost ? formatPct(gain / cost) : '—'}
          </p>
          {positions.map((i) => (
            <form
              key={i.id}
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                change.mutate({
                  table: 'investments',
                  id: i.id,
                  values: {
                    current_value: Number(new FormData(e.currentTarget).get('current_value')),
                    updated_at: new Date().toISOString(),
                  },
                })
              }}
            >
              <label>
                {i.name}{' '}
                <span className="money-blur">
                  {formatEur(sumAmounts([i.current_value, -i.cost_basis]))}
                </span>
                <input
                  aria-label={t('tools.value')}
                  className="input money-blur"
                  type="number"
                  min="0"
                  step=".01"
                  required
                  name="current_value"
                  defaultValue={i.current_value}
                />
              </label>
              <button className="btn-secondary" disabled={change.isPending}>
                {t('transactionForm.save')}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={change.isPending}
                onClick={() => {
                  if (confirm(t('tools.remove'))) change.mutate({ table: 'investments', id: i.id })
                }}
              >
                {t('transactions.deleteBtn')}
              </button>
            </form>
          ))}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              change.mutate(
                {
                  table: 'investments',
                  values: Object.fromEntries(new FormData(form)) as Record<string, string>,
                },
                { onSuccess: () => form.reset() },
              )
            }}
          >
            <select
              className="input"
              required
              name="account_id"
              aria-label={t('transactionForm.account')}
            >
              {accountOptions}
            </select>
            <input
              className="input"
              name="name"
              required
              pattern=".*\S.*"
              placeholder={t('tools.asset')}
              aria-label={t('tools.asset')}
            />
            {['quantity', 'cost_basis', 'current_value'].map((k) => (
              <input
                key={k}
                className="input"
                name={k}
                type="number"
                required
                min={k === 'quantity' ? '.000001' : '0'}
                step={k === 'quantity' ? '.000001' : '.01'}
                placeholder={t('tools.' + k)}
                aria-label={t('tools.' + k)}
              />
            ))}
            <button className="btn-primary" disabled={change.isPending}>
              {t('transactionForm.save')}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
