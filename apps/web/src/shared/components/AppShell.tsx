import { AppShell as AstryxAppShell } from '@astryxdesign/core/AppShell'
import { Button } from '@astryxdesign/core/Button'
import { CommandPalette, CommandPaletteInput } from '@astryxdesign/core/CommandPalette'
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Kbd } from '@astryxdesign/core/Kbd'
import { Link } from '@astryxdesign/core/Link'
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav'
import { Stack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Text } from '@astryxdesign/core/Text'
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav'
import { createStaticSource } from '@astryxdesign/core/Typeahead'
import { UserButton, useAuth } from '@clerk/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { matchPath, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { ReminderNotifier } from '../../features/reminders/ReminderNotifier'
import { useBudgetStore } from '../state/budget-store'
import { useAssetStore } from '../state/asset-store'
import type { SyncStatus } from '../../infrastructure/repositories/api-budget-repository'
import { budgetRepository } from '../../infrastructure/repositories/api-budget-repository'
import { setClerkTokenProvider } from '../../infrastructure/api/clerk-token-provider'
import { Icon, type IconName } from './Icon'
import { Celebration } from './Celebration'
import { TransactionForm } from '../../features/transactions/TransactionForm'
import { SyncConflictBanner } from './SyncConflictBanner'
import { useQuickAddStore } from '../state/quick-add-store'
import { colorModeOptions, defaultMobileNavIds, useSettingsStore, type ColorMode } from '../state/settings-store'
import { localToday } from '../format/date'

type Destination = {
  id: string
  to: string
  label: string
  icon: IconName
  keywords: string[]
}

const destinations: Destination[] = [
  { id: 'overview', to: '/', label: 'Overview', icon: 'overview', keywords: ['home', 'dashboard'] },
  { id: 'calendar', to: '/calendar', label: 'Calendar', icon: 'calendar', keywords: ['schedule', 'month'] },
  { id: 'commitments', to: '/commitments', label: 'Commitments', icon: 'commitments', keywords: ['bills', 'recurring'] },
  { id: 'subscriptions', to: '/subscriptions', label: 'Subscriptions', icon: 'commitments', keywords: ['netflix', 'spotify', 'renewals'] },
  { id: 'annual-funds', to: '/annual-funds', label: 'Annual funds', icon: 'wallet', keywords: ['dana tahunan', 'sinking', 'insurance', 'tax', 'school', 'eid', 'yearly'] },
  { id: 'activity', to: '/activity', label: 'Activity', icon: 'activity', keywords: ['transactions', 'spending'] },
  { id: 'reports', to: '/reports', label: 'Reports', icon: 'activity', keywords: ['export', 'csv', 'pdf', 'summary', 'spending'] },
  { id: 'statistics', to: '/statistics', label: 'Statistics', icon: 'activity', keywords: ['trends', 'analysis', 'insights', 'monthly', 'habits', 'spending'] },
  { id: 'assets', to: '/assets', label: 'Assets', icon: 'assets', keywords: ['accounts', 'net worth'] },
  { id: 'electricity', to: '/electricity', label: 'PLN Token Tracker', icon: 'electricity', keywords: ['pln', 'token', 'electricity', 'meter', 'kwh'] },
  { id: 'split-bill', to: '/split-bill', label: 'Split bill', icon: 'wallet', keywords: ['share', 'friends', 'dinner', 'tip', 'tax'] },
  { id: 'loan-calculator', to: '/loan-calculator', label: 'Loan calculator', icon: 'assets', keywords: ['installment', 'cicilan', 'interest', 'kpr', 'mortgage'] },
  { id: 'installment-simulation', to: '/installment-simulation', label: 'Simulasi cicilan', icon: 'commitments', keywords: ['installment', 'cicilan', 'kredit', 'paylater', 'dp', 'tenor'] },
  { id: 'savings-goal', to: '/savings-goal', label: 'Savings goal', icon: 'wallet', keywords: ['target', 'save', 'goal', 'tabungan'] },
  { id: 'budget', to: '/budget', label: 'Budget settings', icon: 'wallet', keywords: ['budget', 'categories']},
  { id: 'settings', to: '/settings', label: 'Settings', icon: 'settings', keywords: ['preferences', 'appearance'] },
  { id: 'account', to: '/account', label: 'Account settings', icon: 'account', keywords: ['profile', 'account'] },
  { id: 'changelog', to: '/changelog', label: 'Changelog', icon: 'sparkles', keywords: ['whats new', 'release', 'version', 'updates'] },
]

/** Destinations a user can pin to the mobile bottom bar (Account stays in More). */
export const mobileNavOptions = destinations.filter((destination) => destination.id !== 'account' && destination.id !== 'changelog').map(({ id, label, icon }) => ({ id, label, icon }))

const destinationsById = new Map(destinations.map((destination) => [destination.id, destination]))

type RouteCommand = {
  id: string
  label: string
  icon: IconName
  auxiliaryData: { group: string; to: string; keywords: string[] }
}

function SearchGlyph() {
  return <Icon name="search" style={{ width: 'var(--spacing-4)', height: 'var(--spacing-4)' }} />
}

function AppearanceGlyph() {
  return <Icon name="appearance" style={{ width: 'var(--spacing-5)', height: 'var(--spacing-5)' }} />
}

function syncSummary(status: SyncStatus, online: boolean): string {
  if (!online) return 'Offline'
  if (status === 'SYNCING') return 'Syncing'
  if (status === 'PENDING') return 'Sync pending'
  if (status === 'NEEDS_DECISION') return 'Needs decision'
  if (status === 'ERROR') return 'Sync failed'
  if (status === 'NOT_ALLOWED') return 'No server access'
  return status === 'SYNCED' ? 'Synced' : 'Saved locally'
}

function syncLabel(status: SyncStatus, online: boolean): string {
  if (!online) return status === 'PENDING' ? 'Offline · changes queued on this device' : 'Offline · saved on this device'
  if (status === 'SYNCING') return 'Checking for updates'
  if (status === 'SYNCED') return 'Saved and synced'
  if (status === 'PENDING') return 'Saved here · waiting to sync'
  if (status === 'NEEDS_DECISION') return 'Sync needs your decision · nothing changed yet'
  if (status === 'ERROR') return 'Sync failed · local copy saved'
  if (status === 'NOT_ALLOWED') return 'This account cannot use this server · saved on this device only'
  return 'Saved on this device'
}

function routeMatches(pathname: string, to: string, end = false): boolean {
  return matchPath({ path: to, end }, pathname) !== null
}

type SidebarSection = {
  id: string
  title: string
  subtitle: string
  icon: IconName
  destinationIds: string[]
}

/**
 * Two-level navigation. The rail on the left is always collapsed and switches
 * sections; the pane beside it lists that section's destinations. Rows stay one
 * level deep: a section is a label plus sibling links, never a collapsible
 * parent with nested children.
 */
const sidebarSections: [SidebarSection, ...SidebarSection[]] = [
  { id: 'overview', title: 'Overview', subtitle: 'Daily plan and review', icon: 'overview', destinationIds: ['overview', 'calendar', 'commitments', 'subscriptions', 'annual-funds', 'activity', 'reports', 'statistics'] },
  { id: 'portfolio', title: 'Portfolio', subtitle: 'Accounts and net worth', icon: 'assets', destinationIds: ['assets'] },
  { id: 'apps', title: 'Apps', subtitle: 'Extra tools', icon: 'electricity', destinationIds: ['electricity', 'split-bill', 'loan-calculator', 'installment-simulation', 'savings-goal'] },
  { id: 'manage', title: 'Manage', subtitle: 'Preferences and settings', icon: 'settings', destinationIds: ['settings', 'budget'] },
]

function sidebarSectionDestinations(section: SidebarSection): Destination[] {
  return section.destinationIds.map((destinationId) => {
    const destination = destinationsById.get(destinationId)
    if (!destination) throw new Error(`Unknown shell navigation destination: ${destinationId}`)
    return destination
  })
}

/** The section that owns the current route, or undefined when nothing matches. */
function sidebarSectionForPathname(pathname: string): SidebarSection | undefined {
  return sidebarSections.find((section) =>
    sidebarSectionDestinations(section).some((destination) =>
      routeMatches(pathname, destination.to, destination.to === '/'),
    ),
  )
}

const otherPagesGroup = 'Other pages'

// Sidebar sections order the palette groups so results read like the nav; destinations
// no section lists (Account settings) close the list under one heading.
const sectionDestinationIds = new Set(sidebarSections.flatMap((section) => section.destinationIds))
const routeCommands: RouteCommand[] = [
  ...sidebarSections.flatMap((section) => sidebarSectionDestinations(section).map((destination) => ({ destination, group: section.title }))),
  ...destinations
    .filter((destination) => !sectionDestinationIds.has(destination.id))
    .map((destination) => ({ destination, group: otherPagesGroup })),
].map(({ destination: { id, label, icon, to, keywords }, group }) => ({
  id,
  label,
  icon,
  auxiliaryData: { group, to, keywords },
}))

const routeCommandSource = createStaticSource(routeCommands, {
  keywords: (command) => command.auxiliaryData.keywords,
})
const routeByCommandId = new Map(routeCommands.map((command) => [command.id, command.auxiliaryData.to]))

/**
 * Measures the active item inside a container and publishes its box as CSS variables
 * (`--indicator-x/y/w/h`), so one pseudo-element indicator can glide between items.
 * `ready` stays false until the first measurement so the indicator never animates in
 * from the origin.
 */
function useSlidingIndicator<T extends HTMLElement>(activeKey: string | undefined, itemSelector: string) {
  const containerRef = useRef<T>(null)
  const [ready, setReady] = useState(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const measure = () => {
      const active = container.querySelector<HTMLElement>(itemSelector)
      if (!active) {
        container.style.removeProperty('--indicator-w')
        setReady(false)
        return
      }
      container.style.setProperty('--indicator-x', `${active.offsetLeft}px`)
      container.style.setProperty('--indicator-y', `${active.offsetTop}px`)
      container.style.setProperty('--indicator-w', `${active.offsetWidth}px`)
      container.style.setProperty('--indicator-h', `${active.offsetHeight}px`)
      setReady(true)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [activeKey, itemSelector])

  return { containerRef, ready }
}

function AppNavRail({
  activeSectionId,
  onSelect,
}: {
  activeSectionId: string
  onSelect: (sectionId: string) => void
}) {
  const { pathname } = useLocation()
  const { containerRef, ready } = useSlidingIndicator<HTMLElement>(activeSectionId, '.app-nav-rail-item[data-active="true"]')
  return (
    <Stack as="nav" ref={containerRef} className="app-nav-rail" data-indicator-ready={ready ? 'true' : undefined} gap={2} aria-label="Sections">
      {sidebarSections.map((section) => {
        const isActive = section.id === activeSectionId
        return (
          <button
            key={section.id}
            type="button"
            className="app-nav-rail-item"
            aria-current={isActive ? 'true' : undefined}
            data-active={isActive ? 'true' : undefined}
            onClick={() => onSelect(section.id)}>
            <Stack direction="vertical" hAlign="center" gap={1} className="app-nav-rail-item-content">
              <Icon name={section.icon} size={18} aria-hidden="true" />
              <Text type="supporting" className="app-nav-rail-label">{section.title}</Text>
            </Stack>
          </button>
        )
      })}
      <Link
        href="/changelog"
        className="app-nav-rail-item app-nav-rail-footer"
        aria-label={`Changelog, version ${__APP_VERSION__}`}
        aria-current={routeMatches(pathname, '/changelog') ? 'page' : undefined}>
        <Stack direction="vertical" hAlign="center" gap={1} className="app-nav-rail-item-content">
          <Icon name="sparkles" size={18} aria-hidden="true" />
          <Text type="supporting" className="app-nav-rail-label" data-testid="rail-version">{__APP_VERSION__}</Text>
        </Stack>
      </Link>
    </Stack>
  )
}

const paneCollapsedStorageKey = 'kinsen-shell-nav-pane-collapsed'

/**
 * Collapse state is owned here, so the pane can restyle itself and drop its
 * heading while collapsed; Astryx persists the pane width under `autoSaveId`.
 */
function readPaneCollapsed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(paneCollapsedStorageKey) === 'true'
  } catch {
    return false
  }
}

function savePaneCollapsed(isCollapsed: boolean) {
  try {
    window.localStorage.setItem(paneCollapsedStorageKey, String(isCollapsed))
  } catch {
    // Storage can be unavailable (private mode, quota): collapse stays session-only.
  }
}

function AppSidebarPane({ section }: { section: SidebarSection }) {
  const location = useLocation()
  const [paneCollapsed, setPaneCollapsed] = useState(readPaneCollapsed)

  function handleCollapseChange(nextCollapsed: boolean) {
    setPaneCollapsed(nextCollapsed)
    savePaneCollapsed(nextCollapsed)
  }

  return (
    <SideNav
      aria-label="Primary navigation"
      className="app-side-nav"
      data-sidebar-collapsed={paneCollapsed ? 'true' : 'false'}
      resizable={{
        defaultWidth: 260,
        minWidth: 200,
        maxWidth: 400,
        autoSaveId: 'kinsen-shell-nav-pane',
        isCollapsed: paneCollapsed,
        onCollapseChange: handleCollapseChange,
      }}
      topContent={paneCollapsed ? undefined : (
        <Stack key={section.id} gap={0} className="app-side-nav-heading">
          <Text type="large" weight="semibold" display="block">{section.title}</Text>
          <Text type="supporting" display="block">{section.subtitle}</Text>
        </Stack>
      )}>
      <SideNavSection key={section.id} className="app-side-nav-section" title={section.title} isHeaderHidden>
        {sidebarSectionDestinations(section).map((destination) => (
          <SideNavItem
            key={destination.id}
            href={destination.to}
            label={destination.label}
            icon={<Icon name={destination.icon} size={19} />}
            isSelected={routeMatches(location.pathname, destination.to, destination.to === '/')}
          />
        ))}
      </SideNavSection>
    </SideNav>
  )
}

export function AppSidebar() {
  const location = useLocation()
  const routedSectionId = sidebarSectionForPathname(location.pathname)?.id
  const [activeSectionId, setActiveSectionId] = useState(routedSectionId ?? sidebarSections[0].id)
  const activeSection = sidebarSections.find((section) => section.id === activeSectionId) ?? sidebarSections[0]

  // The route owns the pane: any route change re-derives it, so a rail click only
  // moves the pane until the next navigation. Keyed on the pathname, not on the
  // derived id, so returning to an earlier section still pulls the pane back.
  useEffect(() => {
    if (routedSectionId) setActiveSectionId(routedSectionId)
  }, [location.pathname, routedSectionId])

  return (
    <Stack direction="horizontal" gap={0} className="app-nav-split">
      <AppNavRail activeSectionId={activeSection.id} onSelect={setActiveSectionId} />
      <AppSidebarPane section={activeSection} />
    </Stack>
  )
}

// The centered "New expense" button sits between these two groups, so More stays the last slot.
const mobileNavSplit = 2

function pinnedDestinations(ids: readonly string[]): Destination[] {
  const pinned = ids.flatMap((id) => destinationsById.get(id) ?? [])
  return pinned.length > 0 ? pinned : defaultMobileNavIds.flatMap((id) => destinationsById.get(id) ?? [])
}

function MobileNavItem({ destination, pathname }: { destination: Destination; pathname: string }) {
  return (
    <Link
      href={destination.to}
      className="mobile-navigation-item"
      aria-label={destination.label}
      aria-current={routeMatches(pathname, destination.to, destination.to === '/') ? 'page' : undefined}>
      <Icon name={destination.icon} aria-hidden="true" />
    </Link>
  )
}

function MobileNavigation() {
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  const [expenseOpen, setExpenseOpen] = useState(false)
  // Mounted on first use and then kept, so the sheet can play its slide-out transition on close.
  const [expenseMounted, setExpenseMounted] = useState(false)
  const quickAdd = useQuickAddStore((state) => state.action)
  const navigationRef = useRef<HTMLElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  const mobileNavIds = useSettingsStore((state) => state.mobileNavIds)
  const mobilePrimaryDestinations = useMemo(() => pinnedDestinations(mobileNavIds), [mobileNavIds])
  const mobileSecondaryDestinations = useMemo(() => destinations.filter((destination) => !mobilePrimaryDestinations.includes(destination)), [mobilePrimaryDestinations])
  const secondaryActive = mobileSecondaryDestinations.some((destination) => routeMatches(pathname, destination.to))
  const activeNavKey = `${pathname}|${mobilePrimaryDestinations.map((destination) => destination.id).join(',')}`
  const { containerRef: barRef, ready: indicatorReady } = useSlidingIndicator<HTMLElement>(
    activeNavKey,
    '.mobile-navigation-item[aria-current="page"], .mobile-navigation-more[data-active="true"]',
  )

  useEffect(() => {
    setMoreOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!moreOpen) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !navigationRef.current?.contains(event.target)) setMoreOpen(false)
    }
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMoreOpen(false)
      moreButtonRef.current?.focus()
    }
    const widerScreen = window.matchMedia('(min-width: 1024px)')
    const dismissOnResize = () => {
      if (widerScreen.matches) setMoreOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissOnEscape)
    widerScreen.addEventListener('change', dismissOnResize)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissOnEscape)
      widerScreen.removeEventListener('change', dismissOnResize)
    }
  }, [moreOpen])

  return (
    <Stack as="nav" ref={navigationRef} className="mobile-navigation" aria-label="Mobile navigation" gap={0}>
      {moreOpen && (
        <Stack as="section" id="mobile-more-navigation" className="mobile-more-navigation" gap={2} aria-label="More destinations">
          {mobileSecondaryDestinations.map((destination, index) => (
            <Link
              key={destination.id}
              href={destination.to}
              className="mobile-more-link"
              style={{ '--stagger': index } as CSSProperties}
              aria-current={routeMatches(pathname, destination.to) ? 'page' : undefined}>
              <Icon name={destination.icon} aria-hidden="true" />
              <Text>{destination.label}</Text>
            </Link>
          ))}
        </Stack>
      )}
      <Stack ref={barRef} direction="horizontal" className="mobile-navigation-bar" data-indicator-ready={indicatorReady ? 'true' : undefined} gap={2}>
        {mobilePrimaryDestinations.slice(0, mobileNavSplit).map((destination) => <MobileNavItem key={destination.id} destination={destination} pathname={pathname} />)}
        <IconButton
          label={quickAdd?.label ?? 'New expense'}
          variant="primary"
          className="mobile-navigation-add"
          icon={<Icon name="plus" size={24} aria-hidden="true" />}
          onClick={() => {
            setMoreOpen(false)
            if (quickAdd) { quickAdd.onAdd(); return }
            setExpenseMounted(true); setExpenseOpen(true)
          }}
        />
        {mobilePrimaryDestinations.slice(mobileNavSplit).map((destination) => <MobileNavItem key={destination.id} destination={destination} pathname={pathname} />)}
        <IconButton
          ref={moreButtonRef}
          label="More"
          variant="ghost"
          className="mobile-navigation-item mobile-navigation-more"
          icon={<Icon name="more" aria-hidden="true" />}
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? 'mobile-more-navigation' : undefined}
          data-active={secondaryActive ? 'true' : undefined}
          onClick={() => setMoreOpen((open) => !open)} />
      </Stack>
      {expenseMounted && <TransactionForm open={expenseOpen} onClose={() => setExpenseOpen(false)} />}
    </Stack>
  )
}

export function AppShellChrome({
  layoutDensity,
  playfulMotion,
  backdropStyle = 'plain',
  online,
  syncStatus,
  error,
  onRetry,
  accountControl,
  children,
}: {
  layoutDensity: string
  playfulMotion: boolean
  backdropStyle?: string
  online: boolean
  syncStatus: SyncStatus
  error: string | null
  onRetry: () => void
  accountControl: ReactNode
  children: ReactNode
}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const navigationType = useNavigationType()
  const colorMode = useSettingsStore((state) => state.colorMode)
  const setColorMode = useSettingsStore((state) => state.setColorMode)
  const currentPage = destinations.find((destination) => routeMatches(pathname, destination.to, destination.to === '/'))?.label
  const hasSyncProblem = syncStatus === 'NEEDS_DECISION' || syncStatus === 'ERROR' || syncStatus === 'NOT_ALLOWED'
  const displayedSyncLabel = syncLabel(syncStatus, online)
  const displayedSyncSummary = syncSummary(syncStatus, online)
  const displayedSyncVariant = hasSyncProblem ? 'error' : !online || syncStatus === 'PENDING' || syncStatus === 'SYNCING' ? 'warning' : 'success'
  const previousPathname = useRef(pathname)
  const appShellRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const shell = appShellRef.current
    if (!shell) return

    // Astryx places its resize separator beside SideNav's <nav>; name their shared panel
    // without enclosing the shell's top-level banner or main landmark.
    const nameSidebarPanel = () => {
      const panel = shell.querySelector<HTMLElement>('.astryx-app-shell-sidenav')
      if (!panel) return

      if (!panel.hasAttribute('role')) panel.setAttribute('role', 'complementary')
      const role = panel.getAttribute('role')
      if ((role === 'complementary' || role === 'region') && !panel.hasAttribute('aria-label')) {
        panel.setAttribute('aria-label', 'Workspace navigation')
      }
    }

    nameSidebarPanel()
    const observer = new MutationObserver(nameSidebarPanel)
    observer.observe(shell, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])


  useEffect(() => {
    if (previousPathname.current === pathname) return
    previousPathname.current = pathname
    const main = document.querySelector<HTMLElement>('.app-frame [role="main"]')
    if (!main) return
    if (pathname !== '/activity' || navigationType !== 'POP') main.scrollTop = 0
    main.focus({ preventScroll: true })
  }, [pathname, navigationType])
  const openCommandPalette = () => setIsPaletteOpen(true)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setIsPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <>
      <Stack className="app-workspace" gap={0}>
        <AstryxAppShell
          ref={appShellRef}
          className={`app-frame${layoutDensity === 'compact' ? ' is-compact' : ''}${playfulMotion ? '' : ' is-motion-reduced'}`}
          data-backdrop={backdropStyle === 'plain' ? undefined : backdropStyle}
          height="fill"
          variant="elevated"
          contentPadding={0}
          mobileNav={{ hasToggle: false, breakpoint: 'lg' }}
          banner={error && <Stack direction="horizontal" gap={3} className="global-error" role="alert"><Icon name="warning" size={18} /><span>{error}</span><Button label="Retry" variant="secondary" type="button" onClick={onRetry} /></Stack>}
          topNav={
            <TopNav
              label="Application top bar"
              className="app-top-nav"
              heading={<TopNavHeading heading="kinsen." headingHref="/" logo={<span className="brand-mark" aria-hidden="true"><span>K</span><i /></span>} />}
              startContent={<Text type="label" className="topbar-page-title">{currentPage}</Text>}
              endContent={
                <Stack direction="horizontal" gap={2} vAlign="center" className="app-topbar-controls">
                  <Stack direction="horizontal" gap={2} vAlign="center" className="topbar-status" role="status" aria-live="polite">
                    <StatusDot label={displayedSyncLabel} variant={displayedSyncVariant} />
                    <Text type="supporting" className="topbar-status-copy" aria-hidden="true">{displayedSyncSummary}</Text>
                  </Stack>
                  <Stack direction="horizontal" vAlign="center" className="app-command-search">
                    <Button
                      className="app-command-search-desktop"
                      label="Search pages and commands"
                      size="sm"
                      variant="ghost"
                      icon={<SearchGlyph />}
                      endContent={<Kbd keys="mod+k" />}
                      onClick={openCommandPalette}>
                      Search
                    </Button>
                    <IconButton
                      className="app-command-search-mobile"
                      label="Search pages and commands"
                      tooltip="Search pages and commands"
                      variant="ghost"
                      icon={<SearchGlyph />}
                      onClick={openCommandPalette}
                    />
                  </Stack>
                  <DropdownMenu
                    button={{ label: 'Appearance', tooltip: `Appearance: ${colorMode}`, variant: 'ghost', size: 'md', isIconOnly: true, icon: <AppearanceGlyph />, className: 'topbar-appearance' }}
                    hasChevron={false}
                    menuWidth="max-content"
                    alignment="end">
                    <DropdownMenuRadioGroup label="Color mode" value={colorMode} onChange={(value) => setColorMode(value as ColorMode)}>
                      {colorModeOptions.map((option) => <DropdownMenuRadioItem key={option.value} value={option.value} label={option.label} />)}
                    </DropdownMenuRadioGroup>
                  </DropdownMenu>
                  <Stack direction="horizontal" vAlign="center" className="topbar-account">{accountControl}</Stack>
                </Stack>
              }
            />
          }
          sideNav={<AppSidebar />}>
          <SyncConflictBanner />
          {children}
        </AstryxAppShell>
        <MobileNavigation />
      </Stack>
      <Celebration />
      <CommandPalette
        isOpen={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        input={
          <CommandPaletteInput
            placeholder="Search pages…"
            endContent={
              <IconButton
                className="command-palette-close"
                label="Close search"
                tooltip="Close search"
                variant="ghost"
                icon={<Icon name="close" size={18} />}
                onClick={() => setIsPaletteOpen(false)}
              />
            }
          />
        }
        searchSource={routeCommandSource}
        renderItem={(command) => {
          const isCurrent = routeMatches(pathname, command.auxiliaryData.to, command.auxiliaryData.to === '/')
          return (
            <Stack direction="horizontal" vAlign="center" gap={3} className="command-palette-page">
              <Icon name={command.icon} size={18} aria-hidden="true" />
              <Text className="command-palette-page-label">{command.label}</Text>
              {isCurrent && <Text type="supporting" className="command-palette-page-current">Current page</Text>}
            </Stack>
          )
        }}
        emptySearchText={
          <Stack gap={1} hAlign="center">
            <Text weight="semibold">No matching pages</Text>
            <Text type="supporting">Try a page name, such as Activity or Assets.</Text>
          </Stack>
        }
        label="Search pages and commands"
        onValueChange={(commandId) => {
          const destination = routeByCommandId.get(commandId)
          if (destination) navigate(destination)
        }}
      />
    </>
  )
}

export function AppShell() {
  const { pathname } = useLocation()
  // Settings manages two independent scroll columns instead of scrolling as one page.
  const isSettingsRoute = routeMatches(pathname, '/settings')
  const initialize = useBudgetStore((state) => state.initialize)
  const initializeAssets = useAssetStore((state) => state.initialize)
  const error = useBudgetStore((state) => state.error)
  const syncStatus = useBudgetStore((state) => state.syncStatus)
  const { getToken } = useAuth()
  const [online, setOnline] = useState(() => navigator.onLine)
  const layoutDensity = useSettingsStore((state) => state.layoutDensity)
  const playfulMotion = useSettingsStore((state) => state.playfulMotion)
  const backdropStyle = useSettingsStore((state) => state.backdropStyle)

  useEffect(() => {
    setClerkTokenProvider(getToken)
    void (async () => {
      await initialize()
      await initializeAssets()
    })()
    const setConnection = () => setOnline(navigator.onLine)
    window.addEventListener('online', setConnection)
    window.addEventListener('offline', setConnection)
    return () => {
      setClerkTokenProvider(null)
      window.removeEventListener('online', setConnection)
      window.removeEventListener('offline', setConnection)
    }
  }, [getToken, initialize, initializeAssets])
  // The overview is calculated for one date: recalculate when the day changes (at midnight, or on return to a tab left open overnight).
  useEffect(() => {
    let timer: number | undefined
    const refreshIfNewDay = () => {
      const { overview, status } = useBudgetStore.getState()
      if (status === 'ready' && overview && overview.today !== localToday()) void useBudgetStore.getState().refresh().catch(() => undefined)
    }
    const scheduleMidnight = () => {
      const now = new Date()
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
      timer = window.setTimeout(() => { refreshIfNewDay(); scheduleMidnight() }, nextMidnight.getTime() - now.getTime())
    }
    const onVisible = () => { if (document.visibilityState === 'visible') refreshIfNewDay() }
    scheduleMidnight()
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
  useEffect(() => budgetRepository.subscribeAccountDataChanges(() => {
    void useBudgetStore.getState().refresh().catch(() => undefined)
    void useAssetStore.getState().refresh().catch(() => undefined)
  }), [])

  return (
    <AppShellChrome
      layoutDensity={layoutDensity}
      playfulMotion={playfulMotion}
      backdropStyle={backdropStyle}
      online={online}
      syncStatus={syncStatus}
      error={error}
      onRetry={() => void initialize()}
      accountControl={<UserButton />}>
      <ReminderNotifier />
      <Stack className="page-content" data-scroll-panels={isSettingsRoute ? 'true' : undefined}><Outlet /></Stack>
    </AppShellChrome>
  )
}
