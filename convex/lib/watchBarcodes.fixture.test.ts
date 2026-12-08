/**
 * The `/watch/v1/cards` answer the watch's Swift tests read (APP-657): one
 * card per format, encoded by the server's own `watchBarcode`. The watch
 * suite rasterises each code the way the card screen does and decodes it
 * with Vision, so a change to the encoding shows up here as a changed file.
 * Regenerate with `pnpm exec vitest run convex/lib/watchBarcodes.fixture -u`.
 */
import { BARCODE_FORMATS, type BarcodeFormat } from '@gather/core/barcodes'
import { expect, test } from 'vitest'
import { watchBarcode } from './watchBarcodes'

/** Card numbers shaped like the ones real stores print. */
const NUMBERS: Record<BarcodeFormat, string> = {
  EAN_13: '8712345678906',
  EAN_8: '96385074',
  UPC_A: '036000291452',
  UPC_E: '01234565',
  CODE_128: '2620123456789012',
  CODE_39: 'GATHER-0042',
  CODE_93: 'GATHER-0042',
  CODABAR: '31117013206375',
  ITF: '12345678901231',
  QR: 'GATHER-CARD-0042-7731',
  PDF417: 'GATHER-CARD-0042-7731',
  AZTEC: 'GATHER-CARD-0042-7731',
  DATA_MATRIX: 'GATHER-CARD-0042-7731',
}

test('the watch fixture is what the server encodes', async () => {
  const answer = {
    version: 1,
    cards: BARCODE_FORMATS.map((format) => ({
      id: format.toLowerCase(),
      storeName: format,
      catalogKey: null,
      cardName: null,
      brandColor: '#0b7c75',
      holder: null,
      number: NUMBERS[format],
      format,
      barcode: watchBarcode(format, NUMBERS[format]),
    })),
  }
  for (const card of answer.cards) expect(card.barcode, card.format).not.toBeNull()
  await expect(`${JSON.stringify(answer)}\n`).toMatchFileSnapshot(
    '../../apps/mobile/targets/watch-core-tests/Fixtures/cards.json',
  )
})
