/**
 * The phone has three variants with one build each: Development, Preview (ad
 * hoc only) and Production. TestFlight takes the production build, so there is
 * no store-distribution `preview` profile (mobile distribution 3.0, APP-1381).
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'

const mobile = path.resolve(__dirname, '..', 'apps', 'mobile')
const eas = JSON.parse(fs.readFileSync(path.join(mobile, 'eas.json'), 'utf8'))
const scripts: Record<string, string> = JSON.parse(
  fs.readFileSync(path.join(mobile, 'package.json'), 'utf8'),
).scripts

test('the phone has exactly the development, preview-internal and production profiles', () => {
  expect(Object.keys(eas.build).sort()).toEqual(['development', 'preview-internal', 'production'])
  expect(Object.keys(eas.submit)).toEqual(['production'])
})

test('preview-internal is a self-contained ad hoc build of the Preview variant', () => {
  expect(eas.build['preview-internal']).toEqual({
    distribution: 'internal',
    autoIncrement: true,
    channel: 'preview',
    environment: 'preview',
    env: { APP_VARIANT: 'preview', SHARP_IGNORE_GLOBAL_LIBVIPS: '1' },
    android: { buildType: 'apk' },
  })
})

test('no phone script builds or submits a store preview build', () => {
  for (const command of Object.values(scripts)) {
    expect(command).not.toMatch(/--profile[ =]preview(?!-internal)/)
  }
  expect(scripts).not.toHaveProperty('deploy:preview')
  expect(scripts['build:preview:android']).toBe('eas build --platform android --profile preview-internal')
})
