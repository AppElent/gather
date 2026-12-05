// Build, install and open the Gather dev client on an iOS simulator (APP-1304).
//
//   pnpm devbuild:ios [--device <name|udid>] [--port <port>] [--no-bundler]
//
// `pnpm ios` runs this too. Plain `expo run:ios` builds the app and then fails:
// with the watch and widget targets, @expo/cli (58.1.x `getAppBinaryPath`)
// picks the app to install from the build log by the shortest
// CONFIGURATION_BUILD_DIR and the *last* product name, so it looks for
// `Debug-iphonesimulator/widgets.app` (or a `Debug-watchsimulator` product) and
// stops with ENOENT on its Info.plist.
//
// This script runs the same xcodebuild (default DerivedData, so
// `node scripts/run-mobile.mjs up` finds the result), asks Xcode for the phone
// app's path, then hands it to `expo run:ios --binary`, which installs, opens
// and starts Metro as usual. It never passes `-sdk`: the watch targets would
// then compile against the iOS SDK and fail. `expo prebuild --platform ios`
// runs first, every time: it creates a missing `ios/`, re-applies config
// plugins and runs `pod install`, so a new or upgraded native module is in the
// build. Ported from Fairway (AppElent/golf-app#205).
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const iosDir = join(appRoot, 'ios')

/**
 * The phone app among `xcodebuild -showBuildSettings -json` entries: the
 * target that wraps an `.app` for the iOS simulator or device, never a watch
 * app or an extension (widgets, share extension).
 */
export function phoneAppPath(entries) {
  const apps = entries
    .map((entry) => entry.buildSettings ?? {})
    .filter(
      (s) =>
        s.WRAPPER_EXTENSION === 'app' &&
        (s.PLATFORM_NAME === 'iphonesimulator' || s.PLATFORM_NAME === 'iphoneos'),
    )
  if (apps.length !== 1) {
    const names = apps.map((s) => s.FULL_PRODUCT_NAME).join(', ') || 'none'
    throw new Error(`expected one iOS app target, found ${apps.length} (${names})`)
  }
  return join(apps[0].TARGET_BUILD_DIR, apps[0].FULL_PRODUCT_NAME)
}

/**
 * Split our arguments into the simulator to build for and the rest, which go
 * to `expo run:ios` unchanged. `--device` takes a name or UDID. The Metro port
 * defaults to `defaultPort` (`runMobile.port`, the one run-mobile.mjs uses);
 * it goes to expo only when expo starts Metro (no `--no-bundler`).
 */
export function parseArgs(argv, defaultPort = '') {
  const rest = []
  let device = ''
  let port = ''
  let configuration = 'Debug'
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const [flag, inline] = arg.includes('=') ? arg.split(/=(.*)/s) : [arg, undefined]
    const value = () => inline ?? argv[++i] ?? ''
    if (flag === '--device' || flag === '-d') device = value()
    else if (flag === '--configuration') configuration = value()
    else if (flag === '--port' || flag === '-p') port = value()
    else if (flag === '--binary') throw new Error('--binary: use `expo run:ios --binary` directly')
    else rest.push(arg)
  }
  port ||= defaultPort
  // The build still bakes the port in; expo refuses --port with --no-bundler.
  if (port && !rest.includes('--no-bundler')) rest.push('--port', port)
  return { device, port, configuration, rest }
}

/**
 * The simulator to use: the one named or with that UDID, else the first booted
 * iPhone, else the first available iPhone (expo boots it).
 */
export function pickSimulator(simctlDevices, wanted) {
  const ios = Object.entries(simctlDevices)
    .filter(([runtime]) => runtime.includes('iOS'))
    .flatMap(([, list]) => list)
    .filter((d) => d.isAvailable)
  if (wanted) {
    const match = ios.find((d) => d.udid === wanted || d.name === wanted)
    if (!match) throw new Error(`no available iOS simulator named or with UDID "${wanted}"`)
    return match
  }
  const iphones = ios.filter((d) => d.name.startsWith('iPhone'))
  const pick = iphones.find((d) => d.state === 'Booted') ?? iphones[0]
  if (!pick) throw new Error('no available iPhone simulator; create one in Xcode or pass --device')
  return pick
}

function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { cwd: appRoot, stdio: 'inherit', ...options })
  if (r.status !== 0) {
    console.error(`devbuild:ios: ${cmd} ${args.join(' ')} failed (${r.status ?? r.signal})`)
    process.exit(r.status || 1)
  }
  return r
}

function workspaceName() {
  const found = existsSync(iosDir) ? readdirSync(iosDir).filter((f) => f.endsWith('.xcworkspace')) : []
  return found.length === 1 ? found[0] : ''
}

function runMobilePort() {
  const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'))
  return String(pkg.runMobile?.port ?? '')
}

function main() {
  const { device, port, configuration, rest } = parseArgs(process.argv.slice(2), runMobilePort())
  // pod install (prebuild) crashes on a non-UTF-8 locale (standards/mobile-baseline.md).
  // A local build is the Dev variant (ADR 0045) unless APP_VARIANT says otherwise.
  const env = {
    ...process.env,
    APP_VARIANT: process.env.APP_VARIANT || 'development',
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
  }

  run('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'ios'], { env })
  const workspace = workspaceName()
  if (!workspace) throw new Error(`no single .xcworkspace in ${iosDir} after prebuild`)
  const scheme = workspace.replace(/\.xcworkspace$/, '')

  const list = spawnSync('xcrun', ['simctl', 'list', 'devices', '-j'], { encoding: 'utf8' })
  if (list.status !== 0) throw new Error(`simctl list failed: ${list.stderr}`)
  const sim = pickSimulator(JSON.parse(list.stdout).devices, device)
  console.log(`devbuild:ios: building ${scheme} (${configuration}) for ${sim.name} (${sim.udid})`)

  const xcodeArgs = [
    '-workspace',
    workspace,
    '-scheme',
    scheme,
    '-configuration',
    configuration,
    '-destination',
    `id=${sim.udid}`,
  ]
  run('xcodebuild', [...xcodeArgs, 'COMPILER_INDEX_STORE_ENABLE=NO', '-quiet', 'build'], {
    cwd: iosDir,
    // Like expo run:ios: never let the build script start its own Metro.
    env: { ...env, RCT_NO_LAUNCH_PACKAGER: 'true', ...(port ? { RCT_METRO_PORT: port } : {}) },
  })

  const settings = spawnSync('xcodebuild', [...xcodeArgs, '-showBuildSettings', '-json'], {
    cwd: iosDir,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  if (settings.status !== 0) throw new Error(`xcodebuild -showBuildSettings failed: ${settings.stderr}`)
  const app = phoneAppPath(JSON.parse(settings.stdout))
  if (!existsSync(join(app, 'Info.plist'))) throw new Error(`built app not found at ${app}`)
  console.log(`devbuild:ios: installing ${app}`)

  run(
    'pnpm',
    ['exec', 'expo', 'run:ios', '--binary', app, '--device', sim.udid, '--configuration', configuration, ...rest],
    { env },
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`devbuild:ios: ${error.message}`)
    process.exit(1)
  }
}
