/**
 * Writes to a linked list (APP-448): who may make them, what they refuse, and
 * that what Todoist answers decides the result. The adapter's own calls are in
 * `lib/taskProviders/todoist.test.ts`.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  alice,
  carla,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { CONNECTED_APP_READ_ONLY } from './lib/connectedApps'
import { IDEMPOTENCY_KEY_REQUIRED } from './lib/idempotency'
import { PEOPLE_WAIT_MS } from './taskLists'

const HOME = 'linked-home'
const AWAY = 'linked-away'

async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const person = (identity: typeof alice, name: string) =>
      ctx.db.insert('users', {
        clerkId: identity.subject,
        name,
        email: identity.email,
      })
    const aliceId = await person(alice, 'Alice')
    const carlaId = await person(carla, 'Carla')
    const home = await seedGroup(ctx, { name: 'Home', slug: HOME })
    const away = await seedGroup(ctx, { name: 'Away', slug: AWAY })
    await seedMember(ctx, home, aliceId, 'admin')
    await seedMember(ctx, away, carlaId, 'admin')
    await seedMember(ctx, away, aliceId, 'member')
    const connection = (provider: 'todoist' | 'notion') =>
      ctx.db.insert('integrationConnections', {
        groupId: home,
        provider,
        accessToken: `${provider}-token`,
        accountLabel: provider,
        connectedBy: aliceId,
      })
    const linked = async (provider: 'todoist' | 'notion') => {
      const connectionId = await connection(provider)
      const listId = await ctx.db.insert('taskLists', {
        groupId: home,
        name: provider,
        provider,
        providerConfig: { connectionId, sourceId: 'proj' },
        order: 0,
      })
      return { connectionId, listId }
    }
    const todoist = await linked('todoist')
    const notion = await linked('notion')
    const local = await ctx.db.insert('taskLists', {
      groupId: home,
      name: 'local',
      provider: 'local',
      order: 0,
    })
    return { aliceId, carlaId, home, todoist, notion, local }
  })
  return { t, ...ids }
}

function todoistAnswers(answer: (method: string, path: string, body: string) => Response) {
  const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) =>
    answer(init.method ?? 'GET', new URL(input).pathname.replace('/api/v1', ''), String(init.body ?? '')),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })
const create = { kind: 'create', title: ' Buy soil ' } as const

afterEach(() => vi.unstubAllGlobals())

describe('taskLists.writeTask', () => {
  test('sends the write with the Group’s token and answers the task', async () => {
    const { t, todoist } = await seed()
    const commands = (body: string) =>
      JSON.parse(new URLSearchParams(body).get('commands') ?? '[]')
    const fetchMock = todoistAnswers((method, _, body) => {
      if (method === 'GET') {
        return json({ id: 'n1', content: 'Buy soil', priority: 1, project_id: 'proj' })
      }
      const [{ uuid, temp_id }] = commands(body)
      return json({
        sync_status: { [uuid]: 'ok' },
        temp_id_mapping: { [temp_id]: 'n1' },
      })
    })
    const result = await t.withIdentity(alice).action(api.taskLists.writeTask, {
      listId: todoist.listId,
      groupSlug: HOME,
      write: create,
    })
    expect(result).toMatchObject({
      status: 'ok',
      refresh: false,
      tasks: [{ externalId: 'n1', title: 'Buy soil' }],
    })
    const [, init] = fetchMock.mock.calls[0]
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer todoist-token' })
    expect(commands(init?.body as string)[0].args.content).toBe('Buy soil')
    expect(
      await t.run((ctx) => ctx.db.query('tasks').collect()),
    ).toEqual([])
  })

  test('is refused to a stranger and at another Group’s address', async () => {
    const { t, todoist } = await seed()
    const fetchMock = todoistAnswers(() => json({}))
    for (const [who, groupSlug] of [
      [carla, HOME],
      [carla, AWAY],
      [alice, AWAY],
    ] as const) {
      await expect(
        t.withIdentity(who).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug,
          write: create,
        }),
      ).rejects.toThrow()
    }
    await expect(
      t.action(api.taskLists.writeTask, {
        listId: todoist.listId,
        groupSlug: HOME,
        write: create,
      }),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('is refused to a read-only connected app', async () => {
    const { t, todoist } = await seed()
    const fetchMock = todoistAnswers(() => json({}))
    await expect(
      t
        .withIdentity({
          ...alice,
          client_id: 'client_claude',
          scope: 'gather:read',
        })
        .action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: create,
        }),
    ).rejects.toThrow(CONNECTED_APP_READ_ONLY)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('a connected app’s create needs a request key (ADR-0046)', async () => {
    const { t, todoist } = await seed()
    const fetchMock = todoistAnswers(() => json({}))
    await expect(
      t
        .withIdentity({
          ...alice,
          client_id: 'client_claude',
          scope: 'gather:write',
        })
        .action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: create,
        }),
    ).rejects.toThrow(IDEMPOTENCY_KEY_REQUIRED)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('Notion and local lists are refused', async () => {
    const { t, notion, local } = await seed()
    const fetchMock = todoistAnswers(() => json({}))
    for (const listId of [notion.listId, local]) {
      await expect(
        t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId,
          groupSlug: HOME,
          write: create,
        }),
      ).rejects.toThrow(/read-only/)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('writes that make no sense never reach Todoist', async () => {
    const { t, todoist } = await seed()
    const fetchMock = todoistAnswers(() => json({}))
    for (const write of [
      { kind: 'create', title: '  ' },
      { kind: 'create', title: 'x', dueDate: 'tomorrow' },
      { kind: 'update', taskId: 't1', title: '' },
      { kind: 'move', taskId: 't1', parentId: 't1' },
    ] as const) {
      await expect(
        t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write,
        }),
      ).rejects.toThrow()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test.each([
    [403, { status: 'reconnect', provider: 'todoist' }],
    [503, { status: 'error', reason: 'failed' }],
  ])('a %i from Todoist', async (status, expected) => {
    const { t, todoist } = await seed()
    todoistAnswers(() => json({}, status))
    expect(
      await t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: todoist.listId,
        groupSlug: HOME,
        write: create,
      }),
    ).toEqual(expected)
  })

  test('a lost network is a failure; a task elsewhere is not found', async () => {
    const { t, todoist } = await seed()
    const write = { kind: 'setDone', taskId: 't1', done: false } as const
    const run = () =>
      t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: todoist.listId,
        groupSlug: HOME,
        write,
      })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await run()).toEqual({ status: 'error', reason: 'failed' })
    todoistAnswers(() =>
      json({ id: 't1', content: 'x', priority: 1, project_id: 'elsewhere' }),
    )
    expect(await run()).toEqual({ status: 'error', reason: 'not-found' })
  })

  test('a task moves to another list of its own connection only (APP-821)', async () => {
    const { t, todoist, notion, local } = await seed()
    const { garden, otherAccount, away } = await t.run(async (ctx) => {
      const list = await ctx.db.get(todoist.listId)
      if (!list) throw new Error('no list')
      const { _id, _creationTime, ...fields } = list
      const otherGroup = await ctx.db
        .query('groups')
        .withIndex('by_slug', (q) => q.eq('slug', AWAY))
        .unique()
      if (!otherGroup) throw new Error('no group')
      const connection = await ctx.db.get(todoist.connectionId)
      if (!connection) throw new Error('no connection')
      const other = await ctx.db.insert('integrationConnections', {
        groupId: connection.groupId,
        provider: 'todoist',
        accessToken: 'other',
        accountLabel: 'other',
        connectedBy: connection.connectedBy,
      })
      const config = { connectionId: todoist.connectionId, sourceId: 'garden' }
      const insert = (more: object) =>
        ctx.db.insert('taskLists', { ...fields, providerConfig: config, ...more })
      return {
        garden: await insert({}),
        otherAccount: await insert({
          providerConfig: { connectionId: other, sourceId: 'garden' },
        }),
        away: await insert({ groupId: otherGroup._id }),
      }
    })
    const move = (listId: typeof garden, from = todoist.listId) =>
      t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: from,
        groupSlug: HOME,
        write: { kind: 'moveToList', taskId: 't1', listId },
      })
    const task = { id: 't1', content: 'x', priority: 1, project_id: 'proj' }
    const fetchMock = todoistAnswers((method) =>
      json(
        method === 'GET'
          ? task
          : { ...task, project_id: 'garden', responsible_uid: 'C' },
      ),
    )
    for (const refused of [otherAccount, notion.listId, local]) {
      await expect(move(refused)).rejects.toThrow(/read-only/)
    }
    // Alice is in that Group too, but it is not the one she is in here.
    await expect(move(away)).rejects.toThrow(/List not found/)
    for (const from of [local, notion.listId]) {
      await expect(move(garden, from)).rejects.toThrow(/read-only/)
    }
    expect(fetchMock).not.toHaveBeenCalled()

    expect(await move(garden)).toMatchObject({ status: 'ok', refresh: true })
    // The move is the last request: nobody reads whom the moved row is for.
    const last = fetchMock.mock.calls.at(-1)
    expect(last?.[0]).toMatch(/\/tasks\/t1\/move$/)
    expect(JSON.parse(String(last?.[1]?.body))).toEqual({ project_id: 'garden' })
  })

  describe('a delete (APP-753)', () => {
    const remove = { kind: 'delete', taskId: 't1' } as const
    const grantDelete = (
      t: Awaited<ReturnType<typeof seed>>['t'],
      connectionId: Id<'integrationConnections'>,
    ) =>
      t.run((ctx) =>
        ctx.db.patch(connectionId, {
          scopes: ['data:read_write', 'data:delete'],
        }),
      )

    test('on a connection made before the delete scope asks to reconnect, and sends nothing', async () => {
      const { t, todoist } = await seed()
      const fetchMock = todoistAnswers(() => json({}))
      expect(
        await t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: remove,
        }),
      ).toEqual({ status: 'error', reason: 'reconnect-to-delete' })
      expect(fetchMock).not.toHaveBeenCalled()
      // The same connection still writes.
      todoistAnswers((method, _, body) => {
        if (method === 'GET') {
          return json({ id: 'n1', content: 'x', priority: 1, project_id: 'proj' })
        }
        const [{ uuid, temp_id }] = JSON.parse(
          new URLSearchParams(body).get('commands') ?? '[]',
        )
        return json({
          sync_status: { [uuid]: 'ok' },
          temp_id_mapping: { [temp_id]: 'n1' },
        })
      })
      expect(
        await t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: create,
        }),
      ).toMatchObject({ status: 'ok' })
    })

    test('deletes the task in Todoist once the connection may', async () => {
      const { t, todoist } = await seed()
      await grantDelete(t, todoist.connectionId)
      const fetchMock = todoistAnswers((method) =>
        method === 'GET'
          ? json({ id: 't1', content: 'x', priority: 1, project_id: 'proj' })
          : new Response(null, { status: 204 }),
      )
      expect(
        await t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: remove,
        }),
      ).toEqual({ status: 'ok', refresh: false, tasks: [] })
      const last = fetchMock.mock.calls.at(-1)
      expect(last?.[0]).toMatch(/\/tasks\/t1$/)
      expect(last?.[1]?.method).toBe('DELETE')
    })

    test('a task of another project is not found, and nothing is deleted', async () => {
      const { t, todoist } = await seed()
      await grantDelete(t, todoist.connectionId)
      const fetchMock = todoistAnswers(() =>
        json({ id: 't1', content: 'x', priority: 1, project_id: 'elsewhere' }),
      )
      expect(
        await t.withIdentity(alice).action(api.taskLists.writeTask, {
          listId: todoist.listId,
          groupSlug: HOME,
          write: remove,
        }),
      ).toEqual({ status: 'error', reason: 'not-found' })
      expect(
        fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE'),
      ).toEqual([])
    })

    test('stays in the app: a connected app may not delete', async () => {
      const { t, todoist } = await seed()
      await grantDelete(t, todoist.connectionId)
      const fetchMock = todoistAnswers(() => json({}))
      await expect(
        t
          .withIdentity({
            ...alice,
            client_id: 'client_claude',
            scope: 'gather:read gather:write',
          })
          .action(api.taskLists.writeTask, {
            listId: todoist.listId,
            groupSlug: HOME,
            write: remove,
          }),
      ).rejects.toThrow()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    test('lists and connections say whether it may delete', async () => {
      const { t, todoist } = await seed()
      const read = async () => {
        const lists = await t
          .withIdentity(alice)
          .query(api.taskLists.list, { groupSlug: HOME })
        const connections = await t
          .withIdentity(alice)
          .query(api.integrations.listConnections, { groupSlug: HOME })
        return {
          lists: Object.fromEntries(
            lists.map((l) => [l.name, l.capabilities.delete]),
          ),
          connections: Object.fromEntries(
            connections.map((c) => [c.provider, c.reconnectToDelete]),
          ),
        }
      }
      expect(await read()).toEqual({
        lists: { todoist: false, notion: false, local: false },
        connections: { todoist: true, notion: false },
      })
      await grantDelete(t, todoist.connectionId)
      expect(await read()).toEqual({
        lists: { todoist: true, notion: false, local: false },
        connections: { todoist: false, notion: false },
      })
    })
  })

  test('a connection that is gone asks to reconnect', async () => {
    const { t, todoist } = await seed()
    await t.run((ctx) => ctx.db.delete(todoist.connectionId))
    expect(
      await t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: todoist.listId,
        groupSlug: HOME,
        write: create,
      }),
    ).toEqual({ status: 'reconnect', provider: 'todoist' })
  })
})

test('lists say who can be written, and installed phones still see linked ones read-only', async () => {
  const { t } = await seed()
  const lists = await t
    .withIdentity(alice)
    .query(api.taskLists.list, { groupSlug: HOME })
  expect(
    Object.fromEntries(
      lists.map((l) => [l.name, [l.writable, l.capabilities.write]]),
    ),
  ).toEqual({
    todoist: [false, true],
    notion: [false, false],
    local: [true, false],
  })
})

test('a new Todoist connection asks to read, write and delete, and names where to return', async () => {
  const { t } = await seed()
  vi.stubEnv('TODOIST_CLIENT_ID', 'client')
  const url = await t.withIdentity(alice).action(api.integrations.getAuthorizeUrl, {
    provider: 'todoist',
    redirectUri: 'https://gather.example/integrations/callback',
    state: 's',
  })
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
    client_id: 'client',
    scope: 'data:read_write,data:delete',
    redirect_uri: 'https://gather.example/integrations/callback',
    state: 's',
  })
  vi.unstubAllEnvs()
})

test('finishing a Todoist connection repeats the redirect URI it set out with', async () => {
  const { t } = await seed()
  vi.stubEnv('TODOIST_CLIENT_ID', 'client')
  vi.stubEnv('TODOIST_CLIENT_SECRET', 'secret')
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ access_token: 'token' }),
  )
  vi.stubGlobal('fetch', fetchMock)
  await t.withIdentity(alice).action(api.integrations.completeOAuth, {
    provider: 'todoist',
    groupSlug: HOME,
    code: 'code',
    redirectUri: 'https://gather.example/integrations/callback',
  })
  expect(
    Object.fromEntries(
      new URLSearchParams(String(fetchMock.mock.calls[0][1].body)),
    ),
  ).toEqual({
    client_id: 'client',
    client_secret: 'secret',
    code: 'code',
    redirect_uri: 'https://gather.example/integrations/callback',
  })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('reconnecting an older Todoist connection lets it delete (APP-753)', async () => {
  const { t, todoist } = await seed()
  vi.stubEnv('TODOIST_CLIENT_ID', 'client')
  vi.stubEnv('TODOIST_CLIENT_SECRET', 'secret')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ access_token: 'new-token' })),
  )
  await t.withIdentity(alice).action(api.integrations.completeOAuth, {
    provider: 'todoist',
    groupSlug: HOME,
    code: 'code',
    redirectUri: 'https://gather.example/integrations/callback',
  })
  // The same connection, so its lists keep their place.
  expect(await t.run((ctx) => ctx.db.get(todoist.connectionId))).toMatchObject({
    accessToken: 'new-token',
    scopes: ['data:read_write', 'data:delete'],
  })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('a Member who leaves while the provider answers stores no token (APP-908)', () => {
  type Harness = Awaited<ReturnType<typeof seed>>['t']
  /**
   * Alice finishes connecting `provider` to Away, and `during` runs while the
   * provider answers. Carla already holds Away's Todoist connection.
   */
  async function finishConnecting(
    provider: 'todoist' | 'notion',
    during: (t: Harness, away: Id<'groups'>) => Promise<unknown>,
  ) {
    const seeded = await seed()
    const { t, carlaId } = seeded
    const away = await t.run(async (ctx) => {
      const group = await ctx.db
        .query('groups')
        .withIndex('by_slug', (q) => q.eq('slug', AWAY))
        .unique()
      await ctx.db.insert('integrationConnections', {
        groupId: group!._id,
        provider: 'todoist',
        accessToken: 'carla-token',
        accountLabel: 'Todoist',
        connectedBy: carlaId,
      })
      return group!._id
    })
    for (const name of ['TODOIST', 'NOTION']) {
      vi.stubEnv(`${name}_CLIENT_ID`, 'client')
      vi.stubEnv(`${name}_CLIENT_SECRET`, 'secret')
    }
    vi.stubGlobal('fetch', async () => {
      await during(t, away)
      return Response.json({ access_token: 'alice-token' })
    })
    const finished = t
      .withIdentity(alice)
      .action(api.integrations.completeOAuth, {
        provider,
        groupSlug: AWAY,
        code: 'code',
        redirectUri: 'https://gather.example/integrations/callback',
      })
    const awayTokens = () =>
      t.run(async (ctx) =>
        (
          await ctx.db
            .query('integrationConnections')
            .withIndex('by_group_provider', (q) => q.eq('groupId', away))
            .collect()
        ).map((r) => [r.provider, r.accessToken, r.connectedBy]),
      )
    return { ...seeded, finished, awayTokens }
  }

  const leave = (t: Harness, away: Id<'groups'>) =>
    t.withIdentity(alice).mutation(api.groups.leaveGroup, { groupId: away })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  test('a new connection is not stored', async () => {
    const run = await finishConnecting('notion', leave)
    await expect(run.finished).rejects.toThrow('groups:not-a-member')
    expect(await run.awayTokens()).toEqual([
      ['todoist', 'carla-token', run.carlaId],
    ])
  })

  test("the Group's existing connection is not replaced", async () => {
    const run = await finishConnecting('todoist', leave)
    await expect(run.finished).rejects.toThrow('groups:not-a-member')
    expect(await run.awayTokens()).toEqual([
      ['todoist', 'carla-token', run.carlaId],
    ])
  })

  test('a Member who stays replaces it', async () => {
    const run = await finishConnecting('todoist', async () => {})
    await run.finished
    expect(await run.awayTokens()).toEqual([
      ['todoist', 'alice-token', run.aliceId],
    ])
  })
})

test('a Group deleted while the provider answers keeps no token (APP-877)', async () => {
  const { t, home } = await seed()
  vi.stubEnv('TODOIST_CLIENT_ID', 'client')
  vi.stubEnv('TODOIST_CLIENT_SECRET', 'secret')
  vi.stubGlobal('fetch', async () => {
    await t
      .withIdentity(alice)
      .mutation(api.groups.deleteGroup, { groupId: home })
    return Response.json({ access_token: 'token' })
  })
  await expect(
    t.withIdentity(alice).action(api.integrations.completeOAuth, {
      provider: 'todoist',
      groupSlug: HOME,
      code: 'code',
      redirectUri: 'https://gather.example/integrations/callback',
    }),
  ).rejects.toThrow('groups:unknown-group')
  expect(
    await t.run((ctx) => ctx.db.query('integrationConnections').collect()),
  ).toEqual([])
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('who a linked task is given to (APP-405)', () => {
  const SECRET = 'bob@elsewhere.example'
  /** A shared project with Alice (the connection's account), Carla and Bob. */
  function sharedProject(given: {
    uid: string | null
    peopleStatus?: () => number
    userStatus?: number
  }) {
    const sent: Record<string, unknown>[] = []
    todoistAnswers((method, path, body) => {
      if (method === 'POST') {
        const [command] = JSON.parse(
          new URLSearchParams(body).get('commands') ?? '[]',
        )
        sent.push(command.args)
        if ('responsible_uid' in command.args) {
          given.uid = command.args.responsible_uid
        }
        return json({ sync_status: { [command.uuid]: 'ok' } })
      }
      const task = {
        id: 't1',
        content: 'Call plumber',
        priority: 1,
        project_id: 'proj',
        responsible_uid: given.uid,
      }
      switch (path) {
        case '/tasks':
          return json({ results: [task], next_cursor: null })
        case '/tasks/t1':
          return json(task)
        case '/projects/proj':
          return json({ is_shared: true }, given.peopleStatus?.() ?? 200)
        case '/projects/proj/collaborators':
          return json({
            results: [
              { id: 'A', name: 'Alice T', email: 'work@alice.example' },
              { id: 'C', name: 'Carla T', email: carla.email.toUpperCase() },
              { id: 'B', name: 'Bob', email: SECRET },
            ],
            next_cursor: null,
          })
        case '/user':
          return given.userStatus
            ? json({}, given.userStatus)
            : json({ id: 'A' })
        default:
          return json({}, 404)
      }
    })
    return sent
  }
  const read = ({ t, todoist }: Awaited<ReturnType<typeof seed>>) =>
    t.withIdentity(alice).action(api.taskLists.getTasks, {
      listId: todoist.listId,
      groupSlug: HOME,
    })
  const give = (
    { t, todoist }: Awaited<ReturnType<typeof seed>>,
    assigneeId: Awaited<ReturnType<typeof seed>>['aliceId'] | null,
  ) =>
    t.withIdentity(alice).action(api.taskLists.writeTask, {
      listId: todoist.listId,
      groupSlug: HOME,
      write: { kind: 'update', taskId: 't1', assigneeId },
    })

  test('a read says which Members it can be, and no address or Todoist id', async () => {
    const seeded = await seed()
    sharedProject({ uid: 'A' })
    const result = await read(seeded)
    expect(result).toMatchObject({
      status: 'ok',
      tasks: [{ externalId: 't1', assigneeId: seeded.aliceId }],
      // Carla is in the project, but no Member of this Group.
      assignable: { shared: true, memberIds: [seeded.aliceId] },
    })
    expect(JSON.stringify(result)).not.toMatch(/example|@|responsibleId/)
  })

  test('someone who is no Member is shown by name', async () => {
    const seeded = await seed()
    sharedProject({ uid: 'B' })
    expect(await read(seeded)).toMatchObject({
      tasks: [{ assigneeName: 'Bob' }],
    })
  })

  test.each([401, 403, 503])('a %i for the people still loads the list', async (status) => {
    const seeded = await seed()
    sharedProject({ uid: 'A', peopleStatus: () => status })
    const result = await read(seeded)
    expect(result).toMatchObject({ status: 'ok', tasks: [{ assigneeName: '' }] })
    expect(result).not.toHaveProperty('assignable')
  })

  test('gives a task to a Member by address, and takes it back', async () => {
    const seeded = await seed()
    await seeded.t.run((ctx) =>
      seedMember(ctx, seeded.home, seeded.carlaId, 'member'),
    )
    const sent = sharedProject({ uid: null })
    expect(await give(seeded, seeded.carlaId)).toMatchObject({
      status: 'ok',
      tasks: [{ assigneeId: seeded.carlaId }],
    })
    const cleared = await give(seeded, null)
    expect(cleared).toMatchObject({ status: 'ok', tasks: [{ externalId: 't1' }] })
    expect(JSON.stringify(cleared)).not.toContain('assignee')
    expect(sent).toEqual([
      { id: 't1', responsible_uid: 'C' },
      { id: 't1', responsible_uid: null },
    ])
  })

  test('a project person who is no Member here cannot be given it', async () => {
    const seeded = await seed()
    const sent = sharedProject({ uid: null })
    expect(await give(seeded, seeded.carlaId)).toEqual({
      status: 'error',
      reason: 'not-assignable',
    })
    expect(sent).toEqual([])
  })

  test('a new task is given to a Member as it is made (APP-875)', async () => {
    const seeded = await seed()
    await seeded.t.run((ctx) =>
      seedMember(ctx, seeded.home, seeded.carlaId, 'member'),
    )
    const sent = sharedProject({ uid: null })
    expect(
      await seeded.t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: seeded.todoist.listId,
        groupSlug: HOME,
        write: { ...create, assigneeId: seeded.carlaId },
      }),
    ).toMatchObject({ status: 'ok' })
    expect(sent).toEqual([
      expect.objectContaining({ content: 'Buy soil', responsible_uid: 'C' }),
    ])
  })

  test('a new task is not made for a project person who is no Member here (APP-875)', async () => {
    const seeded = await seed()
    const sent = sharedProject({ uid: null })
    expect(
      await seeded.t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: seeded.todoist.listId,
        groupSlug: HOME,
        write: { ...create, assigneeId: seeded.carlaId },
      }),
    ).toEqual({ status: 'error', reason: 'not-assignable' })
    expect(sent).toEqual([])
  })

  test('a new task is not made for a Member the project does not have (APP-875)', async () => {
    const seeded = await seed()
    const danaId = await seeded.t.run(async (ctx) => {
      const id = await ctx.db.insert('users', {
        clerkId: 'user_dana',
        name: 'Dana',
        email: 'dana@home.example',
      })
      await seedMember(ctx, seeded.home, id, 'member')
      return id
    })
    const sent = sharedProject({ uid: null })
    expect(
      await seeded.t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: seeded.todoist.listId,
        groupSlug: HOME,
        write: { ...create, assigneeId: danaId },
      }),
    ).toEqual({ status: 'error', reason: 'not-assignable' })
    expect(await give(seeded, danaId)).toEqual({
      status: 'error',
      reason: 'not-assignable',
    })
    expect(sent).toEqual([])
  })

  test.each([401, 403, 503])('without its own account (%i), the project still has its people (APP-875)', async (userStatus) => {
    const seeded = await seed()
    sharedProject({ uid: 'B', userStatus })
    expect(await read(seeded)).toMatchObject({
      status: 'ok',
      tasks: [{ assigneeName: 'Bob' }],
      // Alice was known only as the connection's account.
      assignable: { shared: true, memberIds: [] },
    })
  })

  test('people that do not answer hold the list back no longer than its wait (APP-875)', async () => {
    const seeded = await seed()
    vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
      const path = new URL(input).pathname.replace('/api/v1', '')
      if (path === '/tasks') {
        return Promise.resolve(
          json({
            results: [{ id: 't1', content: 'Call plumber', priority: 1, project_id: 'proj' }],
            next_cursor: null,
          }),
        )
      }
      // Answers nothing until it is given up on.
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const reading = read(seeded)
      await vi.advanceTimersByTimeAsync(PEOPLE_WAIT_MS)
      const result = await reading
      expect(result).toMatchObject({ status: 'ok', tasks: [{ externalId: 't1' }] })
      expect(result).not.toHaveProperty('assignable')
    } finally {
      vi.useRealTimers()
    }
  })

  test('a write that landed while its people could not be read asks for a refresh', async () => {
    const seeded = await seed()
    sharedProject({ uid: 'A', peopleStatus: () => 503 })
    expect(
      await seeded.t.withIdentity(alice).action(api.taskLists.writeTask, {
        listId: seeded.todoist.listId,
        groupSlug: HOME,
        write: { kind: 'update', taskId: 't1', title: 'Plumber' },
      }),
    ).toMatchObject({
      status: 'ok',
      refresh: true,
      tasks: [{ externalId: 't1', assigneeName: '' }],
    })
  })
})
