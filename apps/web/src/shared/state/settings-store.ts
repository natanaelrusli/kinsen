import { create } from 'zustand'
import { createDocumentSync } from '../sync/document-sync'
import { scopedStorageName } from '../storage-scope'

export const colorModeOptions = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const

export type ColorMode = (typeof colorModeOptions)[number]['value']

export const themeColorOptions = [
  { value: 'evergreen', label: 'Evergreen', swatch: 'var(--color-swatch-evergreen)', highlight: 'var(--color-swatch-highlight-evergreen)' },
  { value: 'ocean', label: 'Ocean', swatch: 'var(--color-swatch-ocean)', highlight: 'var(--color-swatch-highlight-ocean)' },
  { value: 'lilac', label: 'Lilac', swatch: 'var(--color-swatch-lilac)', highlight: 'var(--color-swatch-highlight-lilac)' },
  { value: 'terracotta', label: 'Terracotta', swatch: 'var(--color-swatch-terracotta)', highlight: 'var(--color-swatch-highlight-terracotta)' },
  { value: 'marigold', label: 'Marigold', swatch: 'var(--color-swatch-marigold)', highlight: 'var(--color-swatch-highlight-marigold)' },
  { value: 'rose', label: 'Rose', swatch: 'var(--color-swatch-rose)', highlight: 'var(--color-swatch-highlight-rose)' },
  { value: 'slate', label: 'Slate', swatch: 'var(--color-swatch-slate)', highlight: 'var(--color-swatch-highlight-slate)' },
  { value: 'indigo', label: 'Indigo', swatch: 'var(--color-swatch-indigo)', highlight: 'var(--color-swatch-highlight-indigo)' },
] as const

export type ThemeColor = (typeof themeColorOptions)[number]['value']
type WeekStartsOn = 'sunday' | 'monday'
type LayoutDensity = 'comfortable' | 'compact'

export const surfaceStyleOptions = [
  { value: 'warm', label: 'Warm · soft ivory' },
  { value: 'cool', label: 'Cool · blue gray' },
  { value: 'neutral', label: 'Neutral · clean gray' },
  { value: 'sand', label: 'Sand · toasty beige' },
  { value: 'mint', label: 'Mint · soft green' },
  { value: 'dusk', label: 'Dusk · twilight violet' },
  { value: 'paper', label: 'Paper · crisp white' },
] as const
export const cornerStyleOptions = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'crisp', label: 'Crisp' },
] as const
// Each style pairs a heading face with a body face so the two always work together.
export const headingStyleOptions = [
  { value: 'editorial', label: 'Editorial · serif' },
  { value: 'modern', label: 'Modern · sans serif' },
  { value: 'grotesk', label: 'Grotesk · tight & plain' },
  { value: 'humanist', label: 'Humanist · warm & open' },
  { value: 'rounded', label: 'Rounded · soft & friendly' },
  { value: 'ledger', label: 'Ledger · monospaced' },
] as const
export type SurfaceStyle = (typeof surfaceStyleOptions)[number]['value']
type CornerStyle = (typeof cornerStyleOptions)[number]['value']
export type HeadingStyle = (typeof headingStyleOptions)[number]['value']

export const moneyStyleOptions = [
  { value: 'full', label: 'Full · Rp 1.250.000', hint: 'Every digit, grouped the Indonesian way.' },
  { value: 'compact', label: 'Compact · Rp 1,3 jt', hint: 'Shortens thousands and millions to rb and jt.' },
] as const

export const backdropStyleOptions = [
  { value: 'plain', label: 'Plain' },
  { value: 'dots', label: 'Polka dots' },
  { value: 'grid', label: 'Notebook grid' },
  { value: 'aurora', label: 'Soft aurora' },
] as const

// Sidebar widths are token-derived in styles.css; both collapsed nav columns follow the same preset.
export const sidebarWidthOptions = [
  { value: 'compact', label: 'Compact', hint: 'Narrowest rail. Labels stay readable at this size.' },
  { value: 'default', label: 'Default', hint: 'The standard width.' },
  { value: 'wide', label: 'Wide', hint: 'Roomier icons and labels.' },
] as const

export const cheerToneOptions = [
  { value: 'off', label: 'Off' },
  { value: 'gentle', label: 'Gentle' },
  { value: 'playful', label: 'Playful' },
] as const

/**
 * Whether a saved expense will actually produce visible celebration feedback.
 * A celebration needs the burst (motion on) or the message (tone not off); with both
 * suppressed the plain toast is the only confirmation, so it must stay.
 */
export function celebrationShowsFeedback(preferences: Pick<AppPreferences, 'celebrateOnSave' | 'playfulMotion' | 'cheerTone'>): boolean {
  return preferences.celebrateOnSave && (preferences.playfulMotion || preferences.cheerTone !== 'off')
}

type MoneyStyle = (typeof moneyStyleOptions)[number]['value']
type BackdropStyle = (typeof backdropStyleOptions)[number]['value']
type CheerTone = (typeof cheerToneOptions)[number]['value']
export type SidebarWidth = (typeof sidebarWidthOptions)[number]['value']

export const dashboardSectionOptions = [
  { value: 'summary', label: 'Budget summary', description: 'Actual spending, outstanding commitments, and Cold money.' },
  { value: 'overview', label: 'Spending overview', description: 'Expenses, subscriptions, and commitments at a glance.' },
  { value: 'assets', label: 'Your assets', description: 'Your financial position, separate from daily spending.' },
  { value: 'attention', label: 'Needs attention', description: 'Bills, renewals and PLN token reminders.' },
  { value: 'categories', label: 'Category pulse', description: 'Spending progress across your budget categories.' },
  { value: 'commitments', label: 'Still to pay', description: 'Upcoming and overdue planned expenses.' },
  { value: 'activity', label: 'Recent activity', description: 'Your latest expenses with edit and delete actions.' },
] as const

/** Bottom-bar slots besides the centered "New expense" button and "More". */
export const maxMobileNavItems = 3
export const defaultMobileNavIds: readonly string[] = ['overview', 'activity', 'assets']

export const reminderLeadDayOptions = [1, 3, 7] as const
export type ReminderLeadDays = (typeof reminderLeadDayOptions)[number]

type DashboardSection = (typeof dashboardSectionOptions)[number]['value']
type DashboardSections = Record<DashboardSection, boolean>

export type AppPreferences = {
  colorMode: ColorMode
  themeColor: ThemeColor
  surfaceStyle: SurfaceStyle
  cornerStyle: CornerStyle
  headingStyle: HeadingStyle
  weekStartsOn: WeekStartsOn
  layoutDensity: LayoutDensity
  playfulMotion: boolean
  dashboardSections: DashboardSections
  moneyStyle: MoneyStyle
  backdropStyle: BackdropStyle
  cheerTone: CheerTone
  celebrateOnSave: boolean
  sidebarWidth: SidebarWidth
  mobileNavIds: string[]
  /** Weekly pace card on the dashboard. */
  weeklyPace: boolean
  /** Categories excluded from pace; null uses sensible defaults. */
  essentialCategoryIds: string[] | null
  /** Dates the user marked "nothing spent". */
  noSpendDays: string[]
  /** Account pre-selected as "Paid from" on new expenses; null leaves it unlinked. */
  defaultPaidFromAssetId: string | null
  /** Expected average daily spend on Mon-Fri / Sat-Sun, in rupiah; null means no target. */
  weekdayAverageTarget: number | null
  weekendAverageTarget: number | null
  /** Overview daily averages count commitment payments (bills, subscriptions); off shows the everyday pace. */
  averageIncludesCommitments: boolean
  /** Reports keep commitment payments apart from everyday spending instead of mixing them in. */
  reportsSeparateCommitments: boolean
  /** How many days ahead of a due date reminders start. */
  reminderLeadDays: ReminderLeadDays
  /** Show browser notifications (only while permission is granted). */
  notificationsEnabled: boolean
  /** Evening nudge to log spending when nothing is logged yet. */
  eveningNudge: boolean
}

type SettingsState = AppPreferences & {
  persistenceStatus: 'saved' | 'error'
  setColorMode: (colorMode: ColorMode) => void
  setThemeColor: (themeColor: ThemeColor) => void
  setSurfaceStyle: (surfaceStyle: SurfaceStyle) => void
  setCornerStyle: (cornerStyle: CornerStyle) => void
  setHeadingStyle: (headingStyle: HeadingStyle) => void
  setWeekStartsOn: (weekStartsOn: WeekStartsOn) => void
  setLayoutDensity: (layoutDensity: LayoutDensity) => void
  setPlayfulMotion: (playfulMotion: boolean) => void
  setDashboardSection: (section: DashboardSection, visible: boolean) => void
  setMoneyStyle: (moneyStyle: MoneyStyle) => void
  setBackdropStyle: (backdropStyle: BackdropStyle) => void
  setCheerTone: (cheerTone: CheerTone) => void
  setCelebrateOnSave: (celebrateOnSave: boolean) => void
  setSidebarWidth: (sidebarWidth: SidebarWidth) => void
  setMobileNavIds: (mobileNavIds: string[]) => void
  setWeeklyPace: (weeklyPace: boolean) => void
  setEssentialCategoryIds: (ids: string[] | null) => void
  markNoSpendDay: (date: string) => void
  setDefaultPaidFromAssetId: (id: string | null) => void
  setWeekdayAverageTarget: (amount: number | null) => void
  setWeekendAverageTarget: (amount: number | null) => void
  setAverageIncludesCommitments: (include: boolean) => void
  setReportsSeparateCommitments: (separate: boolean) => void
  setReminderLeadDays: (days: ReminderLeadDays) => void
  setNotificationsEnabled: (enabled: boolean) => void
  setEveningNudge: (enabled: boolean) => void
  /** Replaces every preference with a sanitized copy of `raw` (used when restoring a backup). Throws, changing nothing, if it cannot be saved. */
  replacePreferences: (raw: unknown) => void
}

export const defaultPreferences: AppPreferences = {
  colorMode: 'system',
  themeColor: 'evergreen',
  surfaceStyle: 'warm',
  cornerStyle: 'rounded',
  headingStyle: 'editorial',
  weekStartsOn: 'sunday',
  layoutDensity: 'comfortable',
  playfulMotion: true,
  dashboardSections: { summary: true, overview: true, attention: true, assets: true, categories: true, commitments: true, activity: true },
  moneyStyle: 'full',
  backdropStyle: 'plain',
  cheerTone: 'gentle',
  celebrateOnSave: true,
  sidebarWidth: 'default',
  mobileNavIds: [...defaultMobileNavIds],
  weeklyPace: true,
  essentialCategoryIds: null,
  noSpendDays: [],
  defaultPaidFromAssetId: null,
  weekdayAverageTarget: null,
  weekendAverageTarget: null,
  averageIncludesCommitments: true,
  reportsSeparateCommitments: false,
  reminderLeadDays: 3,
  notificationsEnabled: false,
  eveningNudge: false,
}

const preferencesStorageKey = scopedStorageName('kinsen-preferences')

function isThemeColor(value: unknown): value is ThemeColor {
  return typeof value === 'string' && themeColorOptions.some((option) => option.value === value)
}

function isColorMode(value: unknown): value is ColorMode {
  return typeof value === 'string' && colorModeOptions.some((option) => option.value === value)
}

/** Keeps stored preferences inside the current option list, so removed options fall back to the default. */
function optionValue<T extends string>(value: unknown, options: readonly { value: T }[], fallback: T): T {
  return options.some((option) => option.value === value) ? value as T : fallback
}

function readMobileNavIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [...defaultMobileNavIds]
  const ids = [...new Set(value.filter((id): id is string => typeof id === 'string'))].slice(0, maxMobileNavItems)
  return ids.length > 0 ? ids : [...defaultMobileNavIds]
}

function readDashboardSections(value: unknown): DashboardSections {
  const sections = { ...defaultPreferences.dashboardSections }
  if (value !== null && typeof value === 'object') {
    const stored = value as Record<string, unknown>
    for (const { value: section } of dashboardSectionOptions) {
      if (typeof stored[section] === 'boolean') sections[section] = stored[section]
    }
  }
  return sections
}

function readAmount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

/** Validates an untrusted preference object (storage or a backup file): unknown keys are dropped, bad values fall back to defaults. */
export function sanitizePreferences(raw: unknown): AppPreferences {
  if (raw === null || typeof raw !== 'object') return defaultPreferences
  const value = raw as Record<string, unknown>
  return {
    colorMode: isColorMode(value.colorMode) ? value.colorMode : defaultPreferences.colorMode,
    themeColor: isThemeColor(value.themeColor) ? value.themeColor : defaultPreferences.themeColor,
    surfaceStyle: optionValue<SurfaceStyle>(value.surfaceStyle, surfaceStyleOptions, defaultPreferences.surfaceStyle),
    cornerStyle: optionValue<CornerStyle>(value.cornerStyle, cornerStyleOptions, defaultPreferences.cornerStyle),
    headingStyle: optionValue<HeadingStyle>(value.headingStyle, headingStyleOptions, defaultPreferences.headingStyle),
    weekStartsOn: value.weekStartsOn === 'monday' ? 'monday' : defaultPreferences.weekStartsOn,
    layoutDensity: value.layoutDensity === 'compact' ? 'compact' : defaultPreferences.layoutDensity,
    playfulMotion: typeof value.playfulMotion === 'boolean' ? value.playfulMotion : defaultPreferences.playfulMotion,
    dashboardSections: readDashboardSections(value.dashboardSections),
    moneyStyle: moneyStyleOptions.some((option) => option.value === value.moneyStyle) ? value.moneyStyle as MoneyStyle : defaultPreferences.moneyStyle,
    backdropStyle: backdropStyleOptions.some((option) => option.value === value.backdropStyle) ? value.backdropStyle as BackdropStyle : defaultPreferences.backdropStyle,
    cheerTone: cheerToneOptions.some((option) => option.value === value.cheerTone) ? value.cheerTone as CheerTone : defaultPreferences.cheerTone,
    celebrateOnSave: typeof value.celebrateOnSave === 'boolean' ? value.celebrateOnSave : defaultPreferences.celebrateOnSave,
    sidebarWidth: optionValue<SidebarWidth>(value.sidebarWidth, sidebarWidthOptions, defaultPreferences.sidebarWidth),
    mobileNavIds: readMobileNavIds(value.mobileNavIds),
    weeklyPace: typeof value.weeklyPace === 'boolean' ? value.weeklyPace : defaultPreferences.weeklyPace,
    essentialCategoryIds: Array.isArray(value.essentialCategoryIds) ? value.essentialCategoryIds.filter((id): id is string => typeof id === 'string') : null,
    noSpendDays: Array.isArray(value.noSpendDays) ? value.noSpendDays.filter((day): day is string => typeof day === 'string').slice(-60) : [],
    defaultPaidFromAssetId: typeof value.defaultPaidFromAssetId === 'string' && value.defaultPaidFromAssetId ? value.defaultPaidFromAssetId : null,
    weekdayAverageTarget: readAmount(value.weekdayAverageTarget),
    weekendAverageTarget: readAmount(value.weekendAverageTarget),
    averageIncludesCommitments: typeof value.averageIncludesCommitments === 'boolean' ? value.averageIncludesCommitments : defaultPreferences.averageIncludesCommitments,
    reportsSeparateCommitments: typeof value.reportsSeparateCommitments === 'boolean' ? value.reportsSeparateCommitments : defaultPreferences.reportsSeparateCommitments,
    reminderLeadDays: reminderLeadDayOptions.find((days) => days === value.reminderLeadDays) ?? defaultPreferences.reminderLeadDays,
    notificationsEnabled: typeof value.notificationsEnabled === 'boolean' ? value.notificationsEnabled : defaultPreferences.notificationsEnabled,
    eveningNudge: typeof value.eveningNudge === 'boolean' ? value.eveningNudge : defaultPreferences.eveningNudge,
  }
}

function readPreferences(): AppPreferences {
  if (typeof window === 'undefined') return defaultPreferences
  try {
    const stored = window.localStorage.getItem(preferencesStorageKey)
    if (!stored) return defaultPreferences
    return sanitizePreferences(JSON.parse(stored))
  } catch {
    return defaultPreferences
  }
}

function savePreferences(preferences: AppPreferences): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(preferencesStorageKey, JSON.stringify(preferences))
    return true
  } catch {
    return false
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  function update(changes: Partial<AppPreferences>) {
    const current = get()
    const preferences: AppPreferences = {
      colorMode: changes.colorMode ?? current.colorMode,
      themeColor: changes.themeColor ?? current.themeColor,
      surfaceStyle: changes.surfaceStyle ?? current.surfaceStyle,
      cornerStyle: changes.cornerStyle ?? current.cornerStyle,
      headingStyle: changes.headingStyle ?? current.headingStyle,
      weekStartsOn: changes.weekStartsOn ?? current.weekStartsOn,
      layoutDensity: changes.layoutDensity ?? current.layoutDensity,
      playfulMotion: changes.playfulMotion ?? current.playfulMotion,
      dashboardSections: changes.dashboardSections ?? current.dashboardSections,
      moneyStyle: changes.moneyStyle ?? current.moneyStyle,
      backdropStyle: changes.backdropStyle ?? current.backdropStyle,
      cheerTone: changes.cheerTone ?? current.cheerTone,
      celebrateOnSave: changes.celebrateOnSave ?? current.celebrateOnSave,
      sidebarWidth: changes.sidebarWidth ?? current.sidebarWidth,
      mobileNavIds: changes.mobileNavIds ?? current.mobileNavIds,
      weeklyPace: changes.weeklyPace ?? current.weeklyPace,
      essentialCategoryIds: changes.essentialCategoryIds !== undefined ? changes.essentialCategoryIds : current.essentialCategoryIds,
      noSpendDays: changes.noSpendDays ?? current.noSpendDays,
      defaultPaidFromAssetId: changes.defaultPaidFromAssetId !== undefined ? changes.defaultPaidFromAssetId : current.defaultPaidFromAssetId,
      weekdayAverageTarget: changes.weekdayAverageTarget !== undefined ? changes.weekdayAverageTarget : current.weekdayAverageTarget,
      weekendAverageTarget: changes.weekendAverageTarget !== undefined ? changes.weekendAverageTarget : current.weekendAverageTarget,
      averageIncludesCommitments: changes.averageIncludesCommitments ?? current.averageIncludesCommitments,
      reportsSeparateCommitments: changes.reportsSeparateCommitments ?? current.reportsSeparateCommitments,
      reminderLeadDays: changes.reminderLeadDays ?? current.reminderLeadDays,
      notificationsEnabled: changes.notificationsEnabled ?? current.notificationsEnabled,
      eveningNudge: changes.eveningNudge ?? current.eveningNudge,
    }
    const saved = savePreferences(preferences)
    set({ ...changes, persistenceStatus: saved ? 'saved' : 'error' })
    // A browser's notification permission is its own, so that one switch stays on the device.
    if (saved && Object.keys(changes).some((key) => key !== 'notificationsEnabled')) void preferencesSync.markDirty()
  }

  return {
    ...readPreferences(),
    persistenceStatus: 'saved',
    setColorMode: (colorMode) => update({ colorMode }),
    setThemeColor: (themeColor) => update({ themeColor }),
    setSurfaceStyle: (surfaceStyle) => update({ surfaceStyle }),
    setCornerStyle: (cornerStyle) => update({ cornerStyle }),
    setHeadingStyle: (headingStyle) => update({ headingStyle }),
    setWeekStartsOn: (weekStartsOn) => update({ weekStartsOn }),
    setLayoutDensity: (layoutDensity) => update({ layoutDensity }),
    setPlayfulMotion: (playfulMotion) => update({ playfulMotion }),
    setDashboardSection: (section, visible) => update({ dashboardSections: { ...get().dashboardSections, [section]: visible } }),
    setMoneyStyle: (moneyStyle) => update({ moneyStyle }),
    setBackdropStyle: (backdropStyle) => update({ backdropStyle }),
    setCheerTone: (cheerTone) => update({ cheerTone }),
    setCelebrateOnSave: (celebrateOnSave) => update({ celebrateOnSave }),
    setWeeklyPace: (weeklyPace) => update({ weeklyPace }),
    setEssentialCategoryIds: (essentialCategoryIds) => update({ essentialCategoryIds }),
    markNoSpendDay: (date) => { const days = get().noSpendDays; if (!days.includes(date)) update({ noSpendDays: [...days, date].slice(-60) }) },
    setDefaultPaidFromAssetId: (defaultPaidFromAssetId) => update({ defaultPaidFromAssetId }),
    setWeekdayAverageTarget: (amount) => update({ weekdayAverageTarget: readAmount(amount) }),
    setWeekendAverageTarget: (amount) => update({ weekendAverageTarget: readAmount(amount) }),
    setAverageIncludesCommitments: (averageIncludesCommitments) => update({ averageIncludesCommitments }),
    setReportsSeparateCommitments: (reportsSeparateCommitments) => update({ reportsSeparateCommitments }),
    setReminderLeadDays: (reminderLeadDays) => update({ reminderLeadDays: reminderLeadDayOptions.find((days) => days === reminderLeadDays) ?? defaultPreferences.reminderLeadDays }),
    setNotificationsEnabled: (notificationsEnabled) => update({ notificationsEnabled }),
    setEveningNudge: (eveningNudge) => update({ eveningNudge }),
    replacePreferences: (raw) => {
      const preferences = sanitizePreferences(raw)
      // Memory and storage must never disagree: when saving fails, nothing changes and the caller hears about it.
      if (!savePreferences(preferences)) throw new Error('this browser would not save your preferences')
      set({ ...preferences, persistenceStatus: 'saved' })
      void preferencesSync.markDirty()
    },
    setSidebarWidth: (sidebarWidth) => update({ sidebarWidth }),
    setMobileNavIds: (mobileNavIds) => update({ mobileNavIds: readMobileNavIds(mobileNavIds) }),
  }
})

/** Preferences every device shares. `notificationsEnabled` depends on this browser's permission, so it never leaves the device. */
type SyncedPreferences = Omit<AppPreferences, 'notificationsEnabled'>

function toSynced(preferences: AppPreferences): SyncedPreferences {
  const { notificationsEnabled: _device, ...shared } = preferences
  return shared
}

const defaultSynced = toSynced(defaultPreferences)

export const preferencesSync = createDocumentSync<SyncedPreferences>({
  key: 'preferences',
  read: () => toSynced(sanitizePreferences(useSettingsStore.getState())),
  write: (shared) => {
    const preferences: AppPreferences = { ...shared, notificationsEnabled: useSettingsStore.getState().notificationsEnabled }
    if (!savePreferences(preferences)) throw new Error('this browser would not save your preferences')
    useSettingsStore.setState({ ...preferences, persistenceStatus: 'saved' })
  },
  empty: defaultSynced,
  isEmpty: (shared) => JSON.stringify(shared) === JSON.stringify(defaultSynced),
  parse: (raw) => (raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? toSynced(sanitizePreferences(raw)) : null),
  // Preferences are whole-document last-writer-wins: this device's unsent edits beat the server, but a device that never synced adopts the server's.
  // "Nothing spent" days only ever accumulate, so both sides' days are kept.
  merge: (server, local, neverSynced) => ({
    ...(neverSynced ? server : local),
    noSpendDays: [...new Set([...server.noSpendDays, ...local.noSpendDays])].sort().slice(-60),
  }),
})
