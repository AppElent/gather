import viteReact from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { gatherMcpViews } from './src/lib/mcp/views/vitePlugin.ts'

const alias = {
  '#': new URL('./src', import.meta.url).pathname,
}

const exclude = [...configDefaults.exclude, '**/.claude/**']

// Two suites, two runtimes. The web suite needs a DOM; the Convex suite runs
// real queries and mutations through `convex-test`, which needs the edge
// runtime Convex functions actually execute in. They cannot share one
// environment, so they are separate projects rather than one include glob.
export default defineConfig({
  test: {
    // Parallel agent runs share one Mac; vitest's default is nearly one per
    // core, which exhausts its memory. CI runs alone, so it keeps that default.
    maxWorkers: process.env.CI ? undefined : '25%',
    projects: [
      {
        plugins: [viteReact(), gatherMcpViews()],
        resolve: { alias },
        test: {
          name: 'web',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['./vitest.setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          exclude,
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'convex',
          environment: 'edge-runtime',
          globals: true,
          include: ['convex/**/*.test.ts'],
          exclude,
          server: { deps: { inline: ['convex-test', /@convex-dev\//] } },
        },
      },
      {
        test: {
          name: 'core',
          environment: 'node',
          globals: true,
          include: ['packages/core/src/**/*.test.ts'],
          exclude,
        },
      },
      {
        test: {
          name: 'mobile',
          environment: 'node',
          globals: true,
          include: ['apps/mobile/{src,plugins}/**/*.test.{ts,tsx}'],
          exclude,
        },
      },
      {
        test: {
          name: 'tv',
          environment: 'node',
          globals: true,
          include: ['apps/tv/src/**/*.test.{ts,tsx}'],
          exclude,
        },
      },
      {
        test: {
          name: 'scripts',
          environment: 'node',
          globals: true,
          include: ['scripts/*.test.{mjs,ts}', 'apps/mobile/scripts/*.test.mjs'],
          exclude,
        },
      },
    ],
  },
})
