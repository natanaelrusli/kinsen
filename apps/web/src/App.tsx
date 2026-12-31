import { Button } from '@astryxdesign/core/Button'
import { Component, lazy, Suspense, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { ClerkLoaded, ClerkLoading, Show, SignInButton, SignUpButton, UserButton, useAuth } from '@clerk/react'
import { AppShell } from './shared/components/AppShell'
import { RouteSkeleton } from './shared/components/RouteSkeleton'
import { UpdatePrompt } from './shared/components/UpdatePrompt'
import { disconnectMcpBridge } from './infrastructure/mcp/browser-bridge'
import { startDocumentSync } from './shared/sync/document-sync'
import { openStorageForAccount, storageAccountId } from './shared/storage-scope'
import { restartApp } from './shared/restart-app'
// Imported up front (not with their lazy pages) so every synced document is registered before syncing starts.
import './features/subscriptions/subscription-store'
import './features/settings/bank-email-config'
import './shared/state/settings-store'

const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage').then(({ DashboardPage }) => ({ default: DashboardPage })))
const ReportsPage = lazy(() => import('./features/reports/ReportsPage').then(({ ReportsPage }) => ({ default: ReportsPage })))
const CategoryExpensesPage = lazy(() => import('./features/reports/CategoryExpensesPage').then(({ CategoryExpensesPage }) => ({ default: CategoryExpensesPage })))
const StatisticsPage = lazy(() => import('./features/statistics/StatisticsPage').then(({ StatisticsPage }) => ({ default: StatisticsPage })))
const CalendarPage = lazy(() => import('./features/calendar/CalendarPage').then(({ CalendarPage }) => ({ default: CalendarPage })))
const CommitmentsPage = lazy(() => import('./features/commitments/CommitmentsPage').then(({ CommitmentsPage }) => ({ default: CommitmentsPage })))
const AnnualFundsPage = lazy(() => import('./features/annual-funds/AnnualFundsPage').then(({ AnnualFundsPage }) => ({ default: AnnualFundsPage })))
const SubscriptionsPage = lazy(() => import('./features/subscriptions/SubscriptionsPage').then(({ SubscriptionsPage }) => ({ default: SubscriptionsPage })))
const TransactionsPage = lazy(() => import('./features/transactions/TransactionsPage').then(({ TransactionsPage }) => ({ default: TransactionsPage })))
const BudgetPage = lazy(() => import('./features/budget/BudgetPage').then(({ BudgetPage }) => ({ default: BudgetPage })))
const AssetsPage = lazy(() => import('./features/assets/AssetsPage').then(({ AssetsPage }) => ({ default: AssetsPage })))
const AssetDetailPage = lazy(() => import('./features/assets/AssetDetailPage').then(({ AssetDetailPage }) => ({ default: AssetDetailPage })))
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then(({ SettingsPage }) => ({ default: SettingsPage })))
const AccountSettingsPage = lazy(() => import('./features/account/AccountSettingsPage').then(({ AccountSettingsPage }) => ({ default: AccountSettingsPage })))
const ChangelogPage = lazy(() => import('./features/changelog/ChangelogPage').then(({ ChangelogPage }) => ({ default: ChangelogPage })))
const SplitBillPage = lazy(() => import('./features/tools/ToolPages').then(({ SplitBillPage }) => ({ default: SplitBillPage })))
const LoanCalculatorPage = lazy(() => import('./features/tools/ToolPages').then(({ LoanCalculatorPage }) => ({ default: LoanCalculatorPage })))
const InstallmentSimulationPage = lazy(() => import('./features/tools/ToolPages').then(({ InstallmentSimulationPage }) => ({ default: InstallmentSimulationPage })))
const SavingsGoalPage = lazy(() => import('./features/tools/ToolPages').then(({ SavingsGoalPage }) => ({ default: SavingsGoalPage })))
const ElectricityPage = lazy(() => import('./features/electricity/ElectricityPage').then(({ ElectricityPage }) => ({ default: ElectricityPage })))

type BudgetAccess = 'checking' | 'allowed' | 'storage-unavailable'

function SignInScreen() {
  const returnTo = window.location.pathname + window.location.search
  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><span>K</span><i /></span>
          <span className="brand-name">kinsen<span>.</span></span>
        </div>
        <p className="eyebrow">A CLEARER DAILY PLAN</p>
        <h1 id="auth-title">Your money, in focus.</h1>
        <p className="auth-description">Sign in to access your personal budget. Your browser keeps a local copy for offline use.</p>
        <div className="auth-actions">
          <SignUpButton mode="modal" forceRedirectUrl={returnTo}>
            <Button label="Create your account" className="button button-primary" variant="primary" type="button" />
          </SignUpButton>
          <SignInButton mode="modal" forceRedirectUrl={returnTo}>
            <Button label="Sign in" className="button button-outline" variant="secondary" type="button" />
          </SignInButton>
        </div>
        <p className="auth-note">Every account has its own private budget.</p>
      </section>
    </main>
  )
}

function AppSplash() {
  return (
    <main className="auth-loading" role="status">
      <div className="auth-splash">
        <svg className="splash-logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
          <rect className="splash-logo-tile" width="64" height="64" rx="20" />
          <path className="splash-logo-k" d="M17 19h7v12l12-12h9L31 33l15 13h-10L24 35v11h-7z" />
          <circle className="splash-logo-ring" cx="48" cy="17" r="5" />
          <circle className="splash-logo-dot" cx="48" cy="17" r="5" />
        </svg>
        <p className="splash-wordmark" aria-hidden="true">kinsen.</p>
        <p className="auth-splash-caption">Loading your budget…</p>
      </div>
    </main>
  )
}

function AccountNotice({ title, message }: { title: string; message: string }) {
  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="account-notice-title">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><span>K</span><i /></span>
          <span className="brand-name">kinsen<span>.</span></span>
        </div>
        <p className="eyebrow">ACCOUNT ACCESS</p>
        <h1 id="account-notice-title">{title}</h1>
        <p className="auth-description">{message}</p>
        <div className="auth-actions"><UserButton /></div>
      </section>
    </main>
  )
}

function AccountGate() {
  const { isLoaded, userId } = useAuth()
  const [access, setAccess] = useState<BudgetAccess>('checking')

  useEffect(() => {
    if (!isLoaded || !userId) {
      setAccess('checking')
      return
    }

    const storage = openStorageForAccount(userId)
    if (storage === 'reload') {
      setAccess('checking')
      restartApp()
      return
    }
    setAccess(storage === 'ready' ? 'allowed' : 'storage-unavailable')
  }, [isLoaded, userId])

  if (!isLoaded || access === 'checking') return <AppSplash />
  if (access === 'storage-unavailable') {
    return <AccountNotice title="Browser storage is unavailable." message="Enable local browser storage to securely open this offline budget." />
  }

  // Clerk can switch accounts between renders, before the effect above has run.
  if (userId !== storageAccountId()) return <AppSplash />

  return <BudgetApplication />
}
class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="load-error-state" role="alert" aria-labelledby="route-load-error-title">
        <h2 id="route-load-error-title">This page could not be loaded</h2>
        <p>Check your connection, then reload to try again.</p>
        <Button label="Reload page" className="button button-secondary" variant="secondary" type="button" onClick={() => window.location.reload()} />
      </section>
    )
  }
}

function RouteContent() {
  const location = useLocation()
  return <RouteErrorBoundary key={location.pathname}><Suspense fallback={<RouteSkeleton />}><Outlet /></Suspense></RouteErrorBoundary>
}


function BudgetApplication() {
  const { userId } = useAuth()
  useEffect(() => disconnectMcpBridge, [userId])
  useEffect(() => startDocumentSync(), [userId])

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route element={<RouteContent />}>
            <Route index element={<DashboardPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="commitments" element={<CommitmentsPage />} />
            <Route path="annual-funds" element={<AnnualFundsPage />} />
            <Route path="subscriptions" element={<SubscriptionsPage />} />
            <Route path="activity" element={<TransactionsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="reports/category/:categoryId" element={<CategoryExpensesPage />} />
            <Route path="statistics" element={<StatisticsPage />} />
            <Route path="budget" element={<BudgetPage />} />
            <Route path="assets" element={<AssetsPage />} />
            <Route path="assets/:assetId" element={<AssetDetailPage />} />
            <Route path="electricity" element={<ElectricityPage />} />
            <Route path="split-bill" element={<SplitBillPage />} />
            <Route path="loan-calculator" element={<LoanCalculatorPage />} />
            <Route path="installment-simulation" element={<InstallmentSimulationPage />} />
            <Route path="savings-goal" element={<SavingsGoalPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="changelog" element={<ChangelogPage />} />
            <Route path="account" element={<AccountSettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export function App() {
  return (
    <>
      <UpdatePrompt />
      <ClerkLoading><AppSplash /></ClerkLoading>
      <ClerkLoaded>
        <Show when="signed-out"><SignInScreen /></Show>
        <Show when="signed-in"><AccountGate /></Show>
      </ClerkLoaded>
    </>
  )
}
