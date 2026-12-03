import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { celebrationShowsFeedback, defaultPreferences } from './settings-store'

const storageKey = 'kinsen-preferences'

/** Re-imports the store so it re-reads localStorage, the way a page reload would. */
async function reloadFromStorage() {
  vi.resetModules()
  const module = await import('./settings-store')
  return { state: module.useSettingsStore.getState(), store: module.useSettingsStore, defaults: module.defaultPreferences }
}

async function storeWith(overrides: Record<string, unknown>) {
  window.localStorage.setItem(storageKey, JSON.stringify(overrides))
  return (await reloadFromStorage()).state
}

describe('settings preference loading', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('round-trips every surface palette through storage', async () => {
    for (const palette of ['warm', 'cool', 'neutral', 'sand', 'mint', 'dusk', 'paper'] as const) {
      const { store, defaults } = await reloadFromStorage()
      store.getState().setSurfaceStyle(palette)

      const reloaded = await reloadFromStorage()
      expect(reloaded.state.surfaceStyle, `palette ${palette}`).toBe(palette)
      expect(reloaded.defaults.surfaceStyle).toBe(defaults.surfaceStyle)
    }
  })
  it('keeps preferences usable after a storage write fails and recovers on a later save', async () => {
    const { store } = await reloadFromStorage()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('private storage exception')
    })

    store.getState().setSurfaceStyle('sand')
    expect(store.getState().surfaceStyle).toBe('sand')
    expect(store.getState().persistenceStatus).toBe('error')

    store.getState().setHeadingStyle('modern')
    expect(store.getState().persistenceStatus).toBe('saved')
    expect(JSON.parse(window.localStorage.getItem(storageKey) ?? 'null')).toMatchObject({
      surfaceStyle: 'sand',
      headingStyle: 'modern',
    })
    setItem.mockRestore()
  })


  it('round-trips every typography pairing through storage', async () => {
    for (const style of ['editorial', 'modern', 'grotesk', 'humanist', 'rounded', 'ledger'] as const) {
      const { store } = await reloadFromStorage()
      store.getState().setHeadingStyle(style)

      expect((await reloadFromStorage()).state.headingStyle, `heading style ${style}`).toBe(style)
    }
  })

  it('keeps previously stored palettes and heading styles loading', async () => {
    const preferences = await storeWith({ surfaceStyle: 'cool', headingStyle: 'modern' })
    expect(preferences.surfaceStyle).toBe('cool')
    expect(preferences.headingStyle).toBe('modern')
  })

  it('falls back to the default for unknown or malformed values', async () => {
    expect((await storeWith({ surfaceStyle: 'chartreuse' })).surfaceStyle).toBe(defaultPreferences.surfaceStyle)
    expect((await storeWith({ headingStyle: 'comic' })).headingStyle).toBe(defaultPreferences.headingStyle)
    expect((await storeWith({ surfaceStyle: 42, headingStyle: null })).surfaceStyle).toBe(defaultPreferences.surfaceStyle)
    expect((await storeWith({ headingStyle: ['rounded'] })).headingStyle).toBe(defaultPreferences.headingStyle)
  })

  it('defaults the sidebar width to the current size for existing users', async () => {
    expect((await reloadFromStorage()).state.sidebarWidth).toBe('default')
    expect((await storeWith({ surfaceStyle: 'cool' })).sidebarWidth).toBe('default')
  })

  it('round-trips every sidebar width preset through storage', async () => {
    for (const width of ['compact', 'default', 'wide'] as const) {
      const { store } = await reloadFromStorage()
      store.getState().setSidebarWidth(width)

      expect((await reloadFromStorage()).state.sidebarWidth, `sidebar width ${width}`).toBe(width)
    }
  })

  it('falls back to the default sidebar width for unknown values', async () => {
    expect((await storeWith({ sidebarWidth: 'huge' })).sidebarWidth).toBe('default')
    expect((await storeWith({ sidebarWidth: 80 })).sidebarWidth).toBe('default')
  })

  it('leaves unrelated preferences untouched when one value is invalid', async () => {
    const preferences = await storeWith({ surfaceStyle: 'dusk', headingStyle: 'nope', cornerStyle: 'crisp' })
    expect(preferences.surfaceStyle).toBe('dusk')
    expect(preferences.headingStyle).toBe(defaultPreferences.headingStyle)
    expect(preferences.cornerStyle).toBe('crisp')
  })
})

describe('celebrationShowsFeedback', () => {
  const on = { celebrateOnSave: true, playfulMotion: true, cheerTone: 'gentle' } as const

  it('reports feedback for the default preferences', () => {
    expect(celebrationShowsFeedback(defaultPreferences)).toBe(true)
  })

  it('reports no feedback when celebrations are off, whatever else is set', () => {
    expect(celebrationShowsFeedback({ ...on, celebrateOnSave: false })).toBe(false)
  })

  it('counts the burst as feedback even with the tone off', () => {
    expect(celebrationShowsFeedback({ ...on, cheerTone: 'off' })).toBe(true)
  })

  it('counts the message as feedback even with motion off', () => {
    expect(celebrationShowsFeedback({ ...on, playfulMotion: false })).toBe(true)
  })

  it('reports no feedback when the tone is off and motion is off, so the toast stays', () => {
    expect(celebrationShowsFeedback({ ...on, cheerTone: 'off', playfulMotion: false })).toBe(false)
  })
})

describe('reminder preferences', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => { window.localStorage.clear(); vi.resetModules() })

  it('defaults to a 3-day lead, notifications off and the attention card visible', () => {
    expect(defaultPreferences).toMatchObject({ reminderLeadDays: 3, notificationsEnabled: false, eveningNudge: false })
    expect(defaultPreferences.dashboardSections.attention).toBe(true)
  })

  it('persists reminder preferences across a reload', async () => {
    const { store } = await reloadFromStorage()
    store.getState().setReminderLeadDays(7)
    store.getState().setNotificationsEnabled(true)
    store.getState().setEveningNudge(true)
    const reloaded = (await reloadFromStorage()).state
    expect(reloaded).toMatchObject({ reminderLeadDays: 7, notificationsEnabled: true, eveningNudge: true })
  })

  it('falls back to defaults for invalid stored values and shows attention for old saves', async () => {
    const state = await storeWith({ reminderLeadDays: 5, notificationsEnabled: 'yes', eveningNudge: 1, dashboardSections: { summary: false } })
    expect(state).toMatchObject({ reminderLeadDays: 3, notificationsEnabled: false, eveningNudge: false })
    expect(state.dashboardSections.attention).toBe(true)
    expect(state.dashboardSections.summary).toBe(false)
  })
})
