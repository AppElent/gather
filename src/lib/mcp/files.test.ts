// @vitest-environment node
import { getFunctionName } from 'convex/server'
import { ConvexError } from 'convex/values'
import { describe, expect, it } from 'vitest'
import {
  RECIPE_PHOTO_CHUNK_BYTES,
  RECIPE_PHOTO_MAX_BYTES,
  RECIPE_PHOTO_TYPES,
} from '../../../convex/lib/recipePhotoLimits'
import type { McpAccess } from './auth'
import { type GatherMcpOptions, handleGatherMcpRequest } from './handler'
import type { GatherBackend } from './tools/define'
import { FILES_EXTENSION } from './tools/files'

/**
 * A recipe photo through the MCP files extension (APP-1031): advertised to
 * clients that declare it, sent inline, checked before any write, and handed
 * to Convex, which prepares and stores it.
 */

const ORIGIN = 'https://gather.example'
const KEY = '7f9c2ba4-e88f-11ee-b9d1-0242ac120002'
const GROUPS = [{ _id: 'group_home', name: 'Home', slug: 'home', role: 'admin' }]

type Call = { kind: 'query' | 'mutation' | 'action'; name: string; args: unknown }

function fakeBackend(
  responses: Record<string, (args: never) => unknown> = {},
): GatherBackend & { calls: Call[] } {
  const calls: Call[] = []
  const all: Record<string, (args: never) => unknown> = {
    'groups:myGroups': () => GROUPS,
    'recipes:create': () => 'recipe_1',
    'recipePhotos:attach': () => null,
    ...responses,
  }
  const run = (kind: Call['kind']) => async (reference: never, args: never) => {
    const name = getFunctionName(reference)
    calls.push({ kind, name, args })
    const respond = all[name]
    if (!respond) throw new Error(`unexpected call ${name}`)
    return respond(args)
  }
  return {
    calls,
    query: run('query') as GatherBackend['query'],
    mutation: run('mutation') as GatherBackend['mutation'],
    action: run('action') as GatherBackend['action'],
  }
}

function options(
  backend: GatherBackend,
  scopes = ['gather:read', 'gather:write'],
): GatherMcpOptions {
  return {
    issuer: 'https://clerk.example',
    verifyToken: async (token): Promise<McpAccess | undefined> =>
      token === 'good'
        ? { userId: 'user_1', scopes: new Set(scopes), token }
        : undefined,
    createBackend: () => backend,
    fetchUserInfo: async () => ({ name: 'Ada' }),
    now: () => new Date('2026-11-30T12:00:00Z'),
  }
}

type Params = Record<string, unknown>

/** A request from a 2026-07-28 client, with the per-request envelope. */
function modern(method: string, params: Params = {}, capabilities: Params = {}) {
  const name = params.name as string | undefined
  return new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      authorization: 'Bearer good',
      'mcp-protocol-version': '2026-07-28',
      'mcp-method': method,
      ...(name ? { 'mcp-name': name } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
          'io.modelcontextprotocol/clientCapabilities': capabilities,
        },
      },
    }),
  })
}

/** A request from a 2025-era client: no envelope, no extensions. */
function legacy(method: string, params: Params = {}) {
  return new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      authorization: 'Bearer good',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
}

const WITH_FILES = { extensions: { [FILES_EXTENSION]: {} } }

async function send<T>(
  request: Request,
  backend: GatherBackend = fakeBackend(),
  scopes?: string[],
) {
  const response = await handleGatherMcpRequest(request, options(backend, scopes))
  expect(response.status).toBe(200)
  const body = (await response.json()) as { result?: T; error?: unknown }
  if (!body.result) throw new Error(JSON.stringify(body.error))
  return body.result
}

type Tool = { name: string; inputSchema: { properties: Record<string, Params> } }

async function listedTools(request: Request) {
  return (await send<{ tools: Tool[] }>(request)).tools
}

function photoArgOf(tools: Tool[], name: string) {
  return tools.find((t) => t.name === name)?.inputSchema.properties.photo
}

/** Bytes that start like a JPEG; Convex is faked, so nothing decodes them. */
function jpeg(size = 64) {
  const bytes = new Uint8Array(size).fill(7)
  bytes.set([0xff, 0xd8, 0xff])
  return bytes
}

function fileArg(bytes: Uint8Array, overrides: Params = {}) {
  return {
    id: 'file-1',
    name: 'snert.jpg',
    mimeType: 'image/jpeg',
    size: bytes.length,
    data: Buffer.from(bytes).toString('base64'),
    ...overrides,
  }
}

type ToolResult = {
  isError?: boolean
  content: { text: string }[]
  structuredContent?: Params
}

async function call(backend: GatherBackend, name: string, args: Params) {
  return await send<ToolResult>(
    legacy('tools/call', { name, arguments: args }),
    backend,
  )
}

const CREATE = {
  groupId: 'group_home',
  idempotencyKey: KEY,
  title: 'Snert',
  ingredients: ['1 kg split peas'],
  steps: ['Simmer'],
  tags: [],
}

/** Joins the chunks an attach call carried back into one file. */
function attachedBytes(backend: { calls: Call[] }) {
  const attach = backend.calls.find((c) => c.name === 'recipePhotos:attach')
  const { chunks } = attach?.args as { chunks: ArrayBuffer[] }
  return { chunks, bytes: Buffer.concat(chunks.map((c) => new Uint8Array(c))) }
}

describe('recipe photos through the MCP files extension', () => {
  it('advertises inline files only, up to the photo limit', async () => {
    const { capabilities } = await send<{
      capabilities: { extensions?: Record<string, Params> }
    }>(modern('server/discover', {}, WITH_FILES))
    expect(capabilities.extensions?.[FILES_EXTENSION]).toEqual({
      maxInlineBytes: RECIPE_PHOTO_MAX_BYTES,
    })
  })

  it('marks the photo of create_recipe and update_recipe for a client that declares files', async () => {
    const tools = await listedTools(modern('tools/list', {}, WITH_FILES))
    for (const name of ['create_recipe', 'update_recipe']) {
      const photo = photoArgOf(tools, name)
      expect(photo?.['x-mcp-file']).toEqual({
        accept: [...RECIPE_PHOTO_TYPES],
        maxSize: RECIPE_PHOTO_MAX_BYTES,
      })
      expect(photo?.required).toEqual(['id', 'mimeType', 'size'])
    }
    const marked = tools.filter((t) => JSON.stringify(t).includes('x-mcp-file'))
    expect(marked.map((t) => t.name).sort()).toEqual(['create_recipe', 'update_recipe'])
  })

  it('lists no photo to a client without the files extension', async () => {
    for (const request of [modern('tools/list'), legacy('tools/list')]) {
      const tools = await listedTools(request)
      expect(photoArgOf(tools, 'create_recipe')).toBeUndefined()
      expect(photoArgOf(tools, 'update_recipe')).toBeUndefined()
    }
  })

  it('creates a recipe without a photo, as before', async () => {
    const backend = fakeBackend()
    const result = await call(backend, 'create_recipe', CREATE)
    expect(result.structuredContent).toEqual({ recipeId: 'recipe_1' })
    expect(backend.calls.map((c) => c.name)).toEqual([
      'groups:myGroups',
      'recipes:create',
    ])
  })

  it('creates a recipe, then hands the photo bytes to Convex', async () => {
    const backend = fakeBackend()
    const bytes = jpeg()
    const result = await call(backend, 'create_recipe', {
      ...CREATE,
      photo: fileArg(bytes),
    })
    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toEqual({ recipeId: 'recipe_1', photo: true })
    const create = backend.calls.find((c) => c.name === 'recipes:create')
    expect(create?.args).toMatchObject({ idempotencyKey: KEY, title: 'Snert' })
    expect(create?.args).not.toHaveProperty('photo')
    const attach = backend.calls.find((c) => c.name === 'recipePhotos:attach')
    expect(attach?.kind).toBe('action')
    expect(attach?.args).toMatchObject({ id: 'recipe_1' })
    expect(attachedBytes(backend).bytes).toEqual(Buffer.from(bytes))
    // Nothing of the file comes back to the agent.
    expect(result.content[0]?.text).not.toContain(fileArg(bytes).data)
  })

  it('sends a large photo in chunks under Convex’s value limit', async () => {
    const backend = fakeBackend()
    const bytes = jpeg(2 * 1024 * 1024 + 5)
    await call(backend, 'create_recipe', { ...CREATE, photo: fileArg(bytes) })
    const { chunks, bytes: joined } = attachedBytes(backend)
    expect(chunks.length).toBe(3)
    for (const chunk of chunks)
      expect(chunk.byteLength).toBeLessThanOrEqual(RECIPE_PHOTO_CHUNK_BYTES)
    // Buffer.equals: a deep toEqual walks 2 MiB byte by byte.
    expect(joined.equals(Buffer.from(bytes))).toBe(true)
  })

  it.each([
    ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['image/webp', [0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]],
  ])('takes a %s by its signature', async (mimeType, signature) => {
    const backend = fakeBackend()
    const bytes = new Uint8Array(64).fill(7)
    bytes.set(signature)
    const result = await call(backend, 'create_recipe', {
      ...CREATE,
      photo: fileArg(bytes, { mimeType }),
    })
    expect(result.isError).toBeFalsy()
    expect(attachedBytes(backend).bytes).toEqual(Buffer.from(bytes))
  })

  it.each([
    ['an empty file', fileArg(new Uint8Array(0), { data: undefined }), /is empty/],
    ['a type it does not take', fileArg(jpeg(), { mimeType: 'image/heic' }), /image\/heic/],
    [
      'a file over the limit',
      fileArg(jpeg(), { size: RECIPE_PHOTO_MAX_BYTES + 1 }),
      /the limit is/,
    ],
    ['no bytes (an out-of-band upload)', fileArg(jpeg(), { data: undefined }), /inline only/],
    ['bytes that do not match the size', fileArg(jpeg(), { size: 10 }), /declared size/],
    ['bytes that are not base64', fileArg(jpeg(), { data: '!!!!' }), /declared size/],
    ['bytes that are not a JPEG', fileArg(new Uint8Array(64).fill(1)), /not a image\/jpeg/],
  ])('refuses %s before writing anything', async (_, photo, message) => {
    const backend = fakeBackend()
    const result = await call(backend, 'create_recipe', { ...CREATE, photo })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toMatch(message)
    expect(backend.calls.filter((c) => c.kind !== 'query')).toEqual([])
  })

  it('says the recipe was saved when Convex refuses the photo, so a retry is safe', async () => {
    const backend = fakeBackend({
      'recipePhotos:attach': () => {
        throw new ConvexError({ kind: 'recipes:photo-unreadable' })
      },
    })
    const result = await call(backend, 'create_recipe', {
      ...CREATE,
      photo: fileArg(jpeg()),
    })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toBe(
      'The recipe was saved (recipeId recipe_1) without its photo: The photo could not be read as a JPEG, PNG or WebP image.',
    )
  })

  const CURRENT = {
    _id: 'recipe_1',
    title: 'Snert',
    description: '',
    ingredients: ['1 kg split peas'],
    steps: ['Simmer'],
    tags: [],
    canEdit: true,
    homeGroupSlug: 'home',
    sharedGroups: [],
  }

  it('puts a photo on a recipe without rewriting the rest of it', async () => {
    const backend = fakeBackend({ 'recipes:get': () => CURRENT })
    const result = await call(backend, 'update_recipe', {
      groupId: 'group_home',
      recipeId: 'recipe_1',
      photo: fileArg(jpeg()),
    })
    expect(result.structuredContent).toEqual({ recipeId: 'recipe_1', updated: true })
    expect(backend.calls.map((c) => c.name)).toEqual([
      'groups:myGroups',
      'recipes:get',
      'recipePhotos:attach',
    ])
  })

  it('changes the photo first, so a refused photo changes nothing', async () => {
    const backend = fakeBackend({
      'recipes:get': () => CURRENT,
      'recipePhotos:attach': () => {
        throw new ConvexError({ kind: 'recipes:photo-unreadable' })
      },
    })
    const result = await call(backend, 'update_recipe', {
      groupId: 'group_home',
      recipeId: 'recipe_1',
      title: 'Erwtensoep',
      photo: fileArg(jpeg()),
    })
    expect(result.isError).toBe(true)
    expect(backend.calls.map((c) => c.name)).not.toContain('recipes:update')
  })

  it('says the photo is in when the other changes are refused after it', async () => {
    const backend = fakeBackend({
      'recipes:get': () => CURRENT,
      'recipes:update': () => {
        throw new ConvexError({ kind: 'recipes:photo-empty' })
      },
    })
    const result = await call(backend, 'update_recipe', {
      groupId: 'group_home',
      recipeId: 'recipe_1',
      title: 'Erwtensoep',
      photo: fileArg(jpeg()),
    })
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).toBe(
      'The photo was saved, the other changes were not: The photo is empty.',
    )
  })

  it('will not put a photo on a recipe only shared into the Group', async () => {
    const backend = fakeBackend({
      'recipes:get': () => ({ ...CURRENT, homeGroupSlug: 'club' }),
    })
    const result = await call(backend, 'update_recipe', {
      groupId: 'group_home',
      recipeId: 'recipe_1',
      photo: fileArg(jpeg()),
    })
    expect(result.content[0]?.text).toBe('Recipe not found.')
    expect(backend.calls.map((c) => c.name)).not.toContain('recipePhotos:attach')
  })
})
