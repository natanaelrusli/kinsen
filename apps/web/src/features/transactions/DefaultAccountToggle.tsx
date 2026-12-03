import { Switch } from '@astryxdesign/core/Switch'

/** Lets the form promote the chosen "Paid from" account to the default for new expenses. */
export function DefaultAccountToggle({ visible, value, onChange }: { visible: boolean; value: boolean; onChange: (value: boolean) => void }) {
  if (!visible) return null
  return <Switch label="Use as my default account" description="New expenses will start with this account selected." labelPosition="start" labelSpacing="spread" value={value} onChange={onChange} />
}
