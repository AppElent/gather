/**
 * Runs a worktree on its own local Convex backend, never on shared dev
 * (docs/runbooks/verification.md, "A local backend in a worktree").
 *
 *   node scripts/local-convex.mjs prepare   env file, backend state and ports
 *   node scripts/local-convex.mjs seed      Sample household with hourly energy
 *   node scripts/local-convex.mjs phone     phone app on the iOS simulator
 *   node scripts/local-convex.mjs phone-env only the phone's env file, for a
 *                                           run that starts its own simulator
 *
 * The Convex commands after `prepare` are typed separately, so the
 * convex-local guard sees each one. Prints variable names and the local
 * address, never other values.
 */
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runEnvCli } from './lib/env/cli.mjs'
import { loadEnvironmentManifest } from './lib/env/manifest.mjs'
import {
  readEnvValues,
  readProjectText,
  removeEnvNames,
  setEnvName,
  writeProjectText,
} from './lib/workspace/dotenv.mjs'
import { DEPLOYMENT_ENV_NAMES } from './lib/workspace/provider.mjs'

const ENV_FILE = '.env.local'
const PHONE_ENV_FILE = 'apps/mobile/.env.local'
const STATE_DIR = '.convex'
const BACKEND_CONFIG = join(STATE_DIR, 'local', 'default', 'config.json')
const FIRST_PORT = 3210 // where the Convex CLI starts looking too
/** Without it an app does not start, so a file that lacks it is not filled. */
const FILLED_NAMES = {
  [ENV_FILE]: 'VITE_CLERK_PUBLISHABLE_KEY',
  [PHONE_ENV_FILE]: 'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY',
}

/** Whether a URL is a Convex backend on this machine. */
export function isLoopbackUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && url.hostname === '127.0.0.1'
  } catch {
    return false
  }
}

/** The deployment names in `values`, when all of them point at this machine. */
export function localSelectors(values) {
  const selectors = Object.fromEntries(
    Object.entries(values).filter(([name]) => DEPLOYMENT_ENV_NAMES.has(name)),
  )
  const local = Object.entries(selectors).every(([name, value]) =>
    name === 'CONVEX_DEPLOYMENT'
      ? /^(?:anonymous|local):[\w-]+$/.test(value)
      : name.endsWith('_URL') && isLoopbackUrl(value),
  )
  return local ? selectors : {}
}

/**
 * Write the local values from Infisical, without any name that selects a
 * Convex deployment, so the file never names shared dev, not even briefly.
 */
async function applyWithoutDeployment(root, file) {
  const manifest = await loadEnvironmentManifest(root)
  const { exitCode } = await runEnvCli(
    ['apply', 'local', '--only', 'file', '--yes'],
    {
      root,
      manifest: {
        ...manifest,
        placementsFor: (environment, context) =>
          manifest
            .placementsFor(environment, context)
            .filter(
              ({ destination, name }) =>
                destination.kind === 'file' &&
                destination.path === file &&
                !DEPLOYMENT_ENV_NAMES.has(name),
            ),
      },
    },
  )
  if (exitCode !== 0)
    throw new Error(`Could not write ${file}; see the findings above`)
}

/** Refuse a deployment in a person's own env file; it is not ours to edit. */
async function refuseDeployment(root, file) {
  const text = await readProjectText(root, file)
  if (removeEnvNames(text, DEPLOYMENT_ENV_NAMES) !== text)
    throw new Error(
      `${file} selects a Convex deployment; remove that name first`,
    )
}

/** Fill `file` when needed and make `selectors` its only deployment names. */
async function fillEnvFile(root, file, selectors, apply) {
  const before = await readProjectText(root, file)
  const values = readEnvValues(before)
  const dropped = Object.keys(values).filter(
    (name) =>
      DEPLOYMENT_ENV_NAMES.has(name) && values[name] !== selectors[name],
  )
  let text = removeEnvNames(before, DEPLOYMENT_ENV_NAMES)
  const filled = !values[FILLED_NAMES[file]]
  if (filled) {
    // `env apply` refuses a file it did not write. One that the Convex CLI
    // made holds only deployment names, so it can go and come back below.
    if (before && Object.keys(readEnvValues(text)).length === 0)
      unlinkSync(join(root, file))
    else if (text !== before) await writeProjectText(root, file, text)
    try {
      await apply(root, file)
    } catch (error) {
      // Back to the original, but a cloud deployment name never returns.
      const restored = dropped.length ? text : before
      if (restored) await writeProjectText(root, file, restored)
      else rmSync(join(root, file), { force: true })
      throw error
    }
    text = await readProjectText(root, file)
  }
  for (const [name, value] of Object.entries(selectors))
    text = setEnvName(text, name, value)
  if (text !== (await readProjectText(root, file)))
    await writeProjectText(root, file, text)
  return { filled, dropped }
}

/** Fill the env file and keep only deployment names that are local. */
export async function prepareEnvFile(root, apply = applyWithoutDeployment) {
  await refuseDeployment(root, '.env') // the Convex guard refuses it too
  const selectors = localSelectors(
    readEnvValues(await readProjectText(root, ENV_FILE)),
  )
  const result = await fillEnvFile(root, ENV_FILE, selectors, apply)
  return { ...result, kept: Object.keys(selectors) }
}

const deviceOf = (path) => statSync(path).dev

function existing(stat, path) {
  try {
    return stat(path)
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** The first free name for a state folder to keep; a kept one is never reused. */
function freeKeptPath(path) {
  for (let number = 1; ; number++) {
    const kept = `${path}.local${number === 1 ? '' : `.${number}`}`
    if (!existing(lstatSync, kept)) return kept
  }
}

/**
 * Put the backend's state on the disk of the temporary folder. The CLI unpacks
 * there and renames into the state folder, which fails with EXDEV when the
 * worktree is on another volume.
 */
export function prepareStateDir(
  root,
  { temporary = tmpdir(), device = deviceOf } = {},
) {
  const path = join(root, STATE_DIR)
  const entry = existing(lstatSync, path)
  if (entry?.isSymbolicLink()) {
    if (existing(statSync, path)) return 'kept'
    unlinkSync(path) // the system cleared the temporary folder
  } else if (device(root) === device(temporary)) return 'not needed'

  const target = mkdtempSync(join(temporary, 'gather-convex-'))
  if (entry?.isDirectory()) {
    const kept = freeKeptPath(path)
    cpSync(path, target, { recursive: true })
    renameSync(path, kept) // ignored by git; nothing is deleted
  }
  symlinkSync(target, path)
  return 'linked'
}

/**
 * What the Convex CLI saved about this worktree's backend, or null. The file
 * holds the admin key and instance secret, so no error may quote it.
 */
function readBackendConfig(root) {
  try {
    return JSON.parse(readFileSync(join(root, BACKEND_CONFIG), 'utf8'))
  } catch {
    return null
  }
}

/** Ask the backend on `url` whether `adminKey` is its own. */
const checkAdminKey = (url, adminKey, request) =>
  request(new URL('/api/check_admin_key', url), {
    headers: { authorization: `Convex ${adminKey}` },
    signal: AbortSignal.timeout(5000),
  })

const canListen = (port, host) =>
  new Promise((done) => {
    const server = createServer()
    // Any other error, such as no IPv6 here, says nothing about the port.
    server.once('error', ({ code }) => done(code !== 'EADDRINUSE'))
    server.listen({ port, host }, () => server.close(() => done(true)))
  })

/** Whether nothing listens on `port`, on this machine only or on all addresses. */
export async function isPortFree(port) {
  for (const host of ['127.0.0.1', '0.0.0.0', '::'])
    if (!(await canListen(port, host))) return false
  return true
}

/**
 * Give this worktree's stopped backend two free ports when something else has
 * its saved one. `convex dev` insists on the saved port: it takes another
 * worktree's backend there for this one, or saves one port for both addresses.
 * Only the ports change; the data and the keys stay.
 */
export async function prepareBackendPorts(
  root,
  { request = fetch, isFree = isPortFree } = {},
) {
  const config = readBackendConfig(root)
  if (!config?.ports || !config.adminKey) return 'no backend yet'
  const { cloud, site } = config.ports
  if (await isFree(cloud)) {
    if (cloud !== site) return 'kept'
  } else {
    try {
      const url = `http://127.0.0.1:${cloud}`
      if ((await checkAdminKey(url, config.adminKey, request)).ok)
        return 'kept, this backend is running'
    } catch (error) {
      // Maybe this backend, too busy to answer: a second one on the same data
      // would damage it.
      if (error.name === 'TimeoutError')
        throw new Error(
          `Port ${cloud} is taken but does not answer; run \`pnpm local:prepare\` again`,
        )
    }
  }

  const ports = []
  for (let port = FIRST_PORT; ports.length < 2; port++)
    if (await isFree(port)) ports.push(port)
  const path = join(root, BACKEND_CONFIG)
  const next = `${path}.next`
  writeFileSync(
    next,
    JSON.stringify({
      ...config,
      ports: { ...config.ports, cloud: ports[0], site: ports[1] },
    }),
    { mode: statSync(path).mode },
  )
  renameSync(next, path)
  return `moved from ${cloud} to ${ports[0]}`
}

/**
 * The address of this worktree's running backend. Every anonymous backend has
 * the same name and takes the first free port, so a stale address can reach
 * another worktree's; only this one accepts the key in its state folder.
 */
export async function ownBackendUrl(root, request = fetch) {
  const steps =
    'follow "A local backend in a worktree" in docs/runbooks/verification.md'
  const { VITE_CONVEX_URL: url } = localSelectors(
    readEnvValues(await readProjectText(root, ENV_FILE)),
  )
  if (!url) throw new Error(`${ENV_FILE} names no local backend; ${steps}`)

  const adminKey = readBackendConfig(root)?.adminKey
  if (!adminKey)
    throw new Error(`${STATE_DIR} holds no backend of this worktree; ${steps}`)

  let response
  try {
    response = await checkAdminKey(url, adminKey, request)
  } catch {
    throw new Error(`No backend answers on ${url}; ${steps}`)
  }
  if (!response.ok)
    throw new Error(
      `${url} is not this worktree's backend (${response.status}); ${steps}`,
    )
  return new URL(url).origin
}

/** Call `seed:seedLocal` on this worktree's own running backend. */
export async function seed(root, request = fetch) {
  const url = await ownBackendUrl(root, request)
  const response = await request(new URL('/api/mutation', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'seed:seedLocal', args: {}, format: 'json' }),
  })
  const result = await response.json()
  if (result.status !== 'success')
    throw new Error(
      `Seed failed: ${result.errorData ?? result.errorMessage ?? response.status}`,
    )
  return result.value
}

/** Point the phone's env file at `url`; its other values stay. */
export async function preparePhoneEnvFile(
  root,
  url,
  apply = applyWithoutDeployment,
) {
  // The other env files Expo reads in development.
  for (const name of ['.env', '.env.development', '.env.development.local'])
    await refuseDeployment(root, join(dirname(PHONE_ENV_FILE), name))
  return await fillEnvFile(
    root,
    PHONE_ENV_FILE,
    { EXPO_PUBLIC_CONVEX_URL: url },
    apply,
  )
}

/**
 * Start the app with the synced simulator script. A Metro that already runs
 * may still serve another address, and `up` would reuse it, so it goes first.
 */
export function startPhone(root, url, spawn = spawnSync) {
  const runMobile = (command, stdio = 'inherit') =>
    spawn(process.execPath, ['scripts/run-mobile.mjs', command], {
      cwd: root,
      stdio,
      // A variable that is already set wins over every env file.
      env: { ...process.env, EXPO_PUBLIC_CONVEX_URL: url },
    }).status === 0
  if (!runMobile('backend', 'ignore')) runMobile('down')
  if (!runMobile('up'))
    throw new Error(
      'The phone app did not start; run `node scripts/run-mobile.mjs down`, then return the simulator with device_close',
    )
}

async function main([command], root = process.cwd()) {
  if (command === 'prepare') {
    const { filled, dropped, kept } = await prepareEnvFile(root)
    console.log(`${ENV_FILE}: ${filled ? 'written' : 'already filled'}`)
    if (dropped.length) console.log(`Removed: ${dropped.join(', ')}`)
    if (kept.length) console.log(`Kept, local: ${kept.join(', ')}`)
    console.log(`${STATE_DIR} on the temporary disk: ${prepareStateDir(root)}`)
    console.log(`Backend port: ${await prepareBackendPorts(root)}`)
  } else if (command === 'seed') {
    const { groupSlug } = await seed(root)
    console.log(
      `Sample household ready (/${groupSlug}); hourly energy follows within a minute.`,
    )
  } else if (command === 'phone' || command === 'phone-env') {
    const url = await ownBackendUrl(root)
    const { filled, dropped } = await preparePhoneEnvFile(root, url)
    console.log(`${PHONE_ENV_FILE}: ${filled ? 'written' : 'already filled'}`)
    if (dropped.length) console.log(`Replaced: ${dropped.join(', ')}`)
    console.log(`EXPO_PUBLIC_CONVEX_URL: ${url}`)
    if (command === 'phone') startPhone(root, url)
  } else
    throw new Error('Use: local-convex.mjs prepare | seed | phone | phone-env')
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
