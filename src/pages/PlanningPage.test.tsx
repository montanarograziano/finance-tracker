import { render, screen, fireEvent, within } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import PlanningPage from './PlanningPage'
const mutate = vi.hoisted(() => vi.fn())
vi.mock('../data/hooks', () => ({
  useAccountBalances: () => ({ data: [{ id: 'a', balance: 450, name: 'Checking' }] }),
  useCategories: () => ({ data: [{ id: 'c', type: 'expense', name: 'Food' }] }),
  useRecurringRules: () => ({ data: [] }),
  useInvestments: () => ({ data: [{ id: 'i', name: 'ETF', cost_basis: 200, current_value: 250 }] }),
  useTransactions: () => ({
    data: [{ category_id: 'c', amount: 60, type: 'expense', date: '2020-01-01' }],
  }),
}))
vi.mock('../data/plans', () => ({
  usePlans: () => ({ data: [{ id: 'p', category_id: 'c', amount: 100, kind: 'budget' }] }),
  useExceptions: () => ({ data: [] }),
  usePlanChange: () => ({ mutate }),
}))
it('shows monthly spending, returns and reconciliation and submits a savings goal', () => {
  render(<PlanningPage />)
  expect(screen.getByRole('progressbar')).toHaveValue(60)
  expect(screen.getByText(/25%/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText(/Saldo estratto/), { target: { value: '475' } })
  expect(screen.getByRole('status')).toHaveTextContent('25,00')
  const selector = screen.getByRole('combobox', { name: /Budget, obiettivi/ })
  fireEvent.change(selector, { target: { value: 'goal' } })
  const form = selector.closest('form')!
  fireEvent.change(within(form).getByLabelText(/Descrizione/i), { target: { value: 'Trip' } })
  fireEvent.change(within(form).getByLabelText(/Data obiettivo/i), {
    target: { value: '2028-01-01' },
  })
  fireEvent.change(within(form).getByLabelText(/Importo/i), { target: { value: '900' } })
  fireEvent.submit(form)
  expect(mutate).toHaveBeenCalledWith(
    {
      table: 'plans',
      values: {
        kind: 'goal',
        account_id: 'a',
        target_date: '2028-01-01',
        amount: '900',
        label: 'Trip',
      },
    },
    expect.anything(),
  )
})
