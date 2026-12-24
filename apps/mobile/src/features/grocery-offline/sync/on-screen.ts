/**
 * Whether a view at `y` of height `height` in the window shows in the part
 * of it nothing covers, from `top` (below the header) to `bottom`: at least
 * half of it, as a shopper glancing at the list would read it (APP-2128).
 * Pure, apart from the notice that measures it.
 */
export function onScreen(y: number, height: number, top: number, bottom: number) {
  if (height <= 0) return false
  const shown = Math.min(y + height, bottom) - Math.max(y, top)
  return shown >= height / 2
}
