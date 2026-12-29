import { z } from 'zod'
import { createDocumentSync } from '../../shared/sync/document-sync'
import { scopedStorageName } from '../../shared/storage-scope'

const storageKey = scopedStorageName('kinsen-bca-email-config')

export const bankEmailConfigurationSchema = z.object({
  gmailAddress: z.string().trim().email('Enter a valid Gmail mailbox address.'),
  senderAddress: z.string().trim().email('Enter the sender address from a BCA transaction email.'),
  categoryId: z.string(),
})
export type BankEmailConfiguration = z.infer<typeof bankEmailConfigurationSchema>
export const emptyBankEmailConfiguration: BankEmailConfiguration = { gmailAddress: '', senderAddress: '', categoryId: '' }

export function readBankEmailConfiguration(): BankEmailConfiguration {
  try {
    const stored = window.localStorage.getItem(storageKey)
    if (!stored) return emptyBankEmailConfiguration
    const result = bankEmailConfigurationSchema.safeParse(JSON.parse(stored))
    return result.success ? result.data : emptyBankEmailConfiguration
  } catch {
    return emptyBankEmailConfiguration
  }
}

/** Throws when browser storage is unavailable. An empty configuration removes the stored copy. */
export function writeBankEmailConfiguration(configuration: BankEmailConfiguration): void {
  if (isEmpty(configuration)) window.localStorage.removeItem(storageKey)
  else window.localStorage.setItem(storageKey, JSON.stringify(configuration))
}

const isEmpty = (configuration: BankEmailConfiguration) => !configuration.gmailAddress && !configuration.senderAddress && !configuration.categoryId

export const bankEmailSync = createDocumentSync<BankEmailConfiguration>({
  key: 'bank-email',
  read: readBankEmailConfiguration,
  write: writeBankEmailConfiguration,
  empty: emptyBankEmailConfiguration,
  isEmpty,
  // Cleared fields are valid here (a cleared configuration is synced as blanks), so only the shape is checked.
  parse: (raw) => {
    const result = z.object({ gmailAddress: z.string(), senderAddress: z.string(), categoryId: z.string() }).safeParse(raw)
    return result.success ? result.data : null
  },
  merge: (_server, local) => local,
})
