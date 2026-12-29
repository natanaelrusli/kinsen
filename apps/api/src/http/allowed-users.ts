/** Reads ALLOWED_USER_IDS (comma-separated Clerk user IDs). Unset or empty means every signed-in account; a typo stops the API. */
export function parseAllowedUserIds(value: string | undefined): ReadonlySet<string> | null {
  if (!value?.trim()) return null
  const ids = value.split(',').map((id) => id.trim())
  if (!ids.every((id) => /^user_[A-Za-z0-9_-]+$/.test(id))) {
    throw new Error('ALLOWED_USER_IDS must be Clerk user IDs separated by commas, for example user_abc,user_def.')
  }
  return new Set(ids)
}
