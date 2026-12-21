import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import { localToday } from '../../shared/format/date'
import { useBudgetStore } from '../../shared/state/budget-store'
import { CategoryExpensesPage, categoryExpensesPath } from './CategoryExpensesPage'

beforeEach(() => {
  const snapshot = createSampleSnapshot(localToday())
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, localToday()) })
})
afterEach(() => { cleanup(); useBudgetStore.setState(useBudgetStore.getInitialState(), true) })

const renderAt = (url: string) => render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/reports/category/:categoryId" element={<CategoryExpensesPage />} /></Routes></MemoryRouter>)

describe('CategoryExpensesPage', () => {
  it('lists only that category’s expenses for the range', () => {
    const snapshot = useBudgetStore.getState().snapshot!
    const target = snapshot.categories.find((category) => snapshot.transactions.some((item) => item.categoryId === category.id))!
    renderAt(categoryExpensesPath(target.id, 'ALL', '2026-01-01', '2026-01-02', false))
    expect(screen.getByRole('heading', { name: target.name, level: 1 })).toBeInTheDocument()
    for (const item of snapshot.transactions.filter((tx) => tx.categoryId === target.id)) expect(screen.getAllByText(item.description).length).toBeGreaterThan(0)
    for (const item of snapshot.transactions.filter((tx) => tx.categoryId !== target.id)) expect(screen.queryByText(item.description)).not.toBeInTheDocument()
  })
  it('says so when the category does not exist', () => {
    renderAt('/reports/category/nope')
    expect(screen.getByText('Category not found')).toBeInTheDocument()
  })
})
