import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AssetLineChart } from './AssetLineChart'

/** jsdom does no layout, so ResponsiveContainer measures 0; report a fixed size so the chart mounts. */
function stubViewport(width: number) {
  class ResizeObserverStub {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      const rect = { width, height: 240, top: 0, left: 0, x: 0, y: 0, bottom: 240, right: width, toJSON: () => ({}) }
      this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width })
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: width })
}

const points = [
  { date: '2026-01-01', value: 10_000_000 },
  { date: '2026-01-02', value: 20_000_000 },
  { date: '2026-02-01', value: 30_000_000 },
]

beforeEach(() => stubViewport(640))
afterEach(cleanup)

describe('AssetLineChart', () => {
  it('draws the value area chart with a labelled description', () => {
    const { container } = render(<AssetLineChart points={points} description="Total asset value" />)

    expect(container.querySelector('.recharts-surface')).toBeInTheDocument()
    expect(container.querySelector('.recharts-area-curve')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Total asset value, .*Jan.*2026 to .*Feb.*2026/ })).toBeInTheDocument()
    expect(screen.getByText(/ranges from Rp\s?10\.000\.000 to Rp\s?30\.000\.000/)).toBeInTheDocument()
  })

  it('exposes every dated value, including intermediate observations, in an expandable table', () => {
    render(<AssetLineChart points={points} />)

    fireEvent.click(screen.getByText('View all 3 dated values'))
    expect(screen.getByRole('table', { name: 'Asset value history dated values' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /2 January 2026.*20/ })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /1 January 2026.*10/ })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /1 February 2026.*30/ })).toBeInTheDocument()
  })

  it('renders a single observation with a visible marker and finite geometry', () => {
    const { container } = render(<AssetLineChart points={[{ date: '2026-05-14', value: 50_000_000 }]} />)

    expect(container.querySelectorAll('.recharts-area-dot').length).toBe(1)
    const path = container.querySelector('.recharts-area-curve')?.getAttribute('d') ?? ''
    expect(path).not.toMatch(/NaN|Infinity/)
  })

  it('handles several observations that share one date', () => {
    const { container } = render(<AssetLineChart points={[
      { date: '2026-07-04', value: 10_000_000 },
      { date: '2026-07-04', value: 20_000_000 },
    ]} />)

    const path = container.querySelector('.recharts-area-curve')?.getAttribute('d') ?? ''
    expect(path).not.toMatch(/NaN|Infinity/)
  })

  it('explains what to add when there is no history', () => {
    render(<AssetLineChart points={[]} />)
    expect(screen.getByText(/Add an opening balance or valuation/)).toBeInTheDocument()
  })
})
