/**
 * The native patches behind the widgets' killed-app refresh (APP-1902): each
 * lands once, and a changed Expo template fails prebuild instead of building
 * an app that never starts headlessly.
 */
import { createRequire } from 'node:module'
import { expect, test } from 'vitest'

const require = createRequire(import.meta.url)
const { patchAppDelegate, patchSceneDelegate } = require('./with-headless-react-native.js') as {
  patchAppDelegate: (contents: string) => string
  patchSceneDelegate: (contents: string) => string
}

const APP_DELEGATE = `class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  public override func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = ExpoReactNativeFactory(delegate: delegate)
    reactNativeFactory = factory
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`

const SCENE_DELEGATE = `internal import Expo

@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
`

test('AppDelegate schedules the start once, before launching finishes', () => {
  const patched = patchAppDelegate(APP_DELEGATE)
  expect(patched).toContain(
    'HeadlessReactNative.shared.scheduleStart(application, factory: factory)\n    return super.application(',
  )
  expect(patchAppDelegate(patched)).toBe(patched)
})

test('SceneDelegate connects through the helper once and keeps the extension point', () => {
  const patched = patchSceneDelegate(SCENE_DELEGATE)
  expect(patched.startsWith('import UIKit\n')).toBe(true)
  expect(patched).toContain('HeadlessReactNative.shared.sceneWillConnect {')
  expect(patched).toContain('super.scene(scene, willConnectTo: session, options: connectionOptions)')
  expect(patched).toContain('// Extension point for config plugins.')
  expect(patchSceneDelegate(patched)).toBe(patched)
})

test('a changed template fails loudly', () => {
  expect(() => patchAppDelegate('class AppDelegate {}')).toThrow(/AppDelegate.swift no longer matches/)
  expect(() => patchSceneDelegate('class SceneDelegate {}')).toThrow(/SceneDelegate.swift no longer matches/)
})
