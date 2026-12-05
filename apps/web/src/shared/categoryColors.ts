/** Category swatches offered to new categories, cycled in order. */
export const CATEGORY_COLORS = ['#E9A23B', '#5D8AA8', '#9B7EBD', '#6C9A8B', '#D17B88', '#D6A756', '#547C66'] as const

const FALLBACK_COLOR = CATEGORY_COLORS[3]

/** The swatch for the category that would be created after `existingCount` others. */
export function nextCategoryColor(existingCount: number): string {
  return CATEGORY_COLORS[existingCount % CATEGORY_COLORS.length] ?? FALLBACK_COLOR
}
