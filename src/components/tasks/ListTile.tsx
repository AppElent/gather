import { plainListMark, type TaskListIcon } from '@gather/core/task-lists'
import type { TaskList } from '@gather/core/task-model'
import { Link2 } from 'lucide-react'
import { ModuleTile, type TileSize } from '../app/ModuleTile'

/** A list's own icon, as the lucide name the web draws it with. */
export const LIST_GLYPHS: Record<TaskListIcon, string> = {
  list: 'List',
  sparkles: 'Sparkles',
  suitcase: 'Luggage',
  cart: 'ShoppingCart',
  gift: 'Gift',
  house: 'House',
  papers: 'Files',
}

/** A list's tile: its own face, or the neutral link tile of a linked one. */
export function ListTile({
  list,
  size = 's',
}: {
  list: Pick<TaskList, 'provider' | 'icon' | 'color'> &
    Partial<Pick<TaskList, 'kind' | 'name' | 'grocery'>>
  size?: TileSize
}) {
  // A plain list wears its initial on a tint (APP-1262), so plain lists
  // side by side look different. Only at the row size it was drawn for.
  const mark =
    // A grocery list from before kinds reads as plain, but keeps its cart.
    list.provider === 'local' &&
    size === 's' &&
    !list.grocery &&
    list.kind &&
    list.name
      ? plainListMark({ ...list, kind: list.kind, name: list.name })
      : null
  if (mark) {
    return (
      <span
        aria-hidden="true"
        data-tile={size}
        data-list-mark={mark.color}
        style={{
          backgroundColor: `var(--${mark.color}-wash)`,
          color: `var(--${mark.color}-text)`,
        }}
        className="inline-flex size-[var(--size-tile-s)] shrink-0 items-center justify-center rounded-[var(--radius-tile-s)] font-rounded text-subhead font-bold"
      >
        {mark.initial}
      </span>
    )
  }
  if (list.provider === 'local') {
    return (
      <ModuleTile group={list.color} icon={LIST_GLYPHS[list.icon]} size={size} />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-[var(--size-tile-s)] shrink-0 items-center justify-center rounded-[var(--radius-tile-s)] bg-[var(--surface-2)] text-[var(--ink)]"
    >
      <Link2 className="size-4" />
    </span>
  )
}

/** A Member's initial in a round coin. */
export function Coin({ initial, label }: { initial: string; label?: string }) {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className="grid size-[26px] shrink-0 place-items-center rounded-[var(--radius-pill)] bg-[var(--surface-2)] text-[11px] font-bold text-[var(--ink)]"
    >
      {initial}
    </span>
  )
}
