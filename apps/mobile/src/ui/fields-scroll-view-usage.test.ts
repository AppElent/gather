/**
 * Every page with fields under a header goes through `FieldsScrollView`, so
 * its keyboard insets come with the overflow that skips React Native's scroll
 * clamp (APP-1872, APP-1881).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

test('no screen pairs keyboard insets with the header inset by hand', () => {
  const src = fileURLToPath(new URL('..', import.meta.url))
  const files = (readdirSync(src, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(src, file))
  const offenders = files.filter((file) => {
    if (file.endsWith('fields-scroll-view.tsx')) return false
    const text = readFileSync(file, 'utf8')
    return (
      /^\s*automaticallyAdjustKeyboardInsets\b/m.test(text) &&
      /contentInsetAdjustmentBehavior="automatic"/.test(text)
    )
  })
  expect(offenders.map((file) => relative(src, file))).toEqual([])
})
