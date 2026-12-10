/**
 * Runs a worktree on its own local Convex backend, never on shared dev
 * (docs/runbooks/verification.md, "A local backend in a worktree").
 *
 *   node scripts/local-convex.mjs prepare   env file and backend state folder
 *   node scripts/local-convex.mjs seed      Sample household with hourly energy
 *
 * The Convex commands between the two are typed separately, so the
 * convex-local guard sees each one. Prints variable names, never values.
 */
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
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
const STATE_DIR = '.convex'
/** Without it the web app does not start, so a file that lacks it is not filled. */
const FILLED_NAME = 'VITE_CLERK_PUBLISHABLE_KEY'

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
async function applyWithoutDeployment(root) {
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
                destination.path === ENV_FILE &&
                !DEPLOYMENT_ENV_NAMES.has(name),
            ),
      },
    },
  )
  if (exitCode !== 0)
    throw new Error(`Could not write ${ENV_FILE}; see the findings above`)
}

/** Fill the env file and keep only deployment names that are local. */
export async function prepareEnvFile(root, apply = applyWithoutDeployment) {
  // The guard refuses a cloud deployment here too, and this file is a person's.
  const base = await readProjectText(root, '.env')
  if (removeEnvNames(base, DEPLOYMENT_ENV_NAMES) !== base)
    throw new Error('.env selects a Convex deployment; remove that name first')

  const before = await readProjectText(root, ENV_FILE)
  const values = readEnvValues(before)
  const selectors = localSelectors(values)
  const dropped = Object.keys(values).filter(
    (name) => DEPLOYMENT_ENV_NAMES.has(name) && !(name in selectors),
  )
  let text = removeEnvNames(before, DEPLOYMENT_ENV_NAMES)
  const filled = !values[FILLED_NAME]
  if (filled) {
    // `env apply` refuses a file it did not write. One that the Convex CLI
    // made holds only deployment names, so it can go and come back below.
    if (before && Object.keys(readEnvValues(text)).length === 0)
      unlinkSync(join(root, ENV_FILE))
    else if (text !== before) await writeProjectText(root, ENV_FILE, text)
    try {
      await apply(root)
    } catch (error) {
      // Back to the original, but a cloud deployment name never returns.
      const restored = dropped.length ? text : before
      if (restored) await writeProjectText(root, ENV_FILE, restored)
      else rmSync(join(root, ENV_FILE), { force: true })
      throw error
    }
    text = await readProjectText(root, ENV_FILE)
  }
  for (const [name, value] of Object.entries(selectors))
    text = setEnvName(text, name, value)
  if (text !== (await readProjectText(root, ENV_FILE)))
    await writeProjectText(root, ENV_FILE, text)
  return { filled, dropped, kept: Object.keys(selectors) }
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

/** Call `seed:seedLocal` on the backend the env file names, if it is local. */
export async function seed(root, request = fetch) {
  const url = readEnvValues(
    await readProjectText(root, ENV_FILE),
  ).VITE_CONVEX_URL
  if (!isLoopbackUrl(url))
    throw new Error(
      `VITE_CONVEX_URL in ${ENV_FILE} is not a local backend; run \`pnpm local:prepare\` and start \`convex dev\` first`,
    )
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

async function main([command], root = process.cwd()) {
  if (command === 'prepare') {
    const { filled, dropped, kept } = await prepareEnvFile(root)
    console.log(`${ENV_FILE}: ${filled ? 'written' : 'already filled'}`)
    if (dropped.length) console.log(`Removed: ${dropped.join(', ')}`)
    if (kept.length) console.log(`Kept, local: ${kept.join(', ')}`)
    console.log(`${STATE_DIR} on the temporary disk: ${prepareStateDir(root)}`)
  } else if (command === 'seed') {
    const { groupSlug } = await seed(root)
    console.log(
      `Sample household ready (/${groupSlug}); hourly energy follows within a minute.`,
    )
  } else throw new Error('Use: local-convex.mjs prepare | seed')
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
