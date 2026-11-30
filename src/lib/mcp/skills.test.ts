// @vitest-environment node
import { createHash } from 'node:crypto'
import { getFunctionName } from 'convex/server'
import { describe, expect, it } from 'vitest'
import type { McpAccess } from './auth'
import { type GatherMcpOptions, handleGatherMcpRequest } from './handler'
import { GATHER_MCP_TOOLS, INSTRUCTIONS } from './server'
import type { GatherBackend } from './tools/define'

const ORIGIN = 'https://gather.example'
const READ = ['gather:read']
const READ_WRITE = ['gather:read', 'gather:write']
const KEY = '7f9c2ba4-e88f-11ee-b9d1-0242ac120002'

const GROUPS = [
  { _id: 'group_home', name: 'Home', slug: 'home', role: 'admin' },
  { _id: 'group_club', name: 'Club', slug: 'club', role: 'member' },
]

type Call = {
  kind: 'query' | 'mutation' | 'action'
  name: string
  args: unknown
}

function fakeBackend(
  responses: Record<string, (args: never) => unknown> = {},
): GatherBackend & { calls: Call[] } {
  const calls: Call[] = []
  const all: Record<string, (args: never) => unknown> = {
    'groups:myGroups': () => GROUPS,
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
  scopes: string[] = READ_WRITE,
): GatherMcpOptions {
  return {
    issuer: 'https://clerk.example',
    verifyToken: async (token): Promise<McpAccess | undefined> =>
      token === 'good'
        ? { userId: 'user_1', scopes: new Set(scopes), token }
        : undefined,
    createBackend: () => backend,
    fetchUserInfo: async () => ({ name: 'Ada' }),
    now: () => new Date('2026-11-29T12:00:00Z'),
  }
}

type Params = Record<string, unknown>

/** A request from a 2026-07-28 client, with the per-request envelope. */
function modern(method: string, params: Params = {}, capabilities: Params = {}) {
  const name = (params.name ?? params.uri) as string | undefined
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

/** A request from a 2025-era client: no envelope, no session. */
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

type Rpc<T> = { result?: T; error?: { code: number; message: string } }

async function send<T>(request: Request, opts: GatherMcpOptions) {
  const response = await handleGatherMcpRequest(request, opts)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('application/json')
  return (await response.json()) as Rpc<T>
}

type Skill = {
  uri: string
  frontmatter: { name: string; metadata: { access: string } }
  resources: { uri: string; digest: string }[]
}

async function skills(scopes: string[], request = modern('skills/list')) {
  const { result } = await send<{ skills: Skill[] }>(
    request,
    options(fakeBackend(), scopes),
  )
  return result?.skills ?? []
}

const names = (list: Skill[]) => list.map((s) => s.frontmatter.name).sort()
const WRITE_SKILLS = ['manage-tasks', 'plan-meals-for-a-week']
const READ_SKILLS = ['household-calendar', 'pick-the-group']

async function readText(uri: string, scopes = READ_WRITE) {
  return send<{ contents: { text: string }[] }>(
    modern('resources/read', { uri }),
    options(fakeBackend(), scopes),
  )
}

describe('Gather MCP skills', () => {
  it('lists only the read skills for a read-only token', async () => {
    expect(names(await skills(READ))).toEqual(READ_SKILLS)
  })

  it('lists every skill with the write scope, also to a 2025 client', async () => {
    const all = [...READ_SKILLS, ...WRITE_SKILLS].sort()
    expect(names(await skills(READ_WRITE))).toEqual(all)
    expect(names(await skills(['gather:write']))).toEqual(all)
    expect(names(await skills(READ_WRITE, legacy('skills/list')))).toEqual(all)
    expect(names(await skills(READ, legacy('skills/list')))).toEqual(
      READ_SKILLS,
    )
  })

  it('will not get or read a write skill on a read-only token', async () => {
    const uri = 'skill://plan-meals-for-a-week/SKILL.md'
    const got = await send(
      modern('skills/get', { uri }),
      options(fakeBackend(), READ),
    )
    expect(got.error?.code).toBe(-32602)
    const read = await readText(uri, READ)
    expect(read.error?.code).toBe(-32602)
    expect((await readText(uri)).result?.contents[0].text).toContain(
      'plan_meal',
    )
  })

  it('publishes digests that match the served bytes', async () => {
    for (const skill of await skills(READ_WRITE)) {
      for (const file of skill.resources) {
        const { result } = await readText(file.uri)
        const text = result?.contents[0].text ?? ''
        const digest = createHash('sha256').update(text, 'utf8').digest('hex')
        expect(file.digest).toBe(`sha256:${digest}`)
      }
    }
  })

  it('names only real tools, and no write tool in a read skill', async () => {
    const tools = new Map(GATHER_MCP_TOOLS.map((t) => [t.name, t.access]))
    for (const skill of await skills(READ_WRITE)) {
      const { result } = await readText(skill.uri)
      const named = [
        ...(result?.contents[0].text ?? '').matchAll(/`([a-z]+(?:_[a-z]+)+)`/g),
      ].map((m) => m[1])
      expect(named.length).toBeGreaterThan(0)
      for (const name of named) {
        expect(tools.has(name), `${skill.frontmatter.name}: ${name}`).toBe(true)
        if (skill.frontmatter.metadata.access === 'read')
          expect(tools.get(name), `${skill.frontmatter.name}: ${name}`).toBe(
            'read',
          )
      }
    }
  })

  it('keeps the instructions to the Group and id rules', () => {
    for (const owned of [
      'plan_meal',
      'idempotencyKey',
      'get_current_user',
      'show_',
      'YYYY',
      'HH:MM',
      'delete',
    ])
      expect(INSTRUCTIONS).not.toContain(owned)
    expect(INSTRUCTIONS).toContain('list_groups')
    expect(INSTRUCTIONS).toContain('IDs come from list tools')
  })
})

type ToolResult = {
  resultType?: string
  isError?: boolean
  content?: { text: string }[]
  structuredContent?: Record<string, unknown>
  inputRequests?: Record<
    string,
    {
      method: string
      params: {
        message: string
        requestedSchema: {
          properties: Record<string, { oneOf?: { const: string; title: string }[] }>
        }
      }
    }
  >
}

const FORM = { elicitation: { form: {} } }

async function call(
  backend: GatherBackend,
  name: string,
  args: Params,
  extra: { capabilities?: Params; inputResponses?: Params } = {},
) {
  const { result, error } = await send<ToolResult>(
    modern(
      'tools/call',
      {
        name,
        arguments: args,
        ...(extra.inputResponses ? { inputResponses: extra.inputResponses } : {}),
      },
      extra.capabilities ?? FORM,
    ),
    options(backend),
  )
  expect(error).toBeUndefined()
  return result as ToolResult
}

const accept = (content: Params) => ({ action: 'accept', content })

describe('Gather MCP elicitation', () => {
  it('makes groupId optional only for a client that can elicit', async () => {
    const required = async (request: Request) => {
      const { result } = await send<{
        tools: { name: string; inputSchema: { required?: string[] } }[]
      }>(request, options(fakeBackend()))
      return result?.tools.find((t) => t.name === 'list_task_lists')
        ?.inputSchema.required
    }
    expect(await required(modern('tools/list', {}, FORM))).toBeUndefined()
    expect(await required(modern('tools/list', {}, {}))).toContain('groupId')
    expect(
      await required(modern('tools/list', {}, { elicitation: { url: {} } })),
    ).toContain('groupId')
    expect(await required(legacy('tools/list'))).toContain('groupId')
  })

  it('asks which Group when the agent leaves it out, then reads that one', async () => {
    const backend = fakeBackend({
      'taskLists:list': () => [],
      'groups:members': () => [],
    })
    const asked = await call(backend, 'list_task_lists', {})
    expect(asked.resultType).toBe('input_required')
    const question = asked.inputRequests?.group
    expect(question?.method).toBe('elicitation/create')
    expect(question?.params.requestedSchema.properties.groupId.oneOf).toEqual([
      { const: 'group_home', title: 'Home' },
      { const: 'group_club', title: 'Club' },
    ])
    expect(backend.calls.map((c) => c.name)).toEqual(['groups:myGroups'])

    const answered = await call(
      backend,
      'list_task_lists',
      {},
      { inputResponses: { group: accept({ groupId: 'group_club' }) } },
    )
    expect(answered.resultType).toBe('complete')
    expect(answered.isError).toBeUndefined()
    expect(backend.calls).toContainEqual({
      kind: 'query',
      name: 'taskLists:list',
      args: { groupSlug: 'club' },
    })
  })

  it('reads nothing when the user declines, and asks again for a Group they are not in', async () => {
    const backend = fakeBackend()
    for (const action of ['decline', 'cancel']) {
      const out = await call(
        backend,
        'list_task_lists',
        {},
        { inputResponses: { group: { action } } },
      )
      expect(out.structuredContent).toMatchObject({ done: false })
      expect(out.content?.[0].text).toMatch(/did not pick a Group/)
    }
    const again = await call(
      backend,
      'list_task_lists',
      {},
      { inputResponses: { group: accept({ groupId: 'group_other' }) } },
    )
    expect(again.resultType).toBe('input_required')
    expect(backend.calls.some((c) => c.name === 'taskLists:list')).toBe(false)
  })

  const taken = () => ({
    meals: [
      { _id: 'meal_1', date: '2026-12-01', slot: 'dinner', title: 'Snert' },
    ],
    members: [],
    events: [],
    preferences: { memberDefaults: [], slots: ['dinner'] },
  })
  const replaceDinner = {
    groupId: 'group_home',
    idempotencyKey: KEY,
    date: '2026-12-01',
    slot: 'dinner',
    recipeId: 'recipe_2',
    replace: true,
  }
  const plans = (backend: { calls: Call[] }) =>
    backend.calls.filter((c) => c.name === 'mealPlan:plan')

  it('confirms a plan_meal replace with the user before writing once', async () => {
    const backend = fakeBackend({
      'mealPlan:week': taken,
      'mealPlan:plan': () => 'meal_2',
    })
    const asked = await call(backend, 'plan_meal', replaceDinner)
    expect(asked.resultType).toBe('input_required')
    const [key] = Object.keys(asked.inputRequests ?? {})
    expect(key).toMatch(/^confirm-[0-9a-f]{16}$/)
    expect(asked.inputRequests?.[key].params.message).toBe(
      'Replace "Snert", the dinner planned on 2026-12-01 in Home?',
    )
    expect(plans(backend)).toEqual([])

    const done = await call(backend, 'plan_meal', replaceDinner, {
      inputResponses: { [key]: accept({ confirm: true }) },
    })
    expect(done.structuredContent).toEqual({ mealId: 'meal_2' })
    expect(plans(backend)).toHaveLength(1)
    expect(plans(backend)[0].args).toMatchObject({
      groupSlug: 'home',
      replace: true,
      idempotencyKey: KEY,
    })
  })

  /** The confirmation key the server asks under for these meals. */
  async function confirmKeyFor(meals: ReturnType<typeof taken>) {
    const asked = await call(
      fakeBackend({ 'mealPlan:week': () => meals }),
      'plan_meal',
      replaceDinner,
    )
    return Object.keys(asked.inputRequests ?? {})[0]
  }

  it('saves nothing when the user declines the replace, even once the slot is empty', async () => {
    const key = await confirmKeyFor(taken())
    const emptied = () => ({ ...taken(), meals: [] })
    for (const week of [taken, emptied]) {
      const backend = fakeBackend({ 'mealPlan:week': week })
      for (const response of [
        { action: 'decline' },
        { action: 'cancel' },
        accept({ confirm: false }),
      ]) {
        const out = await call(backend, 'plan_meal', replaceDinner, {
          inputResponses: { [key]: response },
        })
        expect(out.content?.[0].text).toBe(
          'Not saved: the user did not confirm.',
        )
      }
      expect(plans(backend)).toEqual([])
    }
  })

  it('asks again when another meal took the slot after the user said yes', async () => {
    const key = await confirmKeyFor(taken())
    const swapped = () => ({
      ...taken(),
      meals: [
        { _id: 'meal_9', date: '2026-12-01', slot: 'dinner', title: 'Stamppot' },
      ],
    })
    const backend = fakeBackend({ 'mealPlan:week': swapped })
    const again = await call(backend, 'plan_meal', replaceDinner, {
      inputResponses: { [key]: accept({ confirm: true }) },
    })
    expect(again.resultType).toBe('input_required')
    const [newKey] = Object.keys(again.inputRequests ?? {})
    expect(newKey).not.toBe(key)
    expect(again.inputRequests?.[newKey].params.message).toBe(
      'Replace "Stamppot", the dinner planned on 2026-12-01 in Home?',
    )
    expect(plans(backend)).toEqual([])
  })

  it('does not ask when the slot is empty or nothing is replaced', async () => {
    const backend = fakeBackend({
      'mealPlan:week': () => ({ ...taken(), meals: [] }),
      'mealPlan:plan': () => 'meal_3',
    })
    expect(
      (await call(backend, 'plan_meal', replaceDinner)).structuredContent,
    ).toEqual({ mealId: 'meal_3' })
    const fresh = fakeBackend({ 'mealPlan:plan': () => 'meal_4' })
    expect(
      (await call(fresh, 'plan_meal', { ...replaceDinner, replace: false }))
        .structuredContent,
    ).toEqual({ mealId: 'meal_4' })
    expect(fresh.calls.some((c) => c.name === 'mealPlan:week')).toBe(false)
  })

  it('asks the Group and the replace in one form when both are open', async () => {
    const { groupId: _, ...noGroup } = replaceDinner
    const backend = fakeBackend({
      'mealPlan:week': taken,
      'mealPlan:plan': () => 'meal_5',
    })
    const asked = await call(backend, 'plan_meal', noGroup)
    const form = asked.inputRequests?.group.params.requestedSchema.properties
    expect(Object.keys(form ?? {})).toEqual(['groupId', 'confirm'])

    const refused = await call(backend, 'plan_meal', noGroup, {
      inputResponses: { group: accept({ groupId: 'group_home', confirm: false }) },
    })
    expect(refused.content?.[0].text).toBe('Not saved: the user did not confirm.')
    expect(plans(backend)).toEqual([])

    const done = await call(backend, 'plan_meal', noGroup, {
      inputResponses: { group: accept({ groupId: 'group_home', confirm: true }) },
    })
    expect(done.structuredContent).toEqual({ mealId: 'meal_5' })
    expect(plans(backend)).toHaveLength(1)
  })

  it('writes on the first call for a client that cannot elicit (chat path)', async () => {
    for (const request of [
      (args: Params) =>
        modern('tools/call', { name: 'plan_meal', arguments: args }, {}),
      (args: Params) =>
        legacy('tools/call', { name: 'plan_meal', arguments: args }),
    ]) {
      const backend = fakeBackend({
        'mealPlan:week': taken,
        'mealPlan:plan': () => 'meal_6',
      })
      const { result } = await send<ToolResult>(
        request(replaceDinner),
        options(backend),
      )
      expect(result?.resultType ?? 'complete').toBe('complete')
      expect(result?.structuredContent).toEqual({ mealId: 'meal_6' })
      expect(backend.calls.map((c) => c.name)).toEqual([
        'groups:myGroups',
        'mealPlan:plan',
      ])
      // Without the Group the call is refused, not asked.
      const { groupId: _, ...noGroup } = replaceDinner
      const refused = await send<ToolResult>(request(noGroup), options(backend))
      expect(refused.result?.isError).toBe(true)
      expect(plans(backend)).toHaveLength(1)
    }
  })
})
