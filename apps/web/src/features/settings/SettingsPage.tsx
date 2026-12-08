import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList'
import { Switch } from '@astryxdesign/core/Switch'
import { Selector } from '@astryxdesign/core/Selector'
import { Button } from '@astryxdesign/core/Button'
import { Stack } from '@astryxdesign/core/Stack'
import { Heading, Text } from '@astryxdesign/core/Text'
import type { KeyboardEvent } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon, type IconName } from '../../shared/components/Icon'
import { useIsMobile } from '../../shared/hooks/use-is-mobile'
import { backdropStyleOptions, cheerToneOptions, colorModeOptions, cornerStyleOptions, dashboardSectionOptions, headingStyleOptions, maxMobileNavItems, moneyStyleOptions, sidebarWidthOptions, surfaceStyleOptions, themeColorOptions, useSettingsStore } from '../../shared/state/settings-store'
import { ReminderSettings } from './ReminderSettings'
import { DefaultAccountSettings, SpendingAverageSettings } from './ExpenseSettings'
import { MobileNavEditor } from './MobileNavEditor'
import { BankEmailSettings } from './BankEmailSettings'
import { ExportSettings } from '../export/ExportSettings'
import { BackupSettings } from '../backup/BackupSettings'
import { formatIdr } from '../../shared/format/money'
import { useBudgetStore } from '../../shared/state/budget-store'
import { defaultEssentialIds } from '@kinsen/budget-domain'

type SettingsCategory = { value: string; label: string; description: string; icon: IconName }

const categoryGroups: { heading: string; items: SettingsCategory[] }[] = [
  { heading: 'Appearance', items: [
    { value: 'appearance', label: 'Theme & colors', description: 'Color mode, accent color, and surface palette.', icon: 'appearance' },
    { value: 'typography', label: 'Typography & shape', description: 'Heading fonts, corner style, and how amounts are shown.', icon: 'receipt' },
    { value: 'backdrop', label: 'Backdrop', description: 'Decorative patterns behind your workspace.', icon: 'activity' },
  ] },
  { heading: 'Workspace', items: [
    { value: 'layout', label: 'Layout & motion', description: 'Adjust spacing and interaction effects.', icon: 'settings' },
    { value: 'dashboard', label: 'Dashboard', description: 'Choose the sections on your Overview.', icon: 'overview' },
    { value: 'expenses', label: 'Expenses', description: 'Choose the account new expenses are paid from.', icon: 'wallet' },
    { value: 'calendar', label: 'Calendar', description: 'Set up your preferred calendar week.', icon: 'calendar' },
    { value: 'mobile-nav', label: 'Mobile navigation', description: 'Pick the pages pinned to the bottom bar.', icon: 'settings' },
  ] },
  { heading: 'Feedback', items: [
    { value: 'reminders', label: 'Reminders', description: 'Bills, renewals and PLN token alerts.', icon: 'activity' },
    { value: 'pace', label: 'Weekly pace', description: 'A gentle weekly view of days within your daily number.', icon: 'activity' },
    { value: 'celebrations', label: 'Celebrations', description: 'Little bursts and messages when you save an expense.', icon: 'check' },
  ] },
  { heading: 'Data', items: [
    { value: 'backup', label: 'Backup & restore', description: 'Download your data or restore it from a file.', icon: 'receipt' },
    { value: 'export', label: 'Export PDF', description: 'Download your mutations or a budget report as a PDF.', icon: 'receipt' },
  ] },
  { heading: 'Integrations', items: [
    { value: 'bank-email', label: 'Bank email import', description: 'Configure BCA transaction email preferences.', icon: 'receipt' },
  ] },
]
const categories: SettingsCategory[] = categoryGroups.flatMap((group) => group.items)

// Reached from this menu rather than the sidebar, to keep preferences together.
const manageLinks = [
  { heading: 'Account', label: 'Account & data', href: '/account', icon: 'settings' as IconName, description: 'Manage your saved budget and sign-in access.' },
]

function moveSwatchFocus(event: KeyboardEvent<HTMLButtonElement>) {
  const direction = event.key
  if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(direction)) return
  event.preventDefault()

  const group = event.currentTarget.closest('[role="radiogroup"]')
  const options = Array.from(group?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])
  const index = options.indexOf(event.currentTarget)
  if (index < 0 || options.length < 2) return
  const forward = direction === 'ArrowRight' || direction === 'ArrowDown'
  const nextIndex = (index + (forward ? 1 : -1) + options.length) % options.length
  const nextOption = options[nextIndex]
  nextOption?.focus()
  nextOption?.click()
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const category = categories.find((item) => item.value === searchParams.get('section')) ?? categories[0]!
  const isMobile = useIsMobile()
  // On phones Settings is a master-detail flow: a grouped list first, then one section per screen.
  const showMobileList = isMobile && !categories.some((item) => item.value === searchParams.get('section'))
  const showMobileDetail = isMobile && !showMobileList
  const headingRef = useRef<HTMLHeadingElement>(null)
  const previousCategory = useRef(category.value)

  useEffect(() => {
    if (previousCategory.current !== category.value) {
      headingRef.current?.focus()
      previousCategory.current = category.value
    }
  }, [category.value])

  const persistenceStatus = useSettingsStore((state) => state.persistenceStatus)
  const colorMode = useSettingsStore((state) => state.colorMode)
  const setColorMode = useSettingsStore((state) => state.setColorMode)
  const themeColor = useSettingsStore((state) => state.themeColor)
  const setThemeColor = useSettingsStore((state) => state.setThemeColor)
  const surfaceStyle = useSettingsStore((state) => state.surfaceStyle)
  const setSurfaceStyle = useSettingsStore((state) => state.setSurfaceStyle)
  const cornerStyle = useSettingsStore((state) => state.cornerStyle)
  const setCornerStyle = useSettingsStore((state) => state.setCornerStyle)
  const headingStyle = useSettingsStore((state) => state.headingStyle)
  const setHeadingStyle = useSettingsStore((state) => state.setHeadingStyle)
  const weekStartsOn = useSettingsStore((state) => state.weekStartsOn)
  const setWeekStartsOn = useSettingsStore((state) => state.setWeekStartsOn)
  const layoutDensity = useSettingsStore((state) => state.layoutDensity)
  const setLayoutDensity = useSettingsStore((state) => state.setLayoutDensity)
  const playfulMotion = useSettingsStore((state) => state.playfulMotion)
  const setPlayfulMotion = useSettingsStore((state) => state.setPlayfulMotion)
  const dashboardSections = useSettingsStore((state) => state.dashboardSections)
  const setDashboardSection = useSettingsStore((state) => state.setDashboardSection)
  const moneyStyle = useSettingsStore((state) => state.moneyStyle)
  const setMoneyStyle = useSettingsStore((state) => state.setMoneyStyle)
  const backdropStyle = useSettingsStore((state) => state.backdropStyle)
  const setBackdropStyle = useSettingsStore((state) => state.setBackdropStyle)
  const cheerTone = useSettingsStore((state) => state.cheerTone)
  const setCheerTone = useSettingsStore((state) => state.setCheerTone)
  const sidebarWidth = useSettingsStore((state) => state.sidebarWidth)
  const setSidebarWidth = useSettingsStore((state) => state.setSidebarWidth)
  const weeklyPaceOn = useSettingsStore((state) => state.weeklyPace)
  const setWeeklyPace = useSettingsStore((state) => state.setWeeklyPace)
  const essentialIds = useSettingsStore((state) => state.essentialCategoryIds)
  const setEssentialIds = useSettingsStore((state) => state.setEssentialCategoryIds)
  const budgetSnapshot = useBudgetStore((state) => state.snapshot)
  const budgetCategories = useMemo(() => budgetSnapshot?.categories ?? [], [budgetSnapshot])
  const effectiveEssential = essentialIds ?? defaultEssentialIds(budgetCategories)
  const celebrateOnSave = useSettingsStore((state) => state.celebrateOnSave)
  const setCelebrateOnSave = useSettingsStore((state) => state.setCelebrateOnSave)
  const selectedTheme = themeColorOptions.find((option) => option.value === themeColor) ?? themeColorOptions[0]
  const selectedSurface = surfaceStyleOptions.find((option) => option.value === surfaceStyle) ?? surfaceStyleOptions[0]
  const modeLabel = colorMode === 'system' ? 'System' : colorMode === 'dark' ? 'Dark' : 'Light'

  const openSection = (value: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('section', value)
    setSearchParams(next)
  }
  const closeSection = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('section')
    setSearchParams(next)
  }
  const rowIcon = (icon: IconName) => <Icon name={icon} aria-hidden="true" style={{ width: 'var(--spacing-5)', height: 'var(--spacing-5)' }} />
  const chevron = <Icon name="chevron" aria-hidden="true" className="settings-row-chevron" />

  if (showMobileList) {
    return (
      <Stack className="settings-page settings-mobile-list" gap={5}>
        <Heading level={1} className="settings-mobile-title">Settings</Heading>
        {categoryGroups.map((group) => (
          <Stack key={group.heading} as="section" role="group" aria-label={group.heading} gap={2}>
            <Text weight="semibold" className="settings-mobile-group-label">{group.heading}</Text>
            <Stack className="settings-mobile-group" gap={0}>
              {group.items.map((item) => (
                <Button key={item.value} label={item.label} variant="ghost" className="settings-mobile-row"
                  icon={<span className="settings-row-tile">{rowIcon(item.icon)}</span>} endContent={chevron}
                  onClick={() => openSection(item.value)} />
              ))}
            </Stack>
          </Stack>
        ))}
        {manageLinks.map((link) => (
          <Stack key={link.href} as="section" role="group" aria-label={link.heading} gap={2}>
            <Text weight="semibold" className="settings-mobile-group-label">{link.heading}</Text>
            <Stack className="settings-mobile-group" gap={0}>
              <Button label={link.label} variant="ghost" href={link.href} className="settings-mobile-row"
                icon={<span className="settings-row-tile">{rowIcon(link.icon)}</span>} endContent={chevron} />
            </Stack>
          </Stack>
        ))}
      </Stack>
    )
  }

  return (
    <Stack className={`settings-page${showMobileDetail ? ' settings-mobile-detail' : ''}`} gap={6}>
      {showMobileDetail && (
        <Button label="Settings" variant="ghost" className="settings-back" onClick={closeSection}
          icon={<Icon name="arrow-left" aria-hidden="true" style={{ width: 'var(--spacing-5)', height: 'var(--spacing-5)' }} />} />
      )}
      <Stack as="header" gap={2} className="settings-header">
        <Heading level={1}>Settings</Heading>
        <Text>Personalize your workspace, one detail at a time.</Text>
        <Stack direction="horizontal" gap={2} className="settings-save-note" role="status" aria-live="polite" aria-atomic="true">
          <Icon name={persistenceStatus === 'error' ? 'warning' : 'check'} aria-hidden="true" style={{ width: 'var(--spacing-4)', height: 'var(--spacing-4)' }} />
          <Text type="supporting">{category.value === 'bank-email'
            ? 'Bank email setup reports whether its save succeeded.'
            : persistenceStatus === 'error'
              ? 'Changes are applied, but could not be saved on this device. Allow browser storage and change a setting to try again.'
              : 'Changes apply immediately and are saved on this device when browser storage is available.'}</Text>
        </Stack>
      </Stack>

      <Stack className="settings-workspace">
        {!showMobileDetail && <Stack as="nav" aria-label="Settings categories" className="settings-submenu" gap={2}>
          {categoryGroups.map((group) => (
            <Stack key={group.heading} as="div" role="group" aria-label={group.heading} className="settings-nav-group" gap={1}>
              <Text weight="semibold" className="settings-nav-label">{group.heading}</Text>
              <Stack className="settings-category-links" gap={1}>
                {group.items.map((item) => (
                  <Button
                    key={item.value}
                    label={item.label}
                    variant="ghost"
                    aria-current={category.value === item.value ? 'page' : undefined}
                    className={`settings-nav-item${category.value === item.value ? ' is-active' : ''}`}
                    icon={<Icon name={item.icon} aria-hidden="true" style={{ width: 'var(--spacing-5)', height: 'var(--spacing-5)' }} />}
                    onClick={() => {
                      const next = new URLSearchParams(searchParams)
                      next.set('section', item.value)
                      setSearchParams(next)
                    }}
                  />
                ))}
              </Stack>
            </Stack>
          ))}
          {manageLinks.map((link, index) => (
            <Stack key={link.href} className={`settings-nav-account${index === 0 ? ' is-first' : ''}`} gap={2}>
              <Text weight="semibold" className="settings-nav-label">{link.heading}</Text>
              <Button label={link.label} variant="ghost" href={link.href} className="settings-nav-item"
                icon={<Icon name={link.icon} aria-hidden="true" style={{ width: 'var(--spacing-5)', height: 'var(--spacing-5)' }} />}
                endContent={<Icon name="arrow" aria-hidden="true" style={{ width: 'var(--spacing-4)', height: 'var(--spacing-4)' }} />} />
              <Text type="supporting">{link.description}</Text>
            </Stack>
          ))}
        </Stack>}

        <Stack as="section" className="settings-detail" aria-labelledby="settings-category-title" gap={6}>
          <Stack gap={2} className="settings-detail-heading">
            <Heading level={2} id="settings-category-title" ref={headingRef} tabIndex={-1}>{category.label}</Heading>
            <Text>{category.description}</Text>
          </Stack>

          {category.value === 'appearance' && (
            <Stack gap={6}>
              <Stack className="settings-group" gap={4}>
                <Heading level={3}>Color & theme</Heading>
                <Stack className="settings-preview-card" gap={3} aria-live="polite">
                  <span className="settings-preview-label">Live preview</span>
                  <span className="settings-preview-body">
                    <span className="settings-preview-panel">
                      <span className="settings-preview-title">Safe to spend today</span>
                      <span className="settings-preview-figure">{formatIdr(1_250_000)}</span>
                      <span className="settings-preview-meter"><span /></span>
                    </span>
                    <span className="settings-preview-meta">
                      <span className="settings-preview-chip">{selectedTheme.label}</span>
                      <span className="settings-preview-chip">{selectedSurface.label}</span>
                      <span className="settings-preview-chip">{modeLabel}</span>
                    </span>
                  </span>
                </Stack>
                <Stack gap={2}>
                  <RadioList label="Color mode" value={colorMode} onChange={(value) => setColorMode(value as typeof colorMode)} htmlName="color-mode" orientation="horizontal" aria-describedby="color-mode-hint">
                    {colorModeOptions.map((option) => <RadioListItem key={option.value} label={option.label} value={option.value} />)}
                  </RadioList>
                  <Text type="supporting" id="color-mode-hint">System follows your device’s light or dark appearance.</Text>
                </Stack>
                <Stack gap={2}>
                  <RadioList label="Sidebar width" value={sidebarWidth} onChange={(value) => setSidebarWidth(value as typeof sidebarWidth)} htmlName="sidebar-width" orientation="horizontal" aria-describedby="sidebar-width-hint">
                    {sidebarWidthOptions.map((option) => <RadioListItem key={option.value} label={option.label} value={option.value} />)}
                  </RadioList>
                  <Text type="supporting" id="sidebar-width-hint">Sets the width of both navigation columns together.</Text>
                </Stack>
                <Stack gap={2}>
                  <Text id="accent-hint" weight="semibold">Accent color</Text>
                  <Stack className="settings-accent-grid" gap={2} role="radiogroup" aria-orientation="horizontal" aria-label="Accent color" aria-describedby="accent-hint">
                    {themeColorOptions.map((option) => (
                      <button
                        tabIndex={themeColor === option.value ? 0 : -1}
                        onKeyDown={moveSwatchFocus}
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={themeColor === option.value}
                        className={`accent-swatch${themeColor === option.value ? ' is-selected' : ''}`}
                        onClick={() => setThemeColor(option.value)}>
                        <span className="accent-swatch-preview" aria-hidden="true">
                          <span className="accent-swatch-bar" style={{ backgroundColor: option.swatch }} />
                          <span className="accent-swatch-dot" style={{ backgroundColor: option.highlight }} />
                        </span>
                        <span className="accent-swatch-label">{option.label}</span>
                        {themeColor === option.value && <Icon name="check" aria-hidden="true" className="accent-swatch-check" />}
                      </button>
                    ))}
                  </Stack>
                </Stack>
              </Stack>
              <Stack className="settings-group" gap={4}>
                <Heading level={3}>Surface palette</Heading>
                <Text id="surface-hint">Sets backgrounds and panels independently of your accent.</Text>
                <Stack className="settings-palette-grid" gap={2} role="radiogroup" aria-orientation="horizontal" aria-label="Surface palette" aria-describedby="surface-hint">
                  {surfaceStyleOptions.map((option) => (
                    <button
                      tabIndex={surfaceStyle === option.value ? 0 : -1}
                      onKeyDown={moveSwatchFocus}
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={surfaceStyle === option.value}
                      className={`palette-swatch is-${option.value}${surfaceStyle === option.value ? ' is-selected' : ''}`}
                      onClick={() => setSurfaceStyle(option.value)}>
                      <span className="palette-swatch-preview" aria-hidden="true">
                        <span className="palette-swatch-panel" />
                        <span className="palette-swatch-line" />
                        <span className="palette-swatch-line is-short" />
                      </span>
                      <span className="palette-swatch-label">{option.label}</span>
                    </button>
                  ))}
                </Stack>
              </Stack>
            </Stack>
          )}

          {category.value === 'typography' && (
            <Stack gap={6}>
              <Stack className="settings-group" gap={4}>
                <Heading level={3}>Typography</Heading>
                <Stack gap={2}>
                  <Text id="heading-style-hint">Pairs a heading face with a body face. Uses fonts already on your device, so nothing is downloaded.</Text>
                  <Stack className="settings-font-grid" gap={2} role="radiogroup" aria-orientation="horizontal" aria-label="Heading style" aria-describedby="heading-style-hint">
                    {headingStyleOptions.map((option) => (
                      <button
                        tabIndex={headingStyle === option.value ? 0 : -1}
                      onKeyDown={moveSwatchFocus}
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={headingStyle === option.value}
                        className={`font-swatch is-${option.value}${headingStyle === option.value ? ' is-selected' : ''}`}
                        onClick={() => setHeadingStyle(option.value)}>
                        <span className="font-swatch-sample" aria-hidden="true">Aa</span>
                        <span className="font-swatch-label">{option.label}</span>
                      </button>
                    ))}
                  </Stack>
                </Stack>
                <Selector label="Corners" value={cornerStyle} options={[...cornerStyleOptions]} onChange={(value) => setCornerStyle(value as typeof cornerStyle)} />
              </Stack>
              <Stack className="settings-group" gap={3}>
                <Heading level={3}>Number style</Heading>
                <RadioList label="How amounts are shown" value={moneyStyle} onChange={(value) => setMoneyStyle(value as typeof moneyStyle)} htmlName="money-style" orientation="vertical" aria-describedby="money-style-hint">
                  {moneyStyleOptions.map((option) => (
                    <RadioListItem key={option.value} label={option.label} value={option.value} description={option.hint} />
                  ))}
                </RadioList>
                <Text type="supporting" id="money-style-hint">Applies everywhere in the app. Amounts are stored exactly as entered either way.</Text>
              </Stack>
            </Stack>
          )}

          {category.value === 'backdrop' && (
            <Stack gap={6}>
              <Stack className="settings-group" gap={3}>
                <Heading level={3}>Backdrop</Heading>
                <Text>Patterns sit behind your workspace. They are decorative only and never sit on top of content.</Text>
                <Stack className="settings-backdrop-grid" gap={2}>
                  {backdropStyleOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`backdrop-swatch is-${option.value}${backdropStyle === option.value ? ' is-selected' : ''}`}
                      aria-pressed={backdropStyle === option.value}
                      onClick={() => setBackdropStyle(option.value)}>
                      <span className="backdrop-swatch-preview" aria-hidden="true" />
                      <span>{option.label}</span>
                    </button>
                  ))}
                </Stack>
              </Stack>
            </Stack>
          )}

          {category.value === 'pace' && (
            <Stack gap={6}>
              <Stack className="settings-group" gap={3}>
                <Heading level={3}>Weekly pace</Heading>
                <Switch label="Show weekly pace on Overview" description="Counts the days you stayed within that morning’s safe-to-spend number. It never shows a lost streak." labelPosition="start" labelSpacing="spread"
                  value={weeklyPaceOn} onChange={setWeeklyPace} className="settings-toggle-row" />
              </Stack>
              <Stack className="settings-group" gap={3}>
                <Heading level={3}>Essentials</Heading>
                <Text>Essential categories never count for or against your pace, so cutting groceries or skipping a bill is never rewarded.</Text>
                {budgetCategories.map((item) => (
                  <Switch key={item.id} label={item.name} labelPosition="start" labelSpacing="spread" className="settings-toggle-row"
                    value={effectiveEssential.includes(item.id)}
                    onChange={(essential) => setEssentialIds(essential ? [...new Set([...effectiveEssential, item.id])] : effectiveEssential.filter((id) => id !== item.id))} />
                ))}
                {essentialIds !== null && <Button label="Use suggested essentials" variant="secondary" size="sm" type="button" onClick={() => setEssentialIds(null)} />}
              </Stack>
            </Stack>
          )}

          {category.value === 'reminders' && <ReminderSettings />}

          {category.value === 'celebrations' && (
            <Stack gap={6}>
              <Stack className="settings-group" gap={3}>
                <Heading level={3}>Celebrations</Heading>
                <Switch label="Celebrate saved expenses" description="Show a brief burst and message after you add an expense." labelPosition="start" labelSpacing="spread"
                  value={celebrateOnSave} onChange={setCelebrateOnSave} className="settings-toggle-row" />
                <Stack gap={2}>
                  <Selector label="Cheerful messages" value={cheerTone} options={[...cheerToneOptions]}
                    onChange={(value) => setCheerTone(value as typeof cheerTone)} isDisabled={!celebrateOnSave}
                    aria-describedby="cheer-hint" />
                  <Text type="supporting" id="cheer-hint">Playful picks a random line each time. Motion settings still control the animation.</Text>
                </Stack>
              </Stack>
            </Stack>
          )}

          {category.value === 'layout' && (
            <Stack className="settings-group" gap={3}>
              <Heading level={3}>Workspace comfort</Heading>
              <Switch label="Compact layout" description="Reduce spacing to fit more information on screen." labelPosition="start" labelSpacing="spread"
                value={layoutDensity === 'compact'} onChange={(checked) => setLayoutDensity(checked ? 'compact' : 'comfortable')} className="settings-toggle-row" />
              <Switch label="Motion effects" description="Use gentle transitions. Your device’s reduced-motion setting always takes priority." labelPosition="start" labelSpacing="spread"
                value={playfulMotion} onChange={setPlayfulMotion} className="settings-toggle-row" />
            </Stack>
          )}

          {category.value === 'calendar' && (
            <Stack className="settings-group" gap={4}>
              <Heading level={3}>Week preferences</Heading>
              <Stack gap={2} className="settings-calendar-field">
                <Selector label="Week starts on" aria-describedby="week-start-hint" value={weekStartsOn}
                  options={[{ value: 'sunday', label: 'Sunday' }, { value: 'monday', label: 'Monday' }]}
                  onChange={(value) => setWeekStartsOn(value as 'sunday' | 'monday')} />
                <Text type="supporting" id="week-start-hint">Sets the first day in your Calendar view.</Text>
              </Stack>
              <Button label="View calendar" variant="secondary" href="/calendar" />
            </Stack>
          )}

          {category.value === 'dashboard' && (
            <Stack className="settings-group" gap={3}>
              <Heading level={3}>Visible sections</Heading>
              <Text>Safe to Spend and budget health always stay visible. Hiding a section does not change your budget or delete data.</Text>
              {dashboardSectionOptions.map((section) => (
                <Switch key={section.value} label={section.label} description={section.description} labelPosition="start" labelSpacing="spread"
                  value={dashboardSections[section.value]} onChange={(visible) => setDashboardSection(section.value, visible)} className="settings-toggle-row" />
              ))}
              <Button label="View dashboard" variant="secondary" href="/" />
            </Stack>
          )}

          {category.value === 'dashboard' && <SpendingAverageSettings />}

          {category.value === 'expenses' && <DefaultAccountSettings />}

          {category.value === 'mobile-nav' && (
            <Stack className="settings-group" gap={3}>
              <Heading level={3}>Bottom bar pages</Heading>
              <Text>Choose and arrange up to {maxMobileNavItems} pages for the bottom bar on your phone. Everything else stays under More.</Text>
              <MobileNavEditor />
            </Stack>
          )}

          {category.value === 'backup' && <BackupSettings />}

          {category.value === 'export' && <ExportSettings />}

          {category.value === 'bank-email' && <BankEmailSettings />}
        </Stack>
      </Stack>
    </Stack>
  )
}
