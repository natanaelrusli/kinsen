/** Categorical series colors, shared with budget category colors so the app reads as one system. */
export const chartPalette = ['#547C66', '#5D8AA8', '#E9A23B', '#9B7EBD', '#D17B88', '#6C9A8B', '#D6A756', '#8A8F98'] as const

export function chartColor(index: number): string {
  return chartPalette[index % chartPalette.length]!
}

/** Compact rupiah for axes and tick labels: "1,3 jt" rather than "Rp 1,3 jt". */
export function stripRupiah(label: string): string {
  return label.replace(/^(-?)Rp\s?/, '$1')
}
