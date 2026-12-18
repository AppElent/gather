/**
 * Every page with fields under a header goes through `FieldsScrollView` or
 * `fieldsScrollProps`, so its keyboard insets come with the overflow that
 * skips React Native's scroll clamp (APP-1872, APP-1881).
 *
 * The check reads source text per file: a file that names both props by hand
 * fails, even when they sit on different scroll views. Split such a file, or
 * use the wrapper for the page.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const mobile = fileURLToPath(new URL('../..', import.meta.url))
const sources = ['src', 'app'].flatMap((dir) =>
  (readdirSync(join(mobile, dir), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(mobile, dir, file)),
)
const offenders = (match: (text: string) => boolean) =>
  sources
    .filter((file) => !file.endsWith('fields-scroll-view.tsx'))
    .filter((file) => match(readFileSync(file, 'utf8')))
    .map((file) => relative(mobile, file))

test('no screen pairs keyboard insets with the header inset by hand', () => {
  expect(
    offenders(
      (text) =>
        /\bautomaticallyAdjustKeyboardInsets\b/.test(text) &&
        /\bcontentInsetAdjustmentBehavior\b/.test(text),
    ),
  ).toEqual([])
})

test('no screen turns the overflow back off', () => {
  expect(offenders((text) => /scrollToOverflowEnabled=\{false\}/.test(text))).toEqual([])
})
