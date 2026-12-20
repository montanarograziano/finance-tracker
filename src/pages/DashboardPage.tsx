import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { InsightsCard } from '../components/InsightsCard'
import { MonthlyAveragesRow } from '../components/MonthlyAveragesRow'
import { PeriodFilter, type PeriodValue } from '../components/PeriodFilter'
import {
  useActivity,
  useAccountBalances,
  useCategories,
  useNetWorthSeries,
  useTransactions,
} from '../data/hooks'
import { expensesByCategory, incomeVsExpenseByMonth, monthlyAverages } from '../domain/aggregations'
import { lastDayOfMonth, rangeForPreset } from '../domain/filters'
import { monthsWithExpenses } from '../domain/insights'
import {
  CHART,
  chartTick,
  legendStyle,
  tooltipContentStyle,
  tooltipLabelStyle,
} from '../lib/chartTheme'
import { formatEur, formatPct, sumAmounts, tickEur } from '../lib/money'

import { savingsRate, shiftMonths } from '../domain/planning'
import { monthsBetween } from '../domain/aggregations'

type SortCol = 'date' | 'description' | 'amount'

export function DashboardPage() {
  const { t, i18n } = useTranslation()
  const { data: accountBalances = [], isLoading, isError } = useAccountBalances()
  const { data: categories = [], isError: catError, isLoading: catLoading } = useCategories()
  const { data: worthData = [], isError: worthError, isLoading: worthLoading } = useNetWorthSeries()

  const today = new Date()
  const [period, setPeriod] = useState<PeriodValue>({
    preset: 'current-month',
    custom: rangeForPreset('current-month', today),
  })
  const [accountId, setAccountId] = useState('')
  // Month shared by the Insights picker and the charts below. `pickedMonth`
  // null = fall back to the latest month with expenses. `detailOpen` toggles
  // the drill-in panel without clearing the month the pie/bar follow.
  const [pickedMonth, setPickedMonth] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [sortCol, setSortCol] = useState<SortCol>('amount')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const detailRef = useRef<HTMLDivElement>(null)

  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US'
  const formatMonth = (yyyyMM: string): string => {
    const [y, m] = yyyyMM.split('-').map(Number)
    const label = new Date(y, m - 1, 1).toLocaleDateString(locale, {
      month: 'long',
      year: 'numeric',
    })
    return label.charAt(0).toUpperCase() + label.slice(1)
  }

  const range = period.preset === 'custom' ? period.custom : rangeForPreset(period.preset, today)

  const {
    data: activity = [],
    isLoading: activityLoading,
    isError: activityError,
  } = useActivity(accountId)
  const inRange = (r: typeof range) => activity.filter((tx) => tx.date >= r.from && tx.date <= r.to)
  const transactions = inRange(range)
  const rate = savingsRate(transactions)
  const previous = savingsRate(
    inRange(
      shiftMonths(range, -monthsBetween(range.from.slice(0, 7), range.to.slice(0, 7)).length),
    ),
  )
  const expenseMonths = monthsWithExpenses(transactions)
  const dashMonth = pickedMonth ?? expenseMonths.at(-1) ?? range.to.slice(0, 7)
  const tickMonth = (m: string) =>
    new Date(m + '-01T00:00:00').toLocaleDateString(locale, { month: 'short', year: '2-digit' })
  const selectedRange = dashMonth
    ? { from: `${dashMonth}-01`, to: lastDayOfMonth(dashMonth) }
    : null

  const {
    data: monthTransactions = [],
    isLoading: isLoadingMonth,
    isError: monthError,
  } = useTransactions(
    { ...selectedRange, accountId: accountId || undefined },
    { enabled: detailOpen && !!dashMonth },
  )

  useEffect(() => {
    if (detailOpen && detailRef.current) {
      detailRef.current.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }, [detailOpen, dashMonth])

  const worth = sumAmounts(accountBalances.map((a) => a.balance))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))
  const categoryColor = new Map(categories.map((c) => [c.id, c.color]))
  const categoryIcon = new Map(categories.map((c) => [c.id, c.icon]))

  const barData = incomeVsExpenseByMonth(transactions)
  const totalExpenses = sumAmounts(barData.map((m) => m.expense))
  const totalIncome = sumAmounts(barData.map((m) => m.income))
  const byCategory = expensesByCategory(activity.filter((row) => row.date.startsWith(dashMonth)))
  const total = sumAmounts(byCategory.map((e) => e.total))
  const top = byCategory.slice(0, 5)
  if (byCategory.length > 5)
    top.push({ categoryId: 'other', total: sumAmounts(byCategory.slice(5).map((e) => e.total)) })
  const categoryList = (rows: typeof top) => (
    <ul>
      {rows.map(({ categoryId: id, total: amount }) => (
        <li key={id}>
          <a
            className="flex min-h-11 items-center gap-2 py-2 text-sm hover:underline"
            href={'#/transactions?month=' + dashMonth + '&account=' + accountId + '&category=' + id}
          >
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: categoryColor.get(id) ?? '#8993a2' }}
            />
            <span className="flex-1 truncate">
              {categoryName.get(id) ?? t('common.uncategorized')}
            </span>
            <span className="money-blur">
              {formatEur(amount)} · {formatPct(amount / total)}
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
  const handleSort = (col: SortCol) => {
    if (col === sortCol) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortCol(col)
      setSortDir('desc')
    }
  }

  const sortedTransactions = [...monthTransactions].sort((a, b) => {
    let cmp: number
    if (sortCol === 'date') cmp = a.date.localeCompare(b.date)
    else if (sortCol === 'description') cmp = a.description.localeCompare(b.description, 'it')
    else cmp = a.amount - b.amount
    return sortDir === 'desc' ? -cmp : cmp
  })

  const handleBarClick = (data: { activeLabel?: string | number }) => {
    const month = typeof data?.activeLabel === 'string' ? data.activeLabel : null
    if (!month) return
    if (month === dashMonth && detailOpen) setDetailOpen(false)
    else {
      setPickedMonth(month)
      setDetailOpen(true)
    }
  }

  if (isError || catError || activityError || worthError)
    return (
      <div role="alert">
        {t('tools.loadError')}{' '}
        <button className="btn-secondary" onClick={() => location.reload()}>
          {t('tools.retry')}
        </button>
      </div>
    )
  if (isLoading || catLoading || activityLoading || worthLoading)
    return <p className="text-slate-500 dark:text-slate-400">{t('common.loading')}</p>

  // Fresh account with no data yet: confirm the signup worked and point
  // to the first useful actions instead of showing empty charts.
  if (accountBalances.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h1>
        <section className="card flex flex-col items-center gap-4 p-8 text-center sm:p-12">
          <span
            aria-hidden
            className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-600 text-brand-950 shadow-md"
          >
            <Wallet size={26} />
          </span>
          <h2 className="text-lg font-semibold tracking-tight">{t('dashboard.welcomeTitle')}</h2>
          <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
            {t('dashboard.welcomeBody')}
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Link to="/accounts" className="btn-primary">
              {t('dashboard.welcomeCtaAccounts')}
            </Link>
            <Link to="/transactions" className="btn-secondary">
              {t('dashboard.welcomeCtaImport')}
            </Link>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h1>
        <div className="flex gap-2">
          <a className="btn-primary" href="#/transactions?new=1">
            + {t('transactions.newButton')}
          </a>
          {[-1, 1].map((n) => (
            <button
              key={n}
              aria-label={n < 0 ? t('tools.prev') : t('tools.next')}
              className="btn-secondary min-h-11 min-w-11 px-2"
              onClick={() => {
                setPeriod({
                  preset: 'custom',
                  custom: shiftMonths({ from: range.from, to: range.from }, n),
                })
                setPickedMonth(null)
                setDetailOpen(false)
              }}
            >
              {n < 0 ? '←' : '→'}
            </button>
          ))}
        </div>
      </div>
      <PeriodFilter
        value={period}
        onChange={(v) => {
          setPickedMonth(null)
          setDetailOpen(false)
          setPeriod(v)
        }}
        accounts={accountBalances}
        accountId={accountId}
        onAccountChange={(id) => {
          setPickedMonth(null)
          setDetailOpen(false)
          setAccountId(id)
        }}
      />

      {/* Mobile: one card with three label/value rows. md+: three separate cards with icons. */}
      <div className="card divide-y divide-slate-100 px-4 dark:divide-slate-800 md:grid md:grid-cols-3 md:gap-4 md:divide-y-0 md:border-none md:bg-transparent md:px-0 md:shadow-none dark:md:bg-transparent">
        <div className="flex items-center justify-between gap-3 py-3 md:card md:items-start md:p-5">
          <div className="flex flex-1 items-center justify-between gap-3 md:block">
            <p className="kpi-label">
              {t('dashboard.netWorth')} · {t('tools.global')}
            </p>
            <p className="money-blur text-xl font-bold tracking-tight md:mt-1 md:text-3xl">
              {formatEur(worth)}
            </p>
          </div>
          <span
            aria-hidden
            className="hidden h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 md:flex dark:bg-brand-500/10 dark:text-brand-400"
          >
            <Wallet size={18} />
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 py-3 md:card md:items-start md:p-5">
          <div className="flex flex-1 items-center justify-between gap-3 md:block">
            <p className="kpi-label">{t('dashboard.periodIncome')}</p>
            <p className="text-pos money-blur text-lg font-semibold tracking-tight md:mt-1 md:text-2xl">
              {formatEur(totalIncome)}
            </p>
          </div>
          <span
            aria-hidden
            className="hidden h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 md:flex dark:bg-emerald-500/10 dark:text-emerald-400"
          >
            <ArrowUpRight size={18} />
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 py-3 md:card md:items-start md:p-5">
          <div className="flex flex-1 items-center justify-between gap-3 md:block">
            <p className="kpi-label">{t('dashboard.periodExpense')}</p>
            <p className="text-neg money-blur text-lg font-semibold tracking-tight md:mt-1 md:text-2xl">
              {formatEur(totalExpenses)}
            </p>
          </div>
          <span
            aria-hidden
            className="hidden h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 md:flex dark:bg-rose-500/10 dark:text-rose-400"
          >
            <ArrowDownRight size={18} />
          </span>
        </div>
      </div>

      <MonthlyAveragesRow averages={monthlyAverages(transactions, range, today)} />

      <div className="card flex flex-wrap items-baseline gap-3 p-4">
        <h2>{t('tools.rate')}</h2>
        <strong className="money-blur text-xl">{rate === null ? '—' : formatPct(rate)}</strong>
        <span className="text-sm">
          {t('tools.previous')}{' '}
          <span className="money-blur">{previous === null ? '—' : formatPct(previous)}</span>
        </span>
      </div>
      <InsightsCard
        accountId={accountId}
        month={dashMonth}
        onMonthChange={(m) => {
          if (m < range.from.slice(0, 7) || m > range.to.slice(0, 7))
            setPeriod({ preset: 'custom', custom: { from: m + '-01', to: lastDayOfMonth(m) } })
          setPickedMonth(m)
          setDetailOpen(true)
        }}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold tracking-tight">
            {t('dashboard.netWorthChart')} · {t('tools.global')}
          </h2>
          {!worthData.length ? (
            <p>{t('tools.empty')}</p>
          ) : (
            <div className="money-blur">
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={worthData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tickFormatter={tickMonth}
                    tick={chartTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    width={60}
                    tickFormatter={tickEur}
                    tick={chartTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v) => formatEur(Number(v))}
                    contentStyle={tooltipContentStyle}
                    labelStyle={tooltipLabelStyle}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART.line}
                    strokeWidth={2}
                    name={t('dashboard.patrimony')}
                    dot={worthData.length === 1}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold tracking-tight">
            {t('dashboard.expensesByCategory')}
            {dashMonth && (
              <span className="ml-2 text-xs font-normal text-slate-600 dark:text-slate-400">
                {formatMonth(dashMonth)}
              </span>
            )}
          </h2>
          {!total ? (
            <p>{t('dashboard.noExpenses')}</p>
          ) : (
            <>
              <div className="money-blur">
                <ResponsiveContainer width="100%" height={170}>
                  <PieChart>
                    <Pie
                      data={top}
                      dataKey="total"
                      nameKey="categoryId"
                      innerRadius="68%"
                      paddingAngle={2}
                      stroke="none"
                    >
                      {top.map((e) => (
                        <Cell
                          key={e.categoryId}
                          fill={categoryColor.get(e.categoryId) ?? '#8993a2'}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v, name) => [
                        formatEur(Number(v)),
                        categoryName.get(String(name)) ?? t('tools.other'),
                      ]}
                      contentStyle={tooltipContentStyle}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              {categoryList(byCategory.slice(0, 5))}
              {byCategory.length > 5 && (
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t('tools.other')}{' '}
                    <span className="money-blur">
                      {formatEur(top[5].total)} · {formatPct(top[5].total / total)}
                    </span>
                  </summary>
                  {categoryList(byCategory.slice(5))}
                </details>
              )}
            </>
          )}
        </section>

        <div className="lg:col-span-2 space-y-4">
          <section className="card p-5">
            <h2 className="mb-3 font-semibold tracking-tight">
              {t('dashboard.incomeVsExpense')}
              <span className="ml-2 text-xs font-normal text-slate-600 dark:text-slate-400">
                {t('dashboard.clickBarForDetails')}
              </span>
            </h2>
            {barData.length === 0 ? (
              <p>{t('tools.empty')}</p>
            ) : (
              <div className="money-blur">
                <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={barData} style={{ cursor: 'pointer' }} onClick={handleBarClick}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} vertical={false} />
                    <XAxis
                      dataKey="month"
                      tickFormatter={tickMonth}
                      tick={chartTick}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={60}
                      tickFormatter={tickEur}
                      tick={chartTick}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(v) => formatEur(Number(v))}
                      contentStyle={tooltipContentStyle}
                      labelStyle={tooltipLabelStyle}
                      cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                    />
                    <Legend wrapperStyle={legendStyle} />
                    <Bar
                      fill={CHART.income}
                      dataKey="income"
                      name={t('averages.income')}
                      radius={[4, 4, 0, 0]}
                    >
                      {barData.map((entry) => (
                        <Cell
                          key={entry.month}
                          fill={dashMonth === entry.month ? CHART.incomeActive : CHART.income}
                        />
                      ))}
                    </Bar>
                    <Bar
                      fill={CHART.expense}
                      dataKey="expense"
                      name={t('averages.expense')}
                      radius={[4, 4, 0, 0]}
                    >
                      {barData.map((entry) => (
                        <Cell
                          key={entry.month}
                          fill={dashMonth === entry.month ? CHART.expenseActive : CHART.expense}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {detailOpen && dashMonth && (
            <section ref={detailRef} className="card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold tracking-tight">{formatMonth(dashMonth)}</h2>
                <button
                  onClick={() => setDetailOpen(false)}
                  aria-label={t('dashboard.closeDetail')}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                >
                  ✕
                </button>
              </div>

              {monthError ? (
                <p role="alert">{t('tools.loadError')}</p>
              ) : isLoadingMonth ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">
                      {t('dashboard.expensesByCategory')}
                    </p>
                    {categoryList(byCategory)}
                  </div>

                  <div>
                    <div className="mb-1 flex items-center text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      <button
                        onClick={() => handleSort('date')}
                        className={`w-24 shrink-0 text-left transition-colors hover:text-slate-600 dark:hover:text-slate-300 ${sortCol === 'date' ? 'font-semibold text-slate-700 dark:text-slate-200' : ''}`}
                      >
                        {t('dashboard.dateCol')}{' '}
                        {sortCol === 'date' && (sortDir === 'desc' ? '↓' : '↑')}
                      </button>
                      <button
                        onClick={() => handleSort('description')}
                        className={`flex-1 text-left transition-colors hover:text-slate-600 dark:hover:text-slate-300 ${sortCol === 'description' ? 'font-semibold text-slate-700 dark:text-slate-200' : ''}`}
                      >
                        {t('dashboard.nameCol')}{' '}
                        {sortCol === 'description' && (sortDir === 'desc' ? '↓' : '↑')}
                      </button>
                      <button
                        onClick={() => handleSort('amount')}
                        className={`text-right transition-colors hover:text-slate-600 dark:hover:text-slate-300 ${sortCol === 'amount' ? 'font-semibold text-slate-700 dark:text-slate-200' : ''}`}
                      >
                        {t('dashboard.amountCol')}{' '}
                        {sortCol === 'amount' && (sortDir === 'desc' ? '↓' : '↑')}
                      </button>
                    </div>
                    <ul className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
                      {sortedTransactions.map((tx) => {
                        const icon = tx.category_id ? categoryIcon.get(tx.category_id) : undefined
                        const name = tx.category_id ? categoryName.get(tx.category_id) : undefined
                        return (
                          <li
                            key={tx.id}
                            className="flex items-center justify-between gap-2 border-b border-slate-100 py-1.5 text-sm last:border-0 dark:border-slate-800"
                          >
                            <div className="min-w-0 truncate">
                              <span className="mr-1.5 text-xs text-slate-600 dark:text-slate-400">
                                {tx.date}
                              </span>
                              <span className="font-medium">{tx.description}</span>
                              {name && (
                                <span className="ml-1 text-xs text-slate-600 dark:text-slate-400">
                                  · {icon ? `${icon} ` : ''}
                                  {name}
                                </span>
                              )}
                            </div>
                            <span
                              className={`money-blur shrink-0 font-semibold ${
                                tx.type === 'expense'
                                  ? 'text-neg'
                                  : tx.type === 'income'
                                    ? 'text-pos'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {tx.type === 'expense' ? '-' : tx.type === 'income' ? '+' : '⇄'}
                              {formatEur(tx.amount)}
                            </span>
                          </li>
                        )
                      })}
                      {monthTransactions.length === 0 && (
                        <li className="text-sm text-slate-500 dark:text-slate-400">
                          {t('dashboard.noTransactions')}
                        </li>
                      )}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
