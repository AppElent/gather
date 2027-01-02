/**
 * Preview OTA tag writes (APP-2370): the publishers only publish; the
 * dependency-free `tag` and `tag-tv` jobs move the tags after GitHub confirms
 * this attempt's steps. The daily production selector reads those preview
 * runs, so it must still find a successful publication and skip the rest.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'

const repo = path.resolve(__dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(repo, '.github/workflows', file), 'utf8')
const preview = read('mobile-update.yml')
const production = read('mobile-update-production.yml')
const SHA = 'a'.repeat(40)

// The jq filter of the first `gh api … --jq '…'` in the selector after `marker`.
function selector(marker: string) {
  const rest = production.slice(production.indexOf(marker))
  return /actions\/runs\/\$id\/jobs\?per_page=100" \\\n\s+--jq '([^']+)'/.exec(rest)![1]
}
const phoneSelector = selector('# The run\'s preview job')
const tvSelector = selector('name: Pick the newest soaked TV preview')
const jq = (filter: string, jobs: unknown[]) =>
  execFileSync('jq', ['-r', filter], { input: JSON.stringify({ jobs }), encoding: 'utf8' }).trim()

type Steps = Record<string, string>
const job = (name: string, steps: Steps, conclusion = 'success') => ({
  name,
  conclusion,
  steps: Object.entries(steps).map(([step, result]) => ({ name: step, conclusion: result })),
})
const phone = (steps: Steps) => [
  job('mobile / publish', { 'Guard ref': 'success', Gate: 'success', ...steps }),
  job('mobile / tag', { 'Push published tags': 'success' }),
]

// The fixtures below use these names: the real preview workflow must keep them.
test('the preview workflow keeps the markers the production selectors read', () => {
  const [publishers] = preview.split(/\n  tag(?:-tv)?:\n/)
  const [phoneJob, tvJob] = publishers.split(/\n  tv-publish:\n/)
  // Deploy names the job "mobile / publish"; the selector matches `publish$`.
  expect(phoneJob).toMatch(/\n {2}publish:\n/)
  // A job-level `name:` would replace "publish" in the run's job names.
  const publishJob = phoneJob.split(/\n {2}publish:\n/)[1].split(/\n {2}[a-z-]+:\n/)[0]
  expect(publishJob).not.toMatch(/^ {4}name:/m)
  expect(phoneJob).toContain(
    "      - name: Publish\n        if: steps.token.outputs.ok == 'true' && (steps.ios.outcome == 'success' || steps.android.outcome == 'success')\n",
  )
  expect(phoneSelector).toContain('select(.name | test("publish$"))')
  expect(phoneSelector).toContain('.name == "Publish" and .conclusion == "success"')
  expect(tvJob).toContain('    name: TV preview ${{ github.event.workflow_run.head_sha }}\n')
  expect(tvJob).toMatch(/      - name: Gate TV\n/)
  expect(tvJob).toMatch(/      - name: Publish TV\n/)
  expect(tvSelector).toContain('.name == "Publish TV" and .conclusion == "success"')
})

test.each([
  ['iOS publication', { 'Publish ios': 'success', 'Publish android': 'skipped', Publish: 'success' }, '1'],
  ['skipped publication', { 'Publish ios': 'skipped', 'Publish android': 'skipped', Publish: 'skipped' }, '0'],
  ['failed publication', { 'Publish ios': 'failure', 'Publish android': 'skipped', Publish: 'skipped' }, '0'],
])('the production selector counts a %s as %s', (_, steps, count) => {
  expect(jq(phoneSelector, phone(steps))).toBe(count)
})

test.each([
  ['successful', 'success', 'success', SHA],
  ['skipped', 'skipped', 'success', ''],
  ['failed', 'failure', 'failure', ''],
])('the TV selector picks a %s TV publication only when it succeeded', (_, step, conclusion, sha) => {
  const jobs = [
    job(`TV preview ${SHA}`, { 'Gate TV': 'success', 'Publish TV': step }, conclusion),
    job('tag-tv', { 'Push published tags': 'success' }),
  ]
  expect(jq(tvSelector, jobs)).toBe(sha)
})

// Runs a writer's confirm step against a fake `gh` listing `jobs`.
function confirm(writer: string, jobs: unknown[], env: Record<string, string>) {
  const script = writer
    .split('name: Confirm release steps in this attempt')[1]
    .split('run: |')[1]
    .split('\n      - ')[0]
    .replace(/^ {10}/gm, '')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-tag-'))
  try {
    fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify({ jobs }))
    fs.writeFileSync(path.join(dir, 'gh'), `#!/bin/sh\ncat "${path.join(dir, 'jobs.json')}"\n`, { mode: 0o755 })
    const run = spawnSync('bash', ['-e', '-c', script], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '2', ...env },
    })
    return run.status === 0
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
const [, phoneWriter, tvWriter] = preview.split(/\n  tag(?:-tv)?:\n/)

test.each([
  ['an iOS publication of this attempt', { 'Publish ios': 'success' }, { IOS: '2' }, true],
  ['an iOS output without its step', { 'Publish ios': 'skipped' }, { IOS: '2' }, false],
  ['an Android output without its step', { 'Publish ios': 'success', 'Publish android': 'failure' }, { IOS: '2', ANDROID: '2' }, false],
  ['a skipped gate', { Gate: 'skipped', 'Publish ios': 'success' }, { IOS: '2' }, false],
])('the phone writer confirms %s: %s', (_, steps, env, ok) => {
  expect(confirm(phoneWriter, phone(steps), { PUBLISH_JOB: 'publish', ...env })).toBe(ok)
})

test.each([
  ['a TV publication', 'success', true],
  ['a skipped TV publication', 'skipped', false],
])('the TV writer confirms %s: %s', (_, step, ok) => {
  const jobs = [job(`TV preview ${SHA}`, { 'Gate TV': 'success', 'Publish TV': step })]
  expect(confirm(tvWriter, jobs, { PUBLISH_JOB: `TV preview ${SHA}` })).toBe(ok)
})

test('only the writers move tags, from main, after this attempt published', () => {
  for (const writer of [phoneWriter, tvWriter]) {
    expect(writer).toContain('"$GITHUB_REF" != refs/heads/main')
    expect(writer).toContain('github.run_attempt')
    expect(writer).toContain('persist-credentials: false')
    expect(writer).not.toMatch(/pnpm|setup-node|node /)
  }
  // Android counts toward the channel tag only while it is enabled.
  expect(phoneWriter).toContain('[ "$ANDROID_ENABLED" != true ] || [ "$ANDROID" = "$GITHUB_RUN_ATTEMPT" ]')
})
