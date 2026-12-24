/**
 * Whether a view at `y` of height `height` in the window is on screen: at
 * least half of it, as a shopper glancing at the list would read it
 * (APP-2128). Pure, apart from the notice that measures it.
 */
export function onScreen(y: number, height: number, windowHeight: number) {
  if (height <= 0) return false
  const shown = Math.min(y + height, windowHeight) - Math.max(y, 0)
  return shown >= height / 2
}
