import userEvent from '@testing-library/user-event'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { calculateOverview, createSampleSnapshot } from '@kinsen/budget-domain'
import type { DateOnly } from '@kinsen/budget-domain'
import { useAssetStore } from '../../shared/state/asset-store'
import { useBudgetStore } from '../../shared/state/budget-store'
import { DashboardPage } from './DashboardPage'

const today = '2026-11-19' as DateOnly
afterEach(() => cleanup())

it('shows the five biggest categories and expands to the rest', async () => {
  const base = createSampleSnapshot(today)
  const template = base.categories[0]!
  const extra = ['Gym', 'Pets', 'Gifts'].map((name, index) => ({ ...template, id: `extra-${index}`, name, allocation: 0 }))
  const snapshot = { ...base, categories: [...base.categories, ...extra] }
  useBudgetStore.setState({ status: 'ready', snapshot, overview: calculateOverview(snapshot, today) })
  useAssetStore.setState({ status: 'ready', data: { assets: [], assetEntries: [], valuations: [], liabilities: [], liabilityEntries: [] } })
  render(<MemoryRouter><DashboardPage /></MemoryRouter>)

  const region = screen.getByRole('region', { name: 'Category pulse' })
  expect(region.querySelectorAll('.category-pulse')).toHaveLength(5)
  const toggle = screen.getByRole('button', { name: 'Show 3 more' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  await userEvent.setup().click(toggle)
  expect(region.querySelectorAll('.category-pulse')).toHaveLength(8)
  expect(screen.getByRole('button', { name: 'Show fewer' }).getAttribute('aria-expanded')).toBe('true')
})
