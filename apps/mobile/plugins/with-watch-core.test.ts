/**
 * The watch targets (APP-1102): the watch app and its widgets compile one
 * core (`targets/watch-core/`) and share one App Group per variant. A wrong
 * group name builds fine and leaves every widget saying "not paired", so
 * these tests pin it against `AppGroup.identifier` in Swift.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { ExpoConfig } from 'expo/config'
import { afterEach, describe, expect, test, vi } from 'vitest'

import appJson from '../app.json'
import appConfig from '../app.config'

const require = createRequire(import.meta.url)
const { addWatchCore } = require('./with-watch-core.js') as {
  addWatchCore: (project: unknown) => string[]
}
type Target = (config: ExpoConfig) => {
  bundleIdentifier: string
  entitlements?: Record<string, string[]>
}
const watchTarget: Target = require('../targets/watch/expo-target.config.js')
const cardTarget: Target = require('../targets/watch-card/expo-target.config.js')
const widgetTarget: Target = require('../targets/watch-widgets/expo-target.config.js')

function configFor(variant: string): ExpoConfig {
  vi.stubEnv('APP_VARIANT', variant)
  return appConfig({ config: appJson.expo as ExpoConfig } as Parameters<typeof appConfig>[0])
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('watch App Group', () => {
  test.each([
    ['production', 'group.com.appelent.gather.watch'],
    ['preview', 'group.com.appelent.gather.preview.watch'],
    ['development', 'group.com.appelent.gather.dev.watch'],
  ])('%s: the watch app and its widgets share %s', (variant, group) => {
    const config = configFor(variant)
    for (const target of [watchTarget, widgetTarget, cardTarget]) {
      expect(target(config).entitlements?.['com.apple.security.application-groups']).toEqual([group])
    }
    expect(cardTarget(config).bundleIdentifier).toBe('.watchkitapp.card')
    expect(widgetTarget(config).bundleIdentifier).toBe('.watchkitapp.widgets')
  })
})

describe('target names', () => {
  // EAS looks up a target's credentials by the sanitized product name that
  // @bacons/apple-targets hands it, while the Xcode target keeps `name` as
  // written. A hyphen made the two differ and failed every build (APP-1102).
  test.each(['watch', 'watch-widgets', 'watch-card', 'widgets'])('targets/%s is named in letters and digits only', (folder) => {
    const target = require(`../targets/${folder}/expo-target.config.js`)
    const { name } = target(configFor('preview'))
    expect(name).toMatch(/^[A-Za-z0-9]+$/)
  })
})

test('only the separate loyalty card extension requests location', () => {
  const source = (file: string) => readFileSync(new URL(`../targets/${file}`, import.meta.url), 'utf8')
  expect(source('watch-widgets/Info.plist')).not.toContain('NSWidgetWantsLocation')
  expect(source('watch-widgets/GatherWidgets.swift')).not.toContain('CardWidget()')
  expect(source('watch-card/Info.plist')).toMatch(/<key>NSWidgetWantsLocation<\/key>\s*<true\/>/)
  expect(source('watch-card/CardWidget.swift')).toContain('kind: "card"')
})

function project() {
  let index = 0
  return {
    hash: {
      project: {
        objects: {
          PBXGroup: {
            TARGETS: { isa: 'PBXGroup', path: '"../targets"', children: [{ value: 'WATCH', comment: 'watch' }] },
            TARGETS_comment: 'expo:targets',
          },
          PBXNativeTarget: {
            APP: { isa: 'PBXNativeTarget', name: 'Gather' },
            W: { isa: 'PBXNativeTarget', name: 'watch', fileSystemSynchronizedGroups: [{ value: 'WATCH' }] },
            WC: { isa: 'PBXNativeTarget', name: 'watchcard' },
            WW: { isa: 'PBXNativeTarget', name: 'watchwidgets' },
          },
        } as Record<string, Record<string, any>>,
      },
    },
    generateUuid: (): string => (index++ === 0 ? 'CORE' : 'UI'),
  }
}

describe('addWatchCore', () => {
  test('shares core with all Watch targets and widget UI only with extensions', () => {
    const pbx = project()
    expect(addWatchCore(pbx)).toEqual(['watch', 'watchwidgets', 'watchcard'])
    const { objects } = pbx.hash.project
    expect(objects.PBXFileSystemSynchronizedRootGroup.CORE).toMatchObject({ path: 'watch-core' })
    expect(objects.PBXGroup.TARGETS.children).toContainEqual({ value: 'CORE', comment: 'watch-core' })
    expect(objects.PBXNativeTarget.W.fileSystemSynchronizedGroups).toContainEqual({ value: 'CORE', comment: 'watch-core' })
    expect(objects.PBXNativeTarget.W.fileSystemSynchronizedGroups).not.toContainEqual({ value: 'UI', comment: 'watch-widget-ui' })
    for (const target of [objects.PBXNativeTarget.WW, objects.PBXNativeTarget.WC]) {
      expect(target.fileSystemSynchronizedGroups).toEqual([
        { value: 'CORE', comment: 'watch-core' },
        { value: 'UI', comment: 'watch-widget-ui' },
      ])
    }
    expect(objects.PBXNativeTarget.APP.fileSystemSynchronizedGroups).toBeUndefined()

    // A second run (prebuild without --clean) changes nothing.
    pbx.generateUuid = () => 'OTHER'
    expect(addWatchCore(pbx)).toEqual([])
    expect(objects.PBXGroup.TARGETS.children.filter((child: { value: string }) => child.value !== 'WATCH')).toHaveLength(2)
  })

  test('fails the prebuild when a watch target is missing', () => {
    const pbx = project()
    delete pbx.hash.project.objects.PBXNativeTarget.WW
    expect(() => addWatchCore(pbx)).toThrow(/watchwidgets/)
  })
})
