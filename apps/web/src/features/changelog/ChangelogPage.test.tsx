import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChangelogPage } from './ChangelogPage'
import { releases } from './changelog'

describe('ChangelogPage', () => {
  beforeEach(() => { vi.stubGlobal('__APP_VERSION__', releases[1]!.version) })
  afterEach(() => { vi.unstubAllGlobals() })

  it('shows the running version and marks its release as current', () => {
    render(<ChangelogPage />)
    expect(screen.getByText(new RegExp(`running Kinsen ${releases[1]!.version}`))).toBeInTheDocument()
    expect(screen.getAllByText('Current')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: new RegExp(releases[0]!.version) })).toBeInTheDocument()
  })

  it('lists releases newest first with unique versions', () => {
    const versions = releases.map((release) => release.version)
    expect(new Set(versions).size).toBe(versions.length)
    expect(releases.map((release) => release.date)).toEqual([...releases.map((release) => release.date)].sort().reverse())
  })
})
