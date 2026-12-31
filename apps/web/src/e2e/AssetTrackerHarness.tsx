import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { useEffect, useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createSampleSnapshot, type AssetAccount, type AssetValuation } from '@kinsen/budget-domain'
import { addDays } from '@kinsen/budget-domain/date-only'
import { BudgetUseCases } from '../application/use-cases/budget-use-cases'
import { budgetRepository } from '../infrastructure/repositories/dexie-budget-repository'
import { budgetRepository as syncBudgetRepository } from '../infrastructure/repositories/api-budget-repository'
import { TransactionForm } from '../features/transactions/TransactionForm'
import { AssetsPage } from '../features/assets/AssetsPage'
import { AssetDetailPage } from '../features/assets/AssetDetailPage'
import { BudgetPage } from '../features/budget/BudgetPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { CommitmentsPage } from '../features/commitments/CommitmentsPage'
import { TransactionsPage } from '../features/transactions/TransactionsPage'
import { ElectricityPage } from '../features/electricity/ElectricityPage'
import { ReportsPage } from '../features/reports/ReportsPage'
import { StatisticsPage } from '../features/statistics/StatisticsPage'
import { AnnualFundsPage } from '../features/annual-funds/AnnualFundsPage'
import { AppShellChrome } from '../shared/components/AppShell'
import { useAssetStore } from '../shared/state/asset-store'
import { useBudgetStore } from '../shared/state/budget-store'
import { useSettingsStore } from '../shared/state/settings-store'
import { formatIdr } from '../shared/format/money'
import { localToday } from '../shared/format/date'

const today = localToday()

const search = new URLSearchParams(window.location.search)
const sidebarPreviewE2E = search.get('sidebar-e2e') === '1'
const workspaceE2E = search.get('workspace-e2e') === '1'
const electricityTrackerE2E = search.get('electricity-tracker-e2e') === '1'
const syncConflictE2E = search.get('sync-conflict-e2e') === '1'
const initialPath = electricityTrackerE2E
  ? '/electricity'
  : sidebarPreviewE2E || search.get('settings-e2e') === '1'
    ? '/settings'
    : search.get('budget-form-e2e') === '1'
      ? '/budget'
      : search.get('assets-seed-e2e') === '1'
        ? '/assets'
      : search.get('annual-funds-e2e') !== null
        ? '/annual-funds'
      : search.get('reports-e2e') === '1'
        ? '/reports'
      : search.get('statistics-e2e') === '1'
        ? '/statistics'
      : search.get('dashboard-e2e') === '1'
        ? '/'
        : search.get('calendar-e2e') === '1'
          ? '/calendar'
          : '/assets'
const budgetUseCases = new BudgetUseCases(budgetRepository)
let initialization: Promise<void> | null = null

/** Several accounts with months of history, so the assets charts and insights have something to show. */
async function seedAssets(): Promise<void> {
  const ago = (days: number) => addDays(today, -days)
  const asset = (id: string, name: string, type: AssetAccount['type'], institution: string, purpose: AssetAccount['purpose'], balanceMode: AssetAccount['balanceMode'], createdDays: number): AssetAccount => ({ id, name, type, institution, purpose, nativeCurrency: 'IDR', balanceMode, createdAt: ago(createdDays) })
  const valuation = (id: string, assetId: string, days: number, valueIdr: number): AssetValuation => ({ id, assetId, asOfDate: ago(days), nativeAmountMinor: valueIdr, nativeCurrency: 'IDR', exchangeRate: '1', rateDate: ago(days), valueIdr, source: 'MANUAL', recordedAt: 1_000 + days })
  const store = useAssetStore.getState()
  const entry = (id: string, assetId: string, days: number, kind: 'OPENING_BALANCE' | 'CREDIT' | 'DEBIT', amountMinor: number) => ({ id, assetId, date: ago(days), kind, amountMinor })
  await store.runMutation((uc) => uc.createAsset(asset('a-bca', 'BCA Checking', 'BANK_ACCOUNT', 'BCA', 'DAILY_CASH', 'LEDGER', 100), { entry: entry('e-bca-0', 'a-bca', 100, 'OPENING_BALANCE', 8_000_000) }))
  await store.runMutation((uc) => uc.createAsset(asset('a-jago', 'Jago Savings', 'BANK_ACCOUNT', 'Jago', 'PROTECTED_SAVINGS', 'LEDGER', 100), { entry: entry('e-jago-0', 'a-jago', 100, 'OPENING_BALANCE', 12_000_000) }))
  await store.runMutation((uc) => uc.createAsset(asset('a-bibit', 'Bibit Reksadana', 'MUTUAL_FUND', 'Bibit', 'INVESTMENT', 'VALUATION', 90), { valuation: valuation('v-bibit-0', 'a-bibit', 90, 20_000_000) }))
  await store.runMutation((uc) => uc.createAsset(asset('a-gold', 'Antam Gold', 'GOLD', 'Pegadaian', 'INVESTMENT', 'VALUATION', 70), { valuation: valuation('v-gold-0', 'a-gold', 70, 15_000_000) }))
  await store.runMutation((uc) => uc.createAsset(asset('a-etf', 'Stockbit ETF', 'STOCK_ETF', 'Stockbit', 'INVESTMENT', 'VALUATION', 40), { valuation: valuation('v-etf-0', 'a-etf', 40, 9_000_000) }))
  for (const v of [valuation('v-bibit-1', 'a-bibit', 60, 21_500_000), valuation('v-bibit-2', 'a-bibit', 45, 21_000_000), valuation('v-gold-1', 'a-gold', 20, 16_200_000), valuation('v-etf-1', 'a-etf', 10, 9_700_000)]) await store.runMutation((uc) => uc.saveValuation(v))
  await store.runMutation((uc) => uc.saveActivity(entry('e-jago-1', 'a-jago', 45, 'CREDIT', 3_000_000)))
  await store.runMutation((uc) => uc.saveActivity(entry('e-bca-1', 'a-bca', 12, 'CREDIT', 2_500_000)))
}

function initializeHarness(): Promise<void> {
  if (!initialization) {
    initialization = (async () => {
      const existing = await budgetRepository.getSnapshot()
      if (!existing.period) await budgetRepository.seedIfEmpty(createSampleSnapshot(today))
      // Spreads spending across the month so the calendar has something to show.
      if (search.get('calendar-e2e') === '1' && !existing.transactions.some((item) => item.id === 'e2e-cal-0')) {
        const month = today.slice(0, 7)
        const rows: Array<[number, string, number, string]> = [[2, 'food', 85_000, 'Lunch'], [2, 'transport', 40_000, 'Ride'], [4, 'food', 310_000, 'Groceries'], [7, 'personal', 650_000, 'Haircut & shoes'], [9, 'food', 120_000, 'Dinner'], [13, 'transport', 200_000, 'Fuel'], [16, 'food', 95_000, 'Cafe'], [21, 'personal', 1_250_000, 'Headphones'], [24, 'food', 70_000, 'Lunch'], [27, 'transport', 55_000, 'Ride'], ...Array.from({ length: 9 }, (_, i): [number, string, number, string] => [2, i % 2 ? 'food' : 'personal', 20_000 + i * 5_000, `Extra purchase ${i + 1}`])]
        for (const [index, [day, categoryId, amount, description]] of rows.entries()) {
          await budgetRepository.saveTransaction({ id: `e2e-cal-${index}`, description, categoryId, amount, date: `${month}-${String(day).padStart(2, '0')}` })
        }
      }
      // Repeats a few expenses over past months so the statistics have trends to show.
      if (search.get('statistics-e2e') === '1' && !existing.transactions.some((item) => item.id === 'e2e-stat-0')) {
        const rows: Array<[string, number, string, number]> = [['food', 45_000, 'Lunch', 3], ['transport', 60_000, 'Ride', 5], ['food', 380_000, 'Groceries', 8], ['personal', 550_000, 'Clothes', 26]]
        for (let day = 0; day < 150; day += 1) {
          for (const [categoryId, amount, description, every] of rows) {
            if (day % every === 1) await budgetRepository.saveTransaction({ id: `e2e-stat-${description}-${day}`, description, categoryId, amount: amount + (day % 7) * 9_000, date: addDays(today, -day) })
          }
        }
        await budgetRepository.saveTransaction({ id: 'e2e-stat-0', description: 'Rent', categoryId: 'home', amount: 3_000_000, date: `${today.slice(0, 7)}-01`, plannedExpenseId: 'rent', plannedOccurrenceDate: `${today.slice(0, 7)}-01` })
      }
      // `annual-funds-e2e=seeded` adds yearly bills so the list has rows; plain `1` shows the empty state.
      if (search.get('annual-funds-e2e') === 'seeded' && !existing.plannedExpenses.some((item) => item.id === 'e2e-yearly-insurance')) {
        const yearly = (id: string, name: string, days: number, amount: number) => ({ id: `e2e-yearly-${id}`, name, categoryId: 'home', amount, dueDate: addDays(today, days), cadence: 'YEARLY' as const })
        for (const expense of [yearly('insurance', 'Car insurance', -12, 4_800_000), yearly('tax', 'Vehicle tax', 45, 2_400_000), yearly('school', 'School fees', 160, 9_000_000), yearly('eid', 'Eid', 290, 6_000_000)]) await budgetRepository.savePlannedExpense(expense)
      }
      // Pushes Food & groceries past its allocation so the over-budget recovery flow can be exercised.
      if (search.get('over-budget-e2e') === '1' && !existing.transactions.some((item) => item.id === 'e2e-over-budget')) {
        await budgetRepository.saveTransaction({ id: 'e2e-over-budget', description: 'Team dinner', categoryId: 'food', amount: 3_000_000, date: today })
        await budgetRepository.saveTransaction({ id: 'e2e-over-budget-2', description: 'Flight change fee', categoryId: 'transport', amount: 1_600_000, date: today })
      }
      const [snapshot, overview] = await Promise.all([
        budgetUseCases.getSnapshot(),
        budgetUseCases.getOverview(today),
      ])
      useBudgetStore.setState({
        status: 'ready',
        snapshot,
        overview,
        error: null,
        saving: false,
        syncStatus: 'LOCAL',
        runMutation: async (operation) => {
          useBudgetStore.setState({ saving: true, error: null })
          try {
            await operation(budgetUseCases)
            const [nextSnapshot, nextOverview] = await Promise.all([
              budgetUseCases.getSnapshot(),
              budgetUseCases.getOverview(today),
            ])
            useBudgetStore.setState({ snapshot: nextSnapshot, overview: nextOverview, status: 'ready', error: null })
          } catch (reason) {
            useBudgetStore.setState({ error: reason instanceof Error ? reason.message : 'Test budget update failed.' })
            throw reason
          } finally {
            useBudgetStore.setState({ saving: false })
          }
        },
      })
      await useAssetStore.getState().initialize()
      if (search.get('assets-seed-e2e') === '1' && !useAssetStore.getState().data.assets.length) await seedAssets()
      // Runs the real API sync against the seeded local copy, so a rejected sample import can reach the decision prompt.
      if (syncConflictE2E) void syncBudgetRepository.seedIfEmpty(createSampleSnapshot(today))
    })().finally(() => { initialization = null })
  }
  return initialization
}

function AssetTrackerFlow() {
  const overview = useBudgetStore((state) => state.overview)
  const snapshot = useBudgetStore((state) => state.snapshot)
  const [expenseOpen, setExpenseOpen] = useState(false)
  if (!overview || !snapshot) return null
  return (
    <>
      <section className="e2e-budget-regression" aria-label="Budget regression checks">
        <span>Safe to Spend</span>
        <output data-testid="safe-to-spend" data-value={overview.safeToSpendToday}>{formatIdr(overview.safeToSpendToday)}</output>
        <output data-testid="actual-spent" data-value={overview.actualSpent}>{formatIdr(overview.actualSpent)}</output>
        <output data-testid="transaction-count" data-value={snapshot.transactions.length}>{snapshot.transactions.length} budget transactions</output>
        <Button label="Open test expense" variant="secondary" type="button" onClick={() => setExpenseOpen(true)} />
      </section>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/commitments" element={<CommitmentsPage />} />
        <Route path="/activity" element={<TransactionsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/statistics" element={<StatisticsPage />} />
        <Route path="/annual-funds" element={<AnnualFundsPage />} />
        <Route path="/budget" element={workspaceE2E ? <BudgetPage /> : <Stack className="page-content"><BudgetPage /></Stack>} />
        <Route path="/settings" element={workspaceE2E ? <SettingsPage /> : <Stack className="page-content"><SettingsPage /></Stack>} />
        <Route path="/assets" element={<AssetsPage />} />
        <Route path="/assets/:assetId" element={<AssetDetailPage />} />
      </Routes>
      <TransactionForm open={expenseOpen} onClose={() => setExpenseOpen(false)} />
    </>
  )
}

export function AssetTrackerHarness() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const layoutDensity = useSettingsStore((state) => state.layoutDensity)
  const playfulMotion = useSettingsStore((state) => state.playfulMotion)
  useEffect(() => {
    let active = true
    if (sidebarPreviewE2E || electricityTrackerE2E) {
      setReady(true)
      return () => { active = false }
    }
    void initializeHarness().then(() => {
      if (active) setReady(true)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'The local test budget could not be prepared.')
    })
    return () => { active = false }
  }, [])
  if (error) return <main className="load-error-state" role="alert">{error}</main>
  if (electricityTrackerE2E) {
    return (
      <MemoryRouter initialEntries={[initialPath]}>
        <AppShellChrome
          layoutDensity={layoutDensity}
          playfulMotion={playfulMotion}
          online
          syncStatus="LOCAL"
          error={null}
          onRetry={() => window.location.reload()}
          accountControl={<Stack><span className="sr-only">Test account</span></Stack>}>
          <Stack className="page-content">
            <Routes>
              <Route path="/electricity" element={<ElectricityPage />} />
            </Routes>
          </Stack>
        </AppShellChrome>
      </MemoryRouter>
    )
  }
  if (!ready) return <main className="auth-loading" role="status">Preparing local asset test…</main>
  if (sidebarPreviewE2E) {
    return (
      <MemoryRouter initialEntries={[initialPath]}>
        <AppShellChrome
          layoutDensity={layoutDensity}
          playfulMotion={playfulMotion}
          online
          syncStatus="LOCAL"
          error={null}
          onRetry={() => window.location.reload()}
          accountControl={<Stack><span className="sr-only">Test account</span></Stack>}>
          <Stack className="page-content sidebar-preview-content">
            <p className="eyebrow">SHELL NAVIGATION</p>
            <h1>Choose a destination</h1>
            <p className="page-description">Use the resizable rail or command search to navigate.</p>
          </Stack>
        </AppShellChrome>
      </MemoryRouter>
    )

  }
  if (workspaceE2E) {
    return (
      <MemoryRouter initialEntries={[initialPath]}>
        <AppShellChrome
          layoutDensity={layoutDensity}
          playfulMotion={playfulMotion}
          online
          syncStatus="LOCAL"
          error={null}
          onRetry={() => window.location.reload()}
          accountControl={<Stack><span className="sr-only">Test account</span></Stack>}>
          <Stack className="page-content"><AssetTrackerFlow /></Stack>
        </AppShellChrome>
      </MemoryRouter>
    )
  }
  return <MemoryRouter initialEntries={[initialPath]}><main><AssetTrackerFlow /></main></MemoryRouter>
}
