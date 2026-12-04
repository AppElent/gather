/**
 * Compiles the watch's Foundation-only core (`targets/watch-core/`) into both
 * watch targets: the watch app (`targets/watch/`) and its widget extension
 * (`targets/watch-widgets/`, APP-1102), so the two read one snapshot format.
 *
 * Why it is needed: `@bacons/apple-targets` links each target folder as its
 * own synchronized group, and Xcode does not follow a symlink out of one. Its
 * `_shared` folders share with the iOS app only. So this plugin adds
 * `targets/watch-core/` as one more synchronized group, under the same
 * `expo:targets` group, and makes it a member of both watch targets.
 *
 * The same folder is a Swift package for the Mac unit tests
 * (`targets/Package.swift`).
 *
 * Register it after `@bacons/apple-targets` in `app.json`. It runs as a
 * finalized mod, after the targets exist, and is idempotent.
 */
const fs = require('node:fs')
const { IOSConfig, withFinalizedMod } = require('expo/config-plugins')

const CORE_FOLDER = 'watch-core'
const TARGETS = ['watch', 'watch-widgets']
const GROUP_ISA = 'PBXFileSystemSynchronizedRootGroup'

const unquote = (value) =>
  typeof value === 'string' && value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value

/** Every entry of one section, without the `_comment` keys, as `[uuid, object]`. */
function entries(objects, isa) {
  return Object.entries(objects[isa] ?? {}).filter(([key]) => !key.endsWith('_comment'))
}

/**
 * Adds the core folder to the project and to each watch target, once.
 * Returns the names of the targets it changed.
 */
function addWatchCore(project) {
  const objects = project.hash.project.objects
  const [targetsGroup] = entries(objects, 'PBXGroup').filter(([, group]) => unquote(group.path) === '../targets')
  if (!targetsGroup) throw new Error('with-watch-core: no `expo:targets` group; is @bacons/apple-targets registered?')

  let [coreUuid] =
    entries(objects, GROUP_ISA).find(([uuid, group]) => {
      return unquote(group.path) === CORE_FOLDER && targetsGroup[1].children.some((child) => child.value === uuid)
    }) ?? []
  if (!coreUuid) {
    coreUuid = project.generateUuid()
    objects[GROUP_ISA] ??= {}
    objects[GROUP_ISA][coreUuid] = {
      isa: GROUP_ISA,
      path: CORE_FOLDER,
      exceptions: [],
      explicitFileTypes: {},
      explicitFolders: [],
      sourceTree: '"<group>"',
    }
    objects[GROUP_ISA][`${coreUuid}_comment`] = CORE_FOLDER
    targetsGroup[1].children.push({ value: coreUuid, comment: CORE_FOLDER })
  }

  const changed = []
  for (const name of TARGETS) {
    const found = entries(objects, 'PBXNativeTarget').find(([, target]) => unquote(target.name) === name)
    if (!found) throw new Error(`with-watch-core: no \`${name}\` target`)
    const [, target] = found
    target.fileSystemSynchronizedGroups ??= []
    if (target.fileSystemSynchronizedGroups.some((group) => group.value === coreUuid)) continue
    target.fileSystemSynchronizedGroups.push({ value: coreUuid, comment: CORE_FOLDER })
    changed.push(name)
  }
  return changed
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withWatchCore = (config) =>
  withFinalizedMod(config, [
    'ios',
    async (modConfig) => {
      const project = IOSConfig.XcodeUtils.getPbxproj(modConfig.modRequest.projectRoot)
      addWatchCore(project)
      fs.writeFileSync(project.filepath, project.writeSync())
      return modConfig
    },
  ])

module.exports = withWatchCore
module.exports.addWatchCore = addWatchCore
