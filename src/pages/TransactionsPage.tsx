import { lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExpenseSlider } from '../components/ExpenseSlider'

import { TransactionForm } from '../components/TransactionForm'
import type { TransactionInput } from '../data/transactions'
import {
  useRestoreTransaction,
  useCategorize,
  useAccounts,
  useCategories,
  useCreateRecurringException,
  useCreateTransaction,
  useDeleteTransaction,
  useTransactions,
  useUpdateTransaction,
} from '../data/hooks'
import { runningExpenseTotals } from '../domain/aggregations'
import { signedAmount } from '../domain/balances'
import {
  filterTransactions,
  isoDate,
  lastDayOfMonth,
  rangeForPreset,
  type PeriodPreset,
} from '../domain/filters'

import { shiftMonths } from '../domain/planning'
import { useAuth } from '../auth/useAuth'
import { usePlans } from '../data/plans'
import { SearchSelect } from '../components/SearchSelect'
import { formatEur } from '../lib/money'
import type { Transaction, TransactionType } from '../lib/types'

const ImportTransactions = lazy(() =>
  import('../components/ImportTransactions').then((m) => ({ default: m.ImportTransactions })),
)
type PresetChoice = PeriodPreset | 'all' | 'custom'

export function TransactionsPage() {
  const { t } = useTranslation()
  const { data: accounts = [], isError: accountError, isLoading: accountLoading } = useAccounts()
  const {
    data: categories = [],
    isError: categoryError,
    isLoading: categoryLoading,
  } = useCategories()
  const createTransaction = useCreateTransaction()
  const updateTransaction = useUpdateTransaction()
  const deleteTransaction = useDeleteTransaction()
  const createRecurringException = useCreateRecurringException()

  const key = 'filters:' + useAuth().session?.user.id
  const plans = usePlans()
  const restore = useRestoreTransaction()
  const bulk = useCategorize()
  const [deleted, setDeleted] = useState<Transaction | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const [params] = useState(() => {
    const q = new URLSearchParams(location.hash.split('?')[1])
    if (q.has('month') || q.has('new')) return q
    try {
      return new URLSearchParams(sessionStorage.getItem(key) ?? '')
    } catch {
      return q
    }
  })
  const month = params.get('month') ?? ''
  const drill = /^[0-9]{4}-(0[1-9]|1[012])$/.test(month)
  const today = new Date()
  const saved = params.get('preset')
  const [preset, setPreset] = useState<PresetChoice>(
    drill
      ? 'custom'
      : saved === 'custom' ||
          saved === 'all' ||
          saved === 'last-3-months' ||
          saved === 'current-year'
        ? saved
        : 'current-month',
  )
  const [customFrom, setCustomFrom] = useState(() =>
    drill
      ? month + '-01'
      : params.get('from') || isoDate(new Date(today.getFullYear(), today.getMonth(), 1)),
  )
  const [customTo, setCustomTo] = useState(() =>
    drill ? lastDayOfMonth(month) : params.get('to') || isoDate(today),
  )
  const [accountId, setAccountId] = useState(() => {
    const id = params.get('account') ?? ''
    return /^[a-f0-9-]{36}$/i.test(id) ? id : ''
  })
  const [categoryId, setCategoryId] = useState(params.get('category') ?? '')
  const savedType = params.get('type')
  const [type, setType] = useState<'' | TransactionType>(
    savedType === 'expense' || savedType === 'income' || savedType === 'transfer' ? savedType : '',
  )
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [showForm, setShowForm] = useState(params.has('new'))
  const [showImport, setShowImport] = useState(false)

  useEffect(() => {
    try {
      sessionStorage.setItem(
        key,
        new URLSearchParams({
          preset,
          account: accountId,
          category: categoryId,
          type,
          from: customFrom,
          to: customTo,
        }).toString(),
      )
    } catch {
      /* Storage is optional. */
    }
  }, [key, preset, accountId, categoryId, type, customFrom, customTo])
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const categoryById = new Map(categories.map((c) => [c.id, c]))

  const range =
    preset === 'all'
      ? undefined
      : preset === 'custom'
        ? { from: customFrom, to: customTo }
        : rangeForPreset(preset, today)

  const {
    data: transactions = [],
    isLoading,
    isError,
  } = useTransactions({
    from: range?.from,
    to: range?.to,
    accountId: accountId || undefined,
  })

  const filtered = filterTransactions(transactions, {
    categoryId: categoryId || undefined,
    type: type || undefined,
    search: search || undefined,
  })

  const offset = Math.min(page, Math.max(0, Math.ceil(filtered.length / 50) - 1)) * 50
  const visible = filtered.slice(offset, offset + 50)
  const chosen = visible.filter((tx) => selected.includes(tx.id))
  const runningExpenses = runningExpenseTotals(filtered).slice(offset, offset + 50)
  const goMonth = (n: number) => {
    const next = shiftMonths(
      { from: range?.from ?? isoDate(today), to: range?.from ?? isoDate(today) },
      n,
    )
    setPreset('custom')
    setCustomFrom(next.from)
    setCustomTo(next.to)
  }

  const hasExpenses = visible.some((tx) => tx.type === 'expense')

  const listRef = useRef<HTMLUListElement>(null)
  const [listHeight, setListHeight] = useState(0)
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return

    const measure = () => setListHeight(el.getBoundingClientRect().height)
    measure()
    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [isLoading, accountLoading, categoryLoading])

  const onSubmit = (input: TransactionInput) => {
    const close = () => {
      setShowForm(false)
      setEditing(null)
    }
    if (!editing) {
      createTransaction.mutate(input, { onSuccess: close })
      return
    }
    const ruleId = editing.recurring_rule_id
    updateTransaction.mutate(
      { id: editing.id, input },
      {
        onSuccess: () => {
          if (ruleId)
            createRecurringException.mutate({
              ruleId,
              occurrenceDate: editing.date,
              action: 'modified',
            })
          close()
        },
      },
    )
  }

  const onDelete = (tx: Transaction) => {
    if (window.confirm(t('transactions.confirmDelete', { name: tx.description }))) {
      deleteTransaction.mutate(tx.id, { onSuccess: () => setDeleted(tx) })
    }
  }

  const onSkipOccurrence = (tx: Transaction) => {
    if (!tx.recurring_rule_id) return
    if (!window.confirm(t('transactions.confirmSkip', { name: tx.description }))) return
    createRecurringException
      .mutateAsync({
        ruleId: tx.recurring_rule_id,
        occurrenceDate: tx.date,
        action: 'skip',
      })
      .then(() => deleteTransaction.mutate(tx.id))
      .catch(console.error)
  }

  const amountBadge = (tx: Transaction) => {
    if (tx.type === 'transfer') {
      return (
        <span className="money-blur font-semibold text-slate-500 dark:text-slate-400">
          ⇄ {formatEur(tx.amount)}
        </span>
      )
    }
    const value = signedAmount(tx.account_id, tx)
    return (
      <span className={`money-blur font-semibold ${value < 0 ? 'text-neg' : 'text-pos'}`}>
        {formatEur(value)}
      </span>
    )
  }

  if (isError || accountError || categoryError)
    return (
      <p role="alert">
        {t('tools.loadError')}{' '}
        <button className="btn-secondary" onClick={() => location.reload()}>
          {t('tools.retry')}
        </button>
      </p>
    )
  if (isLoading || accountLoading || categoryLoading)
    return <p className="text-slate-500 dark:text-slate-400">{t('common.loading')}</p>

  return (
    <div className="space-y-6">
      {[
        bulk,
        restore,
        createTransaction,
        updateTransaction,
        deleteTransaction,
        createRecurringException,
      ].some((m) => m.isError) && <p role="alert">{t('tools.saveError')}</p>}
      {deleted && (
        <div role="status">
          {deleted.description}{' '}
          <button
            className="btn-secondary"
            disabled={restore.isPending}
            onClick={() => restore.mutate(deleted, { onSuccess: () => setDeleted(null) })}
          >
            {t('tools.undo')}
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">{t('transactions.title')}</h1>
        <div className="flex gap-2">
          <button
            onClick={() => {
              setShowForm(false)
              setShowImport(true)
            }}
            className="btn-secondary"
          >
            {t('transactions.importButton')}
          </button>
          <button
            onClick={() => {
              setEditing(null)
              setShowImport(false)
              setShowForm(true)
            }}
            className="btn-primary"
          >
            {t('transactions.newButton')}
          </button>
        </div>
      </div>

      {showImport && (
        <ImportTransactions
          accounts={accounts}
          categories={categories}
          onClose={() => setShowImport(false)}
        />
      )}

      {showForm && (
        <TransactionForm
          saving={createTransaction.isPending || updateTransaction.isPending}
          key={editing?.id ?? 'new'}
          matches={plans.data?.filter((p) => p.kind === 'match')}
          accounts={accounts}
          categories={categories}
          initial={editing ?? undefined}
          onSubmit={onSubmit}
          onCancel={() => {
            setShowForm(false)
            setEditing(null)
          }}
        />
      )}

      <div className="flex flex-wrap gap-2">
        {[-1, 1].map((n) => (
          <button
            className="btn-secondary"
            key={n}
            onClick={() => {
              goMonth(n)
              setPage(0)
              setSelected([])
            }}
          >
            {n < 0 ? t('tools.prev') : t('tools.next')}
          </button>
        ))}
      </div>
      <div
        onChangeCapture={() => {
          setPage(0)
          setSelected([])
        }}
        className="grid grid-cols-2 items-end gap-2 md:grid-cols-5"
      >
        <select
          aria-label={t('transactions.periodLabel')}
          value={preset}
          onChange={(e) => setPreset(e.target.value as PresetChoice)}
          className="input"
        >
          <option value="current-month">{t('transactions.currentMonth')}</option>
          <option value="last-3-months">{t('transactions.last3Months')}</option>
          <option value="current-year">{t('transactions.currentYear')}</option>
          <option value="all">{t('transactions.all')}</option>
          <option value="custom">{t('transactions.custom')}</option>
        </select>
        <SearchSelect
          items={accounts}
          value={accountId}
          label={t('transactions.accountLabel')}
          all={t('transactions.allAccounts')}
          onChange={setAccountId}
        />
        <SearchSelect
          items={categories}
          value={categoryId}
          label={t('transactions.categoryLabel')}
          all={t('transactions.allCategories')}
          onChange={setCategoryId}
        />
        <select
          aria-label={t('transactions.typeLabel')}
          value={type}
          onChange={(e) => setType(e.target.value as '' | TransactionType)}
          className="input"
        >
          <option value="">{t('transactions.allTypes')}</option>
          <option value="expense">{t('transactions.expenseType')}</option>
          <option value="income">{t('transactions.incomeType')}</option>
          <option value="transfer">{t('transactions.transferType')}</option>
        </select>
        <input
          aria-label={t('transactions.searchLabel')}
          placeholder={t('transactions.searchPlaceholder')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input col-span-2 md:col-span-1"
        />
      </div>

      {preset === 'custom' && (
        <div className="card flex flex-wrap items-center gap-1.5 self-start px-3 py-2 text-sm">
          <span className="text-slate-400 dark:text-slate-500 text-xs">
            {t('transactions.fromLabel')}
          </span>
          <input
            aria-label={t('transactions.fromLabel')}
            type="month"
            value={customFrom.slice(0, 7)}
            onChange={(e) => {
              if (!e.target.value) return
              setSelected([])
              setPage(0)
              setCustomFrom(`${e.target.value}-01`)
              if (e.target.value > customTo.slice(0, 7)) setCustomTo(lastDayOfMonth(e.target.value))
            }}
            className="border-none bg-transparent text-sm outline-none"
          />
          <span className="text-slate-300 dark:text-slate-600 mx-1">→</span>
          <span className="text-slate-400 dark:text-slate-500 text-xs">
            {t('transactions.toLabel')}
          </span>
          <input
            aria-label={t('transactions.toLabel')}
            type="month"
            min={customFrom.slice(0, 7)}
            value={customTo.slice(0, 7)}
            onChange={(e) => {
              if (e.target.value) {
                setSelected([])
                setPage(0)
                setCustomTo(lastDayOfMonth(e.target.value))
              }
            }}
            className="border-none bg-transparent text-sm outline-none"
          />
        </div>
      )}

      {chosen.length > 0 && (
        <form
          className="flex flex-wrap gap-2 items-center"
          onSubmit={(e) => {
            e.preventDefault()
            const category = categoryById.get(String(new FormData(e.currentTarget).get('category')))
            if (category && chosen.every((tx) => tx.type === category.type))
              bulk.mutate(
                { ids: chosen.map((tx) => tx.id), category },
                { onSuccess: () => setSelected([]) },
              )
          }}
        >
          {chosen.length}
          <select required name="category" aria-label={t('tools.bulk')} className="input sm:w-auto">
            <option value="">{t('tools.bulk')}</option>
            {categories
              .filter((c) => c.type === chosen[0].type)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
          <button className="btn-primary" disabled={bulk.isPending}>
            {t('transactionForm.save')}
          </button>
        </form>
      )}
      {filtered.length > 50 && (
        <div className="flex gap-3 items-center">
          <button
            aria-label={t('tools.back')}
            className="btn-secondary"
            disabled={!offset}
            onClick={() => {
              setPage(offset / 50 - 1)
              setSelected([])
            }}
          >
            ←
          </button>
          {offset + 1}–{offset + visible.length} / {filtered.length}
          <button
            aria-label={t('tools.forward')}
            className="btn-secondary"
            disabled={offset + 50 >= filtered.length}
            onClick={() => {
              setPage(offset / 50 + 1)
              setSelected([])
            }}
          >
            →
          </button>
        </div>
      )}
      <div className="flex items-start gap-2">
        <ul ref={listRef} className="min-w-0 flex-1 space-y-2">
          {visible.map((tx) => {
            const category = tx.category_id ? categoryById.get(tx.category_id) : undefined
            return (
              <li
                key={tx.id}
                className="card flex flex-wrap items-center justify-between gap-3 p-4 transition-shadow hover:shadow-sm"
              >
                {tx.type !== 'transfer' && !tx.recurring_rule_id && (
                  <input
                    type="checkbox"
                    aria-label={t('tools.bulk') + ' ' + tx.description}
                    disabled={!!chosen.length && chosen[0].type !== tx.type}
                    checked={selected.includes(tx.id)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, tx.id]
                          : selected.filter((id) => id !== tx.id),
                      )
                    }
                  />
                )}
                <div className="min-w-0 flex-1 basis-36">
                  <p className="truncate font-medium">
                    {tx.description}
                    {tx.recurring_rule_id && (
                      <span
                        className="ml-1.5 text-xs text-brand-500 dark:text-brand-400"
                        title={t('nav.recurring')}
                      >
                        🔄
                      </span>
                    )}
                  </p>
                  <p className="truncate text-sm text-slate-500 dark:text-slate-400">
                    {tx.date} · {accountName.get(tx.account_id)}
                    {tx.type === 'transfer' &&
                      tx.transfer_to_account_id &&
                      ` → ${accountName.get(tx.transfer_to_account_id)}`}
                    {category && (
                      <>
                        {' · '}
                        <span
                          aria-hidden
                          className="inline-block h-2 w-2 rounded-full align-middle"
                          style={{ backgroundColor: category.color }}
                        />{' '}
                        {category.name}
                      </>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {amountBadge(tx)}
                  <button
                    onClick={() => {
                      window.scrollTo(0, 0)
                      setEditing(tx)
                      setShowForm(true)
                    }}
                    className="text-sm font-medium text-brand-600 transition-colors hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
                  >
                    {t('transactions.editBtn')}
                  </button>
                  {tx.recurring_rule_id && (
                    <button
                      onClick={() => onSkipOccurrence(tx)}
                      className="text-sm font-medium text-amber-600 transition-colors hover:text-amber-700 dark:text-amber-500 dark:hover:text-amber-400"
                    >
                      {t('transactions.skipBtn')}
                    </button>
                  )}
                  <button
                    onClick={() => onDelete(tx)}
                    className="text-sm font-medium text-rose-600 transition-colors hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
                  >
                    {t('transactions.deleteBtn')}
                  </button>
                </div>
              </li>
            )
          })}
          {filtered.length === 0 && (
            <li className="card p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              {t('transactions.noTransactions')}
            </li>
          )}
        </ul>
        {hasExpenses && (
          <ExpenseSlider
            key={offset + ':' + visible.length}
            count={visible.length}
            runningExpenses={runningExpenses}
            listHeight={listHeight}
          />
        )}
      </div>
    </div>
  )
}
