import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultPreferences, sanitizePreferences, useSettingsStore } from './settings-store'

describe('sanitizePreferences', () => {
  it('returns defaults for non-objects', () => {
    for (const raw of [null, undefined, 'dark', 7, true]) expect(sanitizePreferences(raw)).toEqual(defaultPreferences)
  })

  it('keeps valid values and drops junk, unknown keys and functions', () => {
    const result = sanitizePreferences({ colorMode: 'dark', themeColor: 'nope', weekStartsOn: 'monday', weekdayAverageTarget: -5, noSpendDays: ['2026-01-01', 4], extra: 'x', persistenceStatus: 'error', setColorMode: () => undefined })
    expect(result.colorMode).toBe('dark')
    expect(result.themeColor).toBe(defaultPreferences.themeColor)
    expect(result.weekStartsOn).toBe('monday')
    expect(result.weekdayAverageTarget).toBeNull()
    expect(result.noSpendDays).toEqual(['2026-01-01'])
    expect(Object.keys(result).sort()).toEqual(Object.keys(defaultPreferences).sort())
  })

  it('ignores prototype keys and never pollutes Object.prototype', () => {
    const raw = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":1,"colorMode":"light"}')
    const result = sanitizePreferences(raw)
    expect(result.colorMode).toBe('light')
    expect(Object.prototype.hasOwnProperty.call(result, 'polluted')).toBe(false)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.keys(result)).not.toContain('__proto__')
    expect(Object.keys(result)).not.toContain('prototype')
  })
})

describe('replacePreferences', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => { window.localStorage.clear(); useSettingsStore.setState({ ...defaultPreferences, persistenceStatus: 'saved' }) })

  it('sanitizes, sets state and persists', () => {
    useSettingsStore.getState().replacePreferences({ colorMode: 'dark', layoutDensity: 'compact', bogus: 1 })
    expect(useSettingsStore.getState().colorMode).toBe('dark')
    expect(useSettingsStore.getState().layoutDensity).toBe('compact')
    expect(useSettingsStore.getState().persistenceStatus).toBe('saved')
    const stored = JSON.parse(window.localStorage.getItem('kinsen-preferences') ?? 'null')
    expect(stored).toMatchObject({ colorMode: 'dark', layoutDensity: 'compact' })
    expect(stored.bogus).toBeUndefined()
    expect(stored.setColorMode).toBeUndefined()
  })

  it('throws and leaves memory untouched when saving fails', () => {
    useSettingsStore.getState().replacePreferences({ colorMode: 'dark' })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(() => useSettingsStore.getState().replacePreferences({ colorMode: 'light', layoutDensity: 'compact' })).toThrow(/would not save/)
    expect(useSettingsStore.getState().colorMode).toBe('dark')
    expect(useSettingsStore.getState().layoutDensity).toBe('comfortable')
    vi.restoreAllMocks()
  })
})

describe('commitment display preferences', () => {
  it('defaults to counting commitments in averages and mixing them in reports', () => {
    expect(defaultPreferences.averageIncludesCommitments).toBe(true)
    expect(defaultPreferences.reportsSeparateCommitments).toBe(false)
  })
  it('keeps stored booleans and ignores anything else', () => {
    const kept = sanitizePreferences({ averageIncludesCommitments: false, reportsSeparateCommitments: true })
    expect(kept.averageIncludesCommitments).toBe(false)
    expect(kept.reportsSeparateCommitments).toBe(true)
    expect(sanitizePreferences({ averageIncludesCommitments: 'no' }).averageIncludesCommitments).toBe(true)
  })
})
