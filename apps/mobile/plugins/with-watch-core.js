/**
 * Compiles the watch's Foundation-only core (`targets/watch-core/`) into the
 * watch app and both widget extensions. Only the extensions share widget UI.
 *
 * Why it is needed: `@bacons/apple-targets` links each target folder as its
 * own synchronized group, and Xcode does not follow a symlink out of one. Its
 * `_shared` folders share with the iOS app only. So this plugin adds
 * `targets/watch-core/` as one more synchronized group, under the same
 * `expo:targets` group, and makes it a member of all watch targets.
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
const WIDGETS = ['watchwidgets', 'watchcard']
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
  const core = addFolder(project, CORE_FOLDER, ['watch', ...WIDGETS])
  const ui = addFolder(project, 'watch-widget-ui', WIDGETS)
  return [...new Set([...core, ...ui])]
}

function addFolder(project, folder, targets) {
  const objects = project.hash.project.objects
  const [targetsGroup] = entries(objects, 'PBXGroup').filter(([, group]) => unquote(group.path) === '../targets')
  if (!targetsGroup) throw new Error('with-watch-core: no `expo:targets` group; is @bacons/apple-targets registered?')

  let [folderUuid] =
    entries(objects, GROUP_ISA).find(([uuid, group]) => {
      return unquote(group.path) === folder && targetsGroup[1].children.some((child) => child.value === uuid)
    }) ?? []
  if (!folderUuid) {
    folderUuid = project.generateUuid()
    objects[GROUP_ISA] ??= {}
    objects[GROUP_ISA][folderUuid] = {
      isa: GROUP_ISA,
      path: folder,
      exceptions: [],
      explicitFileTypes: {},
      explicitFolders: [],
      sourceTree: '"<group>"',
    }
    objects[GROUP_ISA][`${folderUuid}_comment`] = folder
    targetsGroup[1].children.push({ value: folderUuid, comment: folder })
  }

  const changed = []
  for (const name of targets) {
    const found = entries(objects, 'PBXNativeTarget').find(([, target]) => unquote(target.name) === name)
    if (!found) throw new Error(`with-watch-core: no \`${name}\` target`)
    const [, target] = found
    target.fileSystemSynchronizedGroups ??= []
    if (target.fileSystemSynchronizedGroups.some((group) => group.value === folderUuid)) continue
    target.fileSystemSynchronizedGroups.push({ value: folderUuid, comment: folder })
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
