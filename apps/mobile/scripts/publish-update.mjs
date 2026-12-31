// Publishes an over-the-air update and uploads its source maps. Run it from the
// repo root through env:exec, which adds the channel's EAS values (the Sentry
// token among them) to this process without writing them to a file:
//
//   pnpm mobile:update:preview    --message "…"
//   pnpm mobile:update:production --message "…"
//   pnpm mobile:update:production --upload-only   (retry the upload for the last export)
//
// `--defer-upload` publishes without uploading the maps, so CI can record the
// publication first and then run `--upload-only` (APP-2373). It needs no
// Sentry token, and `eas update` never receives one: only the uploader does.
//
// `eas update` always carries `--environment`: EXPO_PUBLIC_* values are inlined
// at publish time, and a bare publish would bake in this machine's .env.local.
// The update is named by its OTA label (`<version> · <d mmm> · <short sha>`, the
// release standard's one format, src/settings/ota-label.mjs). The short sha also
// goes into the bundle as EXPO_PUBLIC_GIT_SHA, which Settings shows. A `--message`
// of your own wins, for a hand publish.
// Maps are keyed by the debug ID Metro stamps on the bundle, so they must come
// from the exact `dist/` that was just published — never rebuild in between.
//
// Production refuses to publish without SENTRY_AUTH_TOKEN: a crash in a bundle
// nobody can symbolicate is the one that costs a day. Preview publishes
// without it (and says so), because preview is where the pipeline is tried and
// an engineer without the token should still be able to try it.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { formatOtaLabel } from '../src/settings/ota-label.mjs'

const tv = process.argv.includes('--tv')
const appRoot = join(dirname(fileURLToPath(import.meta.url)), '../..', tv ? 'tv' : 'mobile')
const channels = ['preview', 'production']

const [channel, ...rest] = process.argv.slice(2)
if (!channels.includes(channel)) {
  console.error(`Usage: publish-update.mjs <${channels.join('|')}> [--upload-only | --defer-upload] [eas update args]`)
  process.exit(1)
}
const uploadOnly = rest.includes('--upload-only')
const deferUpload = rest.includes('--defer-upload')
const easArgs = rest.filter((arg) => !['--upload-only', '--defer-upload', '--tv'].includes(arg))

// env:exec supplies SENTRY_*; the repo-root .env.local (VITE_SENTRY_* names) is
// a fallback for the org and project. A real environment variable wins.
function readDotenv(path) {
  if (!existsSync(path)) return {}
  const values = {}
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return values
}
const file = readDotenv(join(appRoot, '..', '..', '.env.local'))
const pick = (...names) => {
  for (const name of names) {
    const value = process.env[name] || file[name]
    if (value) return value
  }
  return undefined
}

const token = pick('SENTRY_AUTH_TOKEN')
const org = pick('SENTRY_ORG', 'VITE_SENTRY_ORG')
const project = pick('SENTRY_PROJECT', 'VITE_SENTRY_PROJECT')
// The uploader falls back to the Expo config unless SENTRY_ORG, SENTRY_PROJECT and
// SENTRY_URL are all set, and the bare @sentry/react-native/expo plugin entry in
// app.json gives it nothing to read. Default to sentry.io, the uploader's own default.
const url = pick('SENTRY_URL') || 'https://sentry.io/'
const upload = Boolean(token && org && project)
const publishOnly = deferUpload && !uploadOnly

if (!upload && !publishOnly) {
  const missing = [
    !token && 'SENTRY_AUTH_TOKEN',
    !org && 'SENTRY_ORG (or VITE_SENTRY_ORG)',
    !project && 'SENTRY_PROJECT (or VITE_SENTRY_PROJECT)',
  ].filter(Boolean)
  const message = `Cannot upload source maps: ${missing.join(', ')} not set.`
  if (channel === 'production' || uploadOnly) {
    console.error(`${message} Refusing to continue.`)
    process.exit(1)
  }
  console.warn(`${message} Publishing to ${channel} without them; its stacks will not be symbolicated.`)
}

// The commit being published (the production job checks out the soaked one).
const git = spawnSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: appRoot, encoding: 'utf8' })
const sha = git.stdout?.trim()
if (git.status !== 0 || !sha) {
  console.error('Cannot read the commit to publish: git rev-parse HEAD failed.')
  process.exit(1)
}
const { version } = JSON.parse(readFileSync(join(appRoot, 'app.json'), 'utf8')).expo
const label = formatOtaLabel(version, new Date(), sha)
if (!easArgs.some((arg) => arg === '--message' || arg === '-m' || arg.startsWith('--message='))) {
  easArgs.push('--message', label)
}

const env = {
  ...process.env,
  // Metro inlines EXPO_PUBLIC_* from this process's environment into the bundle.
  EXPO_PUBLIC_GIT_SHA: sha,
  // The channel's builds are its APP_VARIANT (app.config.ts). A bare publish
  // resolves to development, whose fingerprint no preview or production build has.
  APP_VARIANT: channel,
  ...(tv && { EXPO_TV: '1' }),
  ...(upload && { SENTRY_ORG: org, SENTRY_PROJECT: project, SENTRY_URL: url }),
}
// eas and Metro run the project's installed code: the token goes only to the uploader.
delete env.SENTRY_AUTH_TOKEN

function run(command, args) {
  const childEnv = command === 'eas' ? env : { ...env, SENTRY_AUTH_TOKEN: token }
  const result = spawnSync('pnpm', ['exec', command, ...args], { cwd: appRoot, env: childEnv, stdio: 'inherit' })
  if (result.error) console.error(result.error.message)
  if (result.status !== 0) {
    if (command !== 'eas') {
      console.error('The update is published but its maps are not. Re-run with --upload-only, without publishing again.')
    }
    process.exit(result.status || 1)
  }
}

if (!uploadOnly) run('eas', ['update', '--channel', channel, '--environment', channel, ...easArgs])
if (upload && !publishOnly) run('sentry-expo-upload-sourcemaps', ['dist'])
