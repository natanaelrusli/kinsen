import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultPreferences, useSettingsStore } from '../../shared/state/settings-store'
import { MobileNavEditor } from './MobileNavEditor'

afterEach(() => {
  cleanup()
  useSettingsStore.setState({ ...defaultPreferences })
})

function renderEditor() {
  render(<MemoryRouter><MobileNavEditor /></MemoryRouter>)
}

describe('MobileNavEditor', () => {
  it('previews the pinned pages and lists the rest under More', () => {
    renderEditor()
    expect(screen.getByLabelText('Overview, drag to reorder')).toBeInTheDocument()
    expect(screen.getByLabelText('Calendar, drag to the bar')).toBeInTheDocument()
    expect(screen.getByText('3 of 3 pinned.', { exact: false })).toBeInTheDocument()
  })

  it('unpins a page with its remove button and pins another with Add', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.click(screen.getByRole('button', { name: 'Remove Activity from the bar' }))
    expect(useSettingsStore.getState().mobileNavIds).toEqual(['overview', 'assets'])
    await user.click(screen.getByRole('button', { name: 'Add Calendar to the bar' }))
    expect(useSettingsStore.getState().mobileNavIds).toEqual(['overview', 'assets', 'calendar'])
  })

  it('disables Add when the bar is full and keeps at least one page pinned', async () => {
    renderEditor()
    expect(screen.getByRole('button', { name: 'Add Calendar to the bar' })).toBeDisabled()
    useSettingsStore.setState({ mobileNavIds: ['assets'] })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Assets from the bar' })).toBeDisabled())
  })

  it('resets to the default pages', async () => {
    const user = userEvent.setup()
    useSettingsStore.setState({ mobileNavIds: ['calendar'] })
    renderEditor()
    await user.click(screen.getByRole('button', { name: 'Reset to default' }))
    expect(useSettingsStore.getState().mobileNavIds).toEqual(['overview', 'activity', 'assets'])
  })
})
