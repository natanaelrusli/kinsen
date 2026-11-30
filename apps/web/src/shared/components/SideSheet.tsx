import { useEffect, useLayoutEffect, useRef, useState, type AnimationEvent, type ReactNode } from 'react'
import { Dialog } from '@astryxdesign/core/Dialog'

const EXIT_ANIMATION_NAME = 'side-sheet-exit'

type SideSheetProps = {
  open: boolean
  onClose: () => void
  width?: number | string
  children: ReactNode
}

/**
 * A full-height panel pinned to the inline end edge. It slides in from the edge and slides back out
 * on close: the dialog stays mounted until its exit animation ends (or immediately for reduced motion).
 */
export function SideSheet({ open, onClose, width = 440, children }: SideSheetProps) {
  const [dialogOpen, setDialogOpen] = useState(open)
  const [isClosing, setIsClosing] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useLayoutEffect(() => {
    if (open) {
      setIsClosing(false)
      setDialogOpen(true)
    } else if (dialogOpen) {
      setIsClosing(true)
    }
  }, [open, dialogOpen])

  function finishClose() {
    setIsClosing(false)
    setDialogOpen(false)
  }

  useEffect(() => {
    if (!isClosing) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      finishClose()
      return
    }
    // Fallback in case animationend never fires (e.g. animations disabled).
    const timeout = window.setTimeout(finishClose, 400)
    return () => window.clearTimeout(timeout)
  }, [isClosing])

  function handleAnimationEnd(event: AnimationEvent<HTMLDialogElement>) {
    if (isClosing && event.target === event.currentTarget && event.animationName === EXIT_ANIMATION_NAME) finishClose()
  }

  return (
    <Dialog
      ref={dialogRef}
      className={`side-sheet${isClosing ? ' side-sheet-closing' : ''}`}
      isOpen={dialogOpen}
      onOpenChange={(next) => { if (!next) onClose() }}
      onAnimationEnd={handleAnimationEnd}
      purpose="info"
      width={width}
      maxHeight="100dvh"
      position={{ top: 0, bottom: 0, end: 0 }}
    >
      {children}
    </Dialog>
  )
}
