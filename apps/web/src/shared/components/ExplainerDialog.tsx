import { useState, type ReactNode } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { FormDialog } from './FormDialog'

type ExplainerDialogProps = {
  /** Text of the button that opens the dialog. */
  triggerLabel: string
  title: string
  description?: string
  triggerClassName?: string
  children: ReactNode
}

/** A "How is this calculated?" button that opens its explanation in a dialog (a bottom sheet on mobile). */
export function ExplainerDialog({ triggerLabel, title, description, triggerClassName, children }: ExplainerDialogProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button label={triggerLabel} type="button" variant="ghost" size="sm" className={triggerClassName} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <FormDialog open={open} title={title} description={description} mobileHeight="hug" width={460} onClose={() => setOpen(false)}>
        {children}
      </FormDialog>
    </>
  )
}
