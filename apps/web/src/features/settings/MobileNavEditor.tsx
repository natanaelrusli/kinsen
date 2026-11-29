import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Stack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useState } from 'react'
import { Icon } from '../../shared/components/Icon'
import { mobileNavOptions } from '../../shared/components/AppShell'
import { defaultMobileNavIds, maxMobileNavItems, useSettingsStore } from '../../shared/state/settings-store'

const BAR_ZONE = 'mobile-nav-bar-zone'
const MORE_ZONE = 'mobile-nav-more-zone'
// Mirrors the real bar: this many pages sit left of the centered "New expense" button.
const SLOTS_BEFORE_ADD = 2

// Prefer the page under the pointer over the big drop zones that contain it.
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const pages = hits.filter((hit) => hit.id !== BAR_ZONE && hit.id !== MORE_ZONE && hit.id !== args.active.id)
  if (pages.length > 0) return pages
  return hits.length > 0 ? hits : rectIntersection(args)
}

const optionById = new Map(mobileNavOptions.map((option) => [option.id, option]))

function Chip({ id, dragging }: { id: string; dragging?: boolean }) {
  const option = optionById.get(id)
  if (!option) return null
  return (
    <Stack align="center" gap={1} className={dragging ? 'nav-editor-chip nav-editor-chip-overlay' : 'nav-editor-chip'}>
      <Icon name={option.icon} size={20} aria-hidden="true" />
      <Text type="supporting">{option.label}</Text>
    </Stack>
  )
}

function BarSlot({ id, onRemove, canRemove }: { id: string; onRemove: () => void; canRemove: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  const label = optionById.get(id)?.label ?? id
  return (
    <Stack ref={setNodeRef} className="nav-editor-slot" data-dragging={isDragging ? 'true' : undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}>
      <Stack className="nav-editor-handle" {...attributes} {...listeners} aria-label={`${label}, drag to reorder`}><Chip id={id} /></Stack>
      <IconButton label={`Remove ${label} from the bar`} className="nav-editor-remove" size="sm" variant="ghost" isDisabled={!canRemove}
        icon={<Icon name="close" size={14} aria-hidden="true" />} onClick={onRemove} />
    </Stack>
  )
}

function MoreRow({ id, canAdd, onAdd }: { id: string; canAdd: boolean; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id })
  const option = optionById.get(id)
  if (!option) return null
  return (
    <Stack ref={setNodeRef} direction="horizontal" align="center" justify="between" className="nav-editor-row" data-dragging={isDragging ? 'true' : undefined}>
      <Stack direction="horizontal" align="center" gap={3} className="nav-editor-handle" {...attributes} {...listeners} aria-label={`${option.label}, drag to the bar`}>
        <Icon name={option.icon} size={19} aria-hidden="true" />
        <Text>{option.label}</Text>
      </Stack>
      <Button label="Add" size="sm" variant="secondary" isDisabled={!canAdd} aria-label={`Add ${option.label} to the bar`} onClick={onAdd} />
    </Stack>
  )
}

/**
 * Live preview of the phone's bottom bar. Drag pages to reorder them, drag a page out of More onto the bar
 * to pin it (onto a full bar it replaces the page it lands on), or drag it back to More to unpin it.
 * Every drag also has a button and keyboard equivalent.
 */
function MobileNavEditorBody({ activeId }: { activeId: string | null }) {
  const mobileNavIds = useSettingsStore((state) => state.mobileNavIds)
  const setMobileNavIds = useSettingsStore((state) => state.setMobileNavIds)
  const pinned = mobileNavIds.filter((id) => optionById.has(id))
  const more = mobileNavOptions.filter((option) => !pinned.includes(option.id)).map((option) => option.id)
  const full = pinned.length >= maxMobileNavItems

  const { setNodeRef: setBarZone, isOver: overBar } = useDroppable({ id: BAR_ZONE })
  const { setNodeRef: setMoreZone, isOver: overMore } = useDroppable({ id: MORE_ZONE })

  const before = pinned.slice(0, SLOTS_BEFORE_ADD)
  const after = pinned.slice(SLOTS_BEFORE_ADD)
  const empty = Math.max(0, maxMobileNavItems - pinned.length)

  const renderSlot = (id: string) => <BarSlot key={id} id={id} canRemove={pinned.length > 1} onRemove={() => setMobileNavIds(pinned.filter((item) => item !== id))} />

  return (
    <>
      <Stack gap={5}>
        <Stack gap={2}>
          <Text weight="semibold">Preview</Text>
          <Text type="supporting">This is your phone’s bottom bar. Drag pages to reorder them. Press and hold on a touch screen, or focus a page and use Space and the arrow keys.</Text>
          <Stack ref={setBarZone} direction="horizontal" align="stretch" gap={2} className="nav-editor-bar" data-over={overBar ? 'true' : undefined} aria-label="Bottom bar preview">
            <SortableContext items={pinned} strategy={horizontalListSortingStrategy}>
              {before.map(renderSlot)}
              {pinned.length < SLOTS_BEFORE_ADD && Array.from({ length: Math.min(empty, SLOTS_BEFORE_ADD - pinned.length) }, (_, index) => <Stack key={`empty-before-${index}`} className="nav-editor-empty" aria-hidden="true" />)}
              <Stack align="center" justify="center" className="nav-editor-add" aria-hidden="true"><Icon name="plus" size={22} /></Stack>
              {after.map(renderSlot)}
              {pinned.length >= SLOTS_BEFORE_ADD && empty > 0 && Array.from({ length: empty }, (_, index) => <Stack key={`empty-after-${index}`} className="nav-editor-empty" aria-hidden="true" />)}
            </SortableContext>
            <Stack align="center" gap={1} className="nav-editor-chip nav-editor-fixed" aria-hidden="true"><Icon name="more" size={20} /><Text type="supporting">More</Text></Stack>
          </Stack>
          <Text type="supporting">{pinned.length} of {maxMobileNavItems} pinned. The centered button and More are always there.</Text>
        </Stack>

        <Stack ref={setMoreZone} gap={1} className="nav-editor-more" data-over={overMore && activeId !== null && pinned.includes(activeId) ? 'true' : undefined}>
          <Text weight="semibold">More menu</Text>
          <Text type="supporting">{full ? 'The bar is full. Drag a page onto one on the bar to swap them, or remove one first.' : 'Drag a page onto the bar to pin it.'}</Text>
          {more.map((id) => <MoreRow key={id} id={id} canAdd={!full} onAdd={() => setMobileNavIds([...pinned, id])} />)}
          {more.length === 0 && <Text type="supporting">Every page is pinned to the bar.</Text>}
        </Stack>
        <Button label="Reset to default" variant="secondary" onClick={() => setMobileNavIds([...defaultMobileNavIds])} />
      </Stack>
    </>
  )
}

export function MobileNavEditor() {
  const mobileNavIds = useSettingsStore((state) => state.mobileNavIds)
  const setMobileNavIds = useSettingsStore((state) => state.setMobileNavIds)
  const [activeId, setActiveId] = useState<string | null>(null)
  const pinned = mobileNavIds.filter((id) => optionById.has(id))
  const more = mobileNavOptions.filter((option) => !pinned.includes(option.id)).map((option) => option.id)
  const full = pinned.length >= maxMobileNavItems

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // A short press keeps vertical scrolling on the settings page working.
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null)
    if (!over) return
    const id = String(active.id)
    const overId = String(over.id)
    if (pinned.includes(id)) {
      if (pinned.includes(overId)) setMobileNavIds(arrayMove(pinned, pinned.indexOf(id), pinned.indexOf(overId)))
      else if (pinned.length > 1) setMobileNavIds(pinned.filter((item) => item !== id))
      return
    }
    if (overId === MORE_ZONE || more.includes(overId)) return
    if (pinned.includes(overId)) {
      const index = pinned.indexOf(overId)
      setMobileNavIds(full ? pinned.map((item, position) => (position === index ? id : item)) : [...pinned.slice(0, index), id, ...pinned.slice(index)])
    } else if (!full) setMobileNavIds([...pinned, id])
  }

  return (
    <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={({ active }: DragStartEvent) => setActiveId(String(active.id))}
      onDragCancel={() => setActiveId(null)} onDragEnd={onDragEnd}>
      <MobileNavEditorBody activeId={activeId} />
      <DragOverlay>{activeId ? <Chip id={activeId} dragging /> : null}</DragOverlay>
    </DndContext>
  )
}
