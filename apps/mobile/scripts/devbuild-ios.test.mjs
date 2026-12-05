// Runs in the root Vitest suite (`pnpm test`, project `scripts`).
import { describe, expect, it } from 'vitest'
import { parseArgs, phoneAppPath, pickSimulator } from './devbuild-ios.mjs'

const PRODUCTS = '/DerivedData/GatherDev-abc/Build/Products'

/** One `xcodebuild -showBuildSettings -json` entry. */
function target(name, platform, wrapper) {
  return {
    target: name,
    buildSettings: {
      FULL_PRODUCT_NAME: `${name}.${wrapper}`,
      PLATFORM_NAME: platform,
      TARGET_BUILD_DIR: `${PRODUCTS}/Debug-${platform}`,
      WRAPPER_EXTENSION: wrapper,
    },
  }
}

describe('phoneAppPath', () => {
  it('picks the phone app over the watch app, the widgets and the share extension (APP-1304)', () => {
    // expo run:ios took the last product name, `widgets`, and looked for widgets.app.
    const entries = [
      target('GatherDev', 'iphonesimulator', 'app'),
      target('ShareExtension', 'iphonesimulator', 'appex'),
      target('watch', 'watchsimulator', 'app'),
      target('watch-widgets', 'watchsimulator', 'appex'),
      target('widgets', 'iphonesimulator', 'appex'),
      { target: 'Pods-GatherDev', buildSettings: { WRAPPER_EXTENSION: 'framework', PLATFORM_NAME: 'iphonesimulator' } },
    ]
    expect(phoneAppPath(entries)).toBe(`${PRODUCTS}/Debug-iphonesimulator/GatherDev.app`)
  })

  it('fails when no iOS app target is listed', () => {
    expect(() => phoneAppPath([target('watch', 'watchsimulator', 'app')])).toThrow(/found 0/)
  })
})

describe('parseArgs', () => {
  it('takes the device and configuration and passes the rest to expo', () => {
    expect(parseArgs(['--device', 'iPhone 17', '--max-workers', '2', '--port=8091'])).toEqual({
      device: 'iPhone 17',
      port: '8091',
      configuration: 'Debug',
      rest: ['--max-workers', '2', '--port', '8091'],
    })
    expect(parseArgs(['-d', 'ABC', '--configuration', 'Release'])).toMatchObject({
      device: 'ABC',
      configuration: 'Release',
      rest: [],
    })
  })

  it("defaults the Metro port to run-mobile's port", () => {
    expect(parseArgs([], '8092')).toMatchObject({ port: '8092', rest: ['--port', '8092'] })
    expect(parseArgs(['-p', '9000'], '8092')).toMatchObject({ port: '9000', rest: ['--port', '9000'] })
  })

  it('keeps the port for the build but not for expo with --no-bundler, which refuses both', () => {
    expect(parseArgs(['--no-bundler'], '8092')).toMatchObject({ port: '8092', rest: ['--no-bundler'] })
  })

  it('refuses --binary, which skips the build', () => {
    expect(() => parseArgs(['--binary', 'x.app'])).toThrow(/--binary/)
  })
})

describe('pickSimulator', () => {
  const devices = {
    'com.apple.CoreSimulator.SimRuntime.watchOS-27-0': [
      { name: 'Apple Watch', udid: 'W', state: 'Booted', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [
      { name: 'iPad Pro', udid: 'P', state: 'Booted', isAvailable: true },
      { name: 'iPhone 17 Pro', udid: 'A', state: 'Shutdown', isAvailable: true },
      { name: 'iPhone 17', udid: 'B', state: 'Booted', isAvailable: true },
      { name: 'iPhone Air', udid: 'C', state: 'Booted', isAvailable: false },
    ],
  }

  it('prefers a booted iPhone, never a watch or iPad', () => {
    expect(pickSimulator(devices, '').udid).toBe('B')
  })

  it('finds a named or UDID simulator', () => {
    expect(pickSimulator(devices, 'iPhone 17 Pro').udid).toBe('A')
    expect(pickSimulator(devices, 'P').udid).toBe('P')
    expect(() => pickSimulator(devices, 'W')).toThrow(/no available iOS simulator/)
  })

  it('falls back to the first available iPhone', () => {
    const shutdown = {
      'iOS-27-0': [{ name: 'iPhone 17 Pro', udid: 'A', state: 'Shutdown', isAvailable: true }],
    }
    expect(pickSimulator(shutdown, '').udid).toBe('A')
  })
})
