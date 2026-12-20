import { render, screen } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { ImportTransactions } from './ImportTransactions'
const state = vi.hoisted(() => ({ isFetching: true, isError: false, data: [] }))
vi.mock('../data/hooks', () => ({
  useTransactions: () => state,
  useImportTransactions: () => ({}),
}))

it('requires a completed history check before choosing a file', () => {
  const form = <ImportTransactions accounts={[]} categories={[]} onClose={vi.fn()} />
  const view = render(form)
  const file = view.container.querySelector('input[type=file]')
  expect(file).toBeDisabled()
  state.isFetching = false
  state.isError = true
  view.rerender(<ImportTransactions accounts={[]} categories={[]} onClose={vi.fn()} />)
  expect(file).toBeDisabled()
  expect(screen.getByRole('alert')).toBeInTheDocument()
  state.isError = false
  view.rerender(<ImportTransactions accounts={[]} categories={[]} onClose={vi.fn()} />)
  expect(file).toBeEnabled()
})
