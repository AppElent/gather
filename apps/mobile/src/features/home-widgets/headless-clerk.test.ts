/**
 * Clerk loaded without React for a background launch (APP-1902): only before
 * a React root started, once, and never at the same time as the provider.
 */
import { expect, test, vi } from 'vitest'

import { createHeadlessClerkLoader } from './headless-clerk'

function fakeClerk({ fail = false } = {}) {
  let finish: () => void = () => {}
  const clerk = {
    loaded: false,
    load: vi.fn(function (this: { loaded: boolean }, _options?: Record<string, unknown>) {
      return new Promise<void>((resolve, reject) => {
        finish = () => {
          if (fail) reject(new Error('offline'))
          else {
            this.loaded = true
            resolve()
          }
        }
      })
    }),
  }
  const original = clerk.load
  return { clerk, original, finish: () => finish() }
}

test('loads Clerk once while no React root started', async () => {
  const loader = createHeadlessClerkLoader()
  const { clerk, original, finish } = fakeClerk()
  const first = loader.load(clerk, { publishableKey: 'pk' })
  const second = loader.load(clerk, { publishableKey: 'pk' })
  expect(original).toHaveBeenCalledTimes(1)
  expect(original).toHaveBeenCalledWith({ publishableKey: 'pk' })
  finish()
  await Promise.all([first, second])
  expect(clerk.loaded).toBe(true)
  expect(clerk.load).toBe(original)
})

test('leaves loading to the provider once a React root started', async () => {
  const loader = createHeadlessClerkLoader()
  const { clerk, original } = fakeClerk()
  loader.markReactRootStarted()
  await loader.load(clerk, {})
  expect(original).not.toHaveBeenCalled()
})

test('does nothing for a loaded Clerk', async () => {
  const loader = createHeadlessClerkLoader()
  const { clerk, original } = fakeClerk()
  clerk.loaded = true
  await loader.load(clerk, {})
  expect(original).not.toHaveBeenCalled()
})

test("the provider's load waits for a load in flight instead of running beside it", async () => {
  const loader = createHeadlessClerkLoader()
  const { clerk, original, finish } = fakeClerk()
  void loader.load(clerk, {})
  const providerLoad = clerk.load({ fromProvider: true })
  expect(original).toHaveBeenCalledTimes(1)
  finish()
  await providerLoad
  expect(original).toHaveBeenCalledTimes(1)
  expect(clerk.loaded).toBe(true)
})

test("after a failed load the provider's load runs, and a later run tries again", async () => {
  const loader = createHeadlessClerkLoader()
  const { clerk, original, finish } = fakeClerk({ fail: true })
  const headless = loader.load(clerk, {})
  const providerLoad = clerk.load({ fromProvider: true })
  finish()
  await expect(headless).resolves.toBeUndefined()
  expect(original).toHaveBeenLastCalledWith({ fromProvider: true })
  expect(original).toHaveBeenCalledTimes(2)
  finish()
  await providerLoad.catch(() => {})
  expect(clerk.load).toBe(original)

  void loader.load(clerk, {})
  expect(original).toHaveBeenCalledTimes(3)
})
