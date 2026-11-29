/**
 * A QR code as rows of dark runs, so the TV draws it with plain Views:
 * `react-native-svg` does not install on tvOS (APP-642). `bwip-js/generic`
 * encodes it, as it does the watch's codes (`convex/lib/watchBarcodes.ts`).
 */
import bwipjs from 'bwip-js/generic'

export type QrMatrix = {
  /** Modules per side, without the quiet zone. */
  size: number
  /** Per row, the dark runs as [first module, length]. */
  rows: Array<Array<[number, number]>>
}

/** Null when the text does not fit a QR code. */
export function qrMatrix(text: string): QrMatrix | null {
  let raw: { pixs: ArrayLike<number>; pixx: number; pixy: number } | undefined
  // `eclevel` is a BWIPP option bwip-js passes through but does not type.
  const options = { bcid: 'qrcode', text, eclevel: 'M' } as Parameters<
    typeof bwipjs.raw
  >[0]
  try {
    raw = bwipjs.raw(options)[0] as typeof raw
  } catch {
    return null
  }
  if (!raw || !('pixs' in raw) || raw.pixx !== raw.pixy) return null
  const { pixs, pixx: size } = raw
  const rows: QrMatrix['rows'] = []
  for (let y = 0; y < size; y++) {
    const runs: Array<[number, number]> = []
    let start = -1
    for (let x = 0; x <= size; x++) {
      const dark = x < size && pixs[y * size + x] === 1
      if (dark && start < 0) start = x
      else if (!dark && start >= 0) {
        runs.push([start, x - start])
        start = -1
      }
    }
    rows.push(runs)
  }
  return { size, rows }
}
