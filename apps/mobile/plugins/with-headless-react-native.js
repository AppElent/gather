/**
 * Starts React Native without a window when iOS launches a killed Gather in the
 * background, so the widgets' background refresh runs then too (APP-1902).
 *
 * The native part is `headless-react-native/HeadlessReactNative.swift`, which
 * explains how it works. This plugin copies it into the app target, calls it
 * from `AppDelegate`, and routes `SceneDelegate`'s connection through it so a
 * scene that connects later reuses the host. Register it after
 * `./plugins/disable-shake-to-edit`; it keeps that plugin's anchor. Idempotent.
 */
const fs = require('node:fs')
const path = require('node:path')
const {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withXcodeProject,
} = require('expo/config-plugins')

const SWIFT_FILE = 'HeadlessReactNative.swift'
const SWIFT_SOURCE = path.join(__dirname, 'headless-react-native', SWIFT_FILE)

const APP_DELEGATE_ANCHOR =
  'return super.application(application, didFinishLaunchingWithOptions: launchOptions)'
const APP_DELEGATE_CALL = 'HeadlessReactNative.shared.scheduleStart(application, factory: factory)'

const SCENE_DELEGATE_ANCHOR = '// Extension point for config plugins.'
const SCENE_DELEGATE_MARKER = 'HeadlessReactNative.shared.sceneWillConnect'
const SCENE_DELEGATE_OVERRIDE = `// A host started without a scene (APP-1902) may still be loading its bundle.
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    ${SCENE_DELEGATE_MARKER} {
      super.scene(scene, willConnectTo: session, options: connectionOptions)
      HeadlessReactNative.shared.sceneDidConnect()
    }
  }

  `

/** Calls the helper once the factory exists, before `super` finishes launching. */
function patchAppDelegate(contents) {
  if (contents.includes(APP_DELEGATE_CALL)) return contents
  if (!contents.includes(APP_DELEGATE_ANCHOR) || !/\blet factory = /.test(contents)) {
    throw new Error(
      "with-headless-react-native: AppDelegate.swift no longer matches; update the plugin's anchor.",
    )
  }
  return contents.replace(APP_DELEGATE_ANCHOR, `${APP_DELEGATE_CALL}\n    ${APP_DELEGATE_ANCHOR}`)
}

/** Routes the scene's connection through the helper. */
function patchSceneDelegate(contents) {
  if (contents.includes(SCENE_DELEGATE_MARKER)) return contents
  if (!contents.includes(SCENE_DELEGATE_ANCHOR) || !contents.includes('ExpoAppSceneDelegate')) {
    throw new Error(
      "with-headless-react-native: SceneDelegate.swift no longer matches; update the plugin's anchor.",
    )
  }
  const withUIKit = contents.includes('import UIKit') ? contents : `import UIKit\n${contents}`
  return withUIKit.replace(SCENE_DELEGATE_ANCHOR, `${SCENE_DELEGATE_OVERRIDE}${SCENE_DELEGATE_ANCHOR}`)
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withHeadlessReactNative = (config) => {
  config = withAppDelegate(config, (modConfig) => {
    if (modConfig.modResults.language !== 'swift') {
      throw new Error('with-headless-react-native: AppDelegate is not Swift.')
    }
    modConfig.modResults.contents = patchAppDelegate(modConfig.modResults.contents)
    return modConfig
  })

  config = withDangerousMod(config, [
    'ios',
    async (modConfig) => {
      const { projectRoot, platformProjectRoot } = modConfig.modRequest
      const folder = path.join(platformProjectRoot, IOSConfig.XcodeUtils.getProjectName(projectRoot))
      fs.copyFileSync(SWIFT_SOURCE, path.join(folder, SWIFT_FILE))
      const sceneDelegate = path.join(folder, 'SceneDelegate.swift')
      fs.writeFileSync(sceneDelegate, patchSceneDelegate(fs.readFileSync(sceneDelegate, 'utf8')))
      return modConfig
    },
  ])

  return withXcodeProject(config, (modConfig) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(modConfig.modRequest.projectRoot)
    IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
      filepath: `${projectName}/${SWIFT_FILE}`,
      groupName: projectName,
      project: modConfig.modResults,
    })
    return modConfig
  })
}

module.exports = withHeadlessReactNative
module.exports.patchAppDelegate = patchAppDelegate
module.exports.patchSceneDelegate = patchSceneDelegate
