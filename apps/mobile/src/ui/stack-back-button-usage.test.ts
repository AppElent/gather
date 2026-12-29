/**
 * Every native stack draws its back button from `stackBackButton`, so none of
 * them brings back the history menu shake-to-report cannot hold (APP-2192).
 *
 * The check reads source text per file: a file that renders a `<Stack>`
 * navigator spreads or passes `stackBackButton`, and no file sets the back
 * button's display mode or menu by hand.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { stackBackButton } from './stack-back-button'

const mobile = fileURLToPath(new URL('../..', import.meta.url))
const sources = ['src', 'app'].flatMap((dir) =>
  (readdirSync(join(mobile, dir), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(mobile, dir, file)),
)
const offenders = (match: (text: string) => boolean) =>
  sources
    .filter((file) => !file.endsWith('stack-back-button.ts'))
    .filter((file) => match(readFileSync(file, 'utf8')))
    .map((file) => relative(mobile, file))

test('the shared back button has no history menu', () => {
  expect(stackBackButton.headerBackButtonMenuEnabled).toBe(false)
})

test('every Stack navigator uses the shared back button', () => {
  const navigators = offenders((text) => /<Stack[\s>]/.test(text))
  expect(navigators.length).toBeGreaterThanOrEqual(8)
  expect(
    offenders(
      (text) => /<Stack[\s>]/.test(text) && !/\bstackBackButton\b/.test(text),
    ),
  ).toEqual([])
})

test('no screen sets the back button by hand', () => {
  expect(
    offenders((text) =>
      /\bheaderBackButton(DisplayMode|MenuEnabled)\b/.test(text),
    ),
  ).toEqual([])
})
