import { nl } from '@gather/core/messages'
import { noteRefusal } from '@gather/core/refusals'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ConvexError } from 'convex/values'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { NotePage } from './NotePage'
import { NotesPage } from './NotesPage'
import { discardDraft, IDLE } from './noteDrafts'
import { noteWhen } from './noteText'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  fail: new Set<string>(),
  refuse: null as { kind: string } | null,
  /** What a mutation answers, when not `new-id`. */
  answers: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  navigated: [] as unknown[],
  desktop: true,
  page: {} as Record<string, unknown>,
  pinnedPage: {} as Record<string, unknown>,
}))

vi.mock('../../../convex/_generated/api', () => {
  const module = (name: string) =>
    new Proxy({}, { get: (_, key) => `${name}:${String(key)}` })
  return { api: new Proxy({}, { get: (_, key) => module(String(key)) }) }
})

vi.mock('@clerk/react', () => ({ useAuth: () => ({ userId: 'u1' }) }))

vi.mock('convex/react', () => ({
  useQuery: (name: string, args: unknown) => {
    if (args === 'skip') return undefined
    const answer = state.queries[name]
    return typeof answer === 'function' ? answer(args) : answer
  },
  usePaginatedQuery: (_name: string, args: { pinnedOnly?: boolean }) =>
    args.pinnedOnly ? state.pinnedPage : state.page,
  useMutation: (name: string) => async (args: Record<string, unknown>) => {
    state.calls.push([name, args])
    if (state.refuse) throw new ConvexError(state.refuse)
    if (state.fail.has(name)) throw new Error('nope')
    const answer = state.answers[name]
    return answer ? answer(args) : 'new-id'
  },
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (to: unknown) => {
    state.navigated.push(to)
  },
  Link: ({
    children,
    to,
    params,
    search,
  }: {
    children: ReactNode
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
  }) => (
    <a
      href={`${to.replace('$noteId', params?.noteId ?? '')}${search ? `?${new URLSearchParams(search)}` : ''}`}
    >
      {children}
    </a>
  ),
}))

const note = (id: string, title: string, more: object = {}) => ({
  _id: id,
  title,
  body: `${title} body\nsecond`,
  pinned: false,
  updatedAt: Date.UTC(2026, 10, 12, 12),
  updatedByName: 'Nora',
  updatedByMe: false,
  ...more,
})
const WIFI = note('n1', 'Wifi', { pinned: true })
const BOILER = note('n2', 'Boiler', { pinned: true })
const GIFTS = note('n3', 'Gifts')
const ALL = [WIFI, BOILER, GIFTS]

beforeEach(() => {
  for (const id of ['n1', 'n2', 'n3', 'n4']) discardDraft(`u1:g_household:${id}`)
  state.calls = []
  state.fail = new Set()
  state.refuse = null
  state.answers = {}
  state.navigated = []
  state.desktop = true
  window.matchMedia = ((query: string) => ({
    matches: state.desktop,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  state.page = { results: [GIFTS], status: 'Exhausted', loadMore: () => {} }
  state.pinnedPage = {
    results: [WIFI, BOILER],
    status: 'Exhausted',
    loadMore: () => {},
  }
  state.queries = {
    'notes:get': ({ noteId }: { noteId: string }) =>
      ALL.find(({ _id }) => _id === noteId) ?? null,
    'notes:searchNotes': [],
  }
})

const callsOf = (name: string) =>
  state.calls.filter(([called]) => called === name).map(([, args]) => args)
const body = () => screen.getByRole('textbox', { name: 'Start writing' })
const row = (title: string) => screen.getByRole('link', { name: title })

describe('the list', () => {
  test('shows Pinned, then Recent, each in the order the server gave', () => {
    renderInGroup(<NotesPage />)
    const rowsOf = (name: string) =>
      within(screen.getByRole('region', { name }))
        .getAllByRole('link')
        .map((link) => link.textContent)
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Pinned', 'Recent', 'Pick a note'])
    expect(rowsOf('Pinned')).toEqual(['Wifi', 'Boiler'])
    expect(rowsOf('Recent')).toEqual(['Gifts'])
    expect(screen.getByText('Nov 12 · Wifi body')).toBeInTheDocument()
    expect(screen.getByTestId('wash-summary')).toHaveTextContent(
      '3 notes · 2 pinned',
    )
  })

  test('a pin moves a note to Pinned without touching its text', async () => {
    renderInGroup(<NotesPage noteId="n3" />)
    fireEvent.click(screen.getByRole('button', { name: 'Pin note' }))
    expect(callsOf('notes:update')).toEqual([
      { noteId: 'n3', groupSlug: 'jansen-household', pinned: true },
    ])
  })

  test('a refused pin is said', async () => {
    state.fail.add('notes:update')
    renderInGroup(<NotesPage noteId="n1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Unpin note' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nope')
  })

  test('offers the older notes while there are more', () => {
    const loadMore = vi.fn()
    state.page = { results: [GIFTS], status: 'CanLoadMore', loadMore }
    renderInGroup(<NotesPage />)
    expect(screen.getByTestId('wash-summary')).toHaveTextContent('3+ notes')
    fireEvent.click(screen.getByRole('button', { name: 'Show more notes' }))
    expect(loadMore).toHaveBeenCalled()
  })

  test('reads on through empty pages before it says there are no notes', () => {
    const loadMore = vi.fn()
    const loadPinned = vi.fn()
    state.page = { results: [], status: 'CanLoadMore', loadMore }
    state.pinnedPage = { results: [], status: 'CanLoadMore', loadMore: loadPinned }
    renderInGroup(<NotesPage />)
    expect(loadMore).toHaveBeenCalled()
    expect(loadPinned).toHaveBeenCalled()
    expect(screen.queryByText('No notes yet.')).toBeNull()
    expect(screen.getByLabelText('Loading…')).toBeInTheDocument()
  })

  test('search asks the server once there are two letters', async () => {
    state.queries['notes:searchNotes'] = ({ query }: { query: string }) =>
      query === 'gi' ? [GIFTS] : []
    renderInGroup(<NotesPage />)
    const field = screen.getByRole('searchbox', { name: 'Search notes' })
    fireEvent.click(screen.getByRole('button', { name: 'Search in Notes' }))
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: 'g' } })
    expect(screen.getByText('Type at least two letters.')).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'gi' } })
    expect(await screen.findByRole('link', { name: 'Gifts' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Wifi' })).toBeNull()
    fireEvent.change(field, { target: { value: 'zz' } })
    expect(await screen.findByText('No notes found')).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(row('Wifi')).toBeInTheDocument()
    expect(field).toHaveValue('')
    expect(field).toHaveFocus()
  })

  test('no notes is an invitation, in Dutch too', () => {
    state.pinnedPage = { results: [], status: 'Exhausted', loadMore: () => {} }
    state.page = { results: [], status: 'Exhausted', loadMore: () => {} }
    renderInGroup(<NotesPage />, { locale: 'nl' })
    expect(screen.getByText('Nog geen notities.')).toBeInTheDocument()
  })
})

describe('the selection', () => {
  test('a row is the address of its note: in the URL on a desktop, a page below', () => {
    const { unmount } = renderInGroup(<NotesPage />)
    expect(row('Wifi')).toHaveAttribute('href', '/notes?note=n1')
    unmount()
    state.desktop = false
    renderInGroup(<NotesPage />)
    expect(row('Wifi')).toHaveAttribute('href', '/notes/n1')
  })

  test('the address opens its note, and Escape closes it onto its row', () => {
    const { rerender } = renderInGroup(<NotesPage noteId="n3" />)
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Gifts')
    body().focus()
    fireEvent.keyDown(body(), { key: 'Escape' })
    expect(state.navigated).toEqual([
      expect.objectContaining({ to: '/notes', search: {} }),
    ])
    rerender(<NotesPage />)
    expect(row('Gifts')).toHaveFocus()
  })

  test('a note that is gone says so, with a way back', () => {
    renderInGroup(<NotesPage noteId="n9" />)
    expect(screen.getByRole('heading', { name: 'Not found.' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Notes' }))
    expect(state.navigated).toHaveLength(1)
  })
})

describe('the note', () => {
  test('says who changed it and that it is saved', () => {
    renderInGroup(<NotesPage noteId="n1" />)
    const status = screen.getByTestId('note-status')
    expect(status).toHaveTextContent('Saved')
    expect(status.parentElement).toHaveTextContent(
      'Edited by Nora · Nov 12 · Saved',
    )
  })

  test('typing saves after a pause, and says so', async () => {
    vi.useFakeTimers()
    try {
      renderInGroup(<NotesPage noteId="n1" />)
      fireEvent.change(body(), { target: { value: 'new text' } })
      expect(screen.getByTestId('note-status')).toHaveTextContent('Saving…')
      expect(state.calls).toEqual([])
      await act(() => vi.advanceTimersByTimeAsync(IDLE))
      expect(callsOf('notes:update')).toEqual([
        {
          noteId: 'n1',
          groupSlug: 'jansen-household',
          body: 'new text',
          baseUpdatedAt: WIFI.updatedAt,
          // Their own save from another device or tab is newer too (APP-996).
          checkOwnEdits: true,
        },
      ])
      expect(screen.getByTestId('note-status')).toHaveTextContent('Saved')
    } finally {
      vi.useRealTimers()
    }
  })

  test('a failed save is said, and the text survives closing the note', async () => {
    state.fail.add('notes:update')
    const { rerender } = renderInGroup(<NotesPage noteId="n1" />)
    fireEvent.change(body(), { target: { value: 'mine' } })
    fireEvent.blur(body())
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your text is still here. nope',
    )
    rerender(<NotesPage />)
    expect(screen.getByText('Not saved · Wifi body')).toBeInTheDocument()
    rerender(<NotesPage noteId="n1" />)
    expect(body()).toHaveValue('mine')

    state.fail.clear()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() =>
      expect(screen.getByTestId('note-status')).toHaveTextContent('Saved'),
    )
    expect(callsOf('notes:update')).toHaveLength(2)
  })

  test('a note that is too long is said in the reader’s language, and kept', async () => {
    state.refuse = noteRefusal('too-long')
    renderInGroup(<NotesPage noteId="n1" />, { locale: 'nl' })
    const field = screen.getByRole('textbox', { name: nl.notes.bodyPlaceholder })
    fireEvent.change(field, { target: { value: 'mine' } })
    fireEvent.blur(field)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      nl.notes.refusals['notes:too-long'],
    )
    expect(field).toHaveValue('mine')
  })

  test('unsaved text of a note somebody deleted can still be copied', async () => {
    state.fail.add('notes:update')
    const { rerender } = renderInGroup(<NotesPage noteId="n1" />)
    fireEvent.change(body(), { target: { value: 'mine' } })
    fireEvent.blur(body())
    await screen.findByRole('alert')
    state.queries['notes:get'] = null
    rerender(<NotesPage noteId="n1" />)
    expect(screen.getByLabelText('Your text that was not saved')).toHaveValue(
      'mine',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Discard text' }))
    expect(screen.queryByLabelText('Your text that was not saved')).toBeNull()
  })

  test('an emptied field of a note somebody deleted can be discarded', async () => {
    state.fail.add('notes:update')
    const { rerender } = renderInGroup(<NotesPage noteId="n1" />)
    fireEvent.change(body(), { target: { value: '' } })
    fireEvent.blur(body())
    await screen.findByRole('alert')
    state.queries['notes:get'] = null
    rerender(<NotesPage noteId="n1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Discard text' }))
    expect(screen.queryByRole('button', { name: 'Discard text' })).toBeNull()
  })

  test('another Member’s change shows, but not over unsaved text', () => {
    const { rerender } = renderInGroup(<NotesPage noteId="n1" />)
    state.queries['notes:get'] = { ...WIFI, body: 'theirs' }
    rerender(<NotesPage noteId="n1" />)
    expect(body()).toHaveValue('theirs')
    fireEvent.change(body(), { target: { value: 'mine' } })
    state.queries['notes:get'] = { ...WIFI, body: 'theirs again' }
    rerender(<NotesPage noteId="n1" />)
    expect(body()).toHaveValue('mine')
  })

  describe('saved by another Member meanwhile (APP-994)', () => {
    const THEIRS = {
      title: 'Wifi',
      body: 'theirs',
      updatedAt: WIFI.updatedAt + 5,
      updatedByName: 'Sam',
    }
    /** Types over the note, and the server answers with Sam's newer version. */
    async function meetConflict(theirs: typeof THEIRS = THEIRS) {
      state.answers['notes:update'] = ({ baseUpdatedAt }) =>
        baseUpdatedAt === WIFI.updatedAt
          ? { status: 'conflict', note: theirs }
          : { status: 'saved', updatedAt: THEIRS.updatedAt + 1 }
      const view = renderInGroup(<NotesPage noteId="n1" />)
      fireEvent.change(body(), { target: { value: 'mine' } })
      fireEvent.blur(body())
      const conflict = await screen.findByTestId('note-conflict')
      // The query now has their version; the field keeps the typed text.
      state.queries['notes:get'] = { ...WIFI, ...theirs }
      view.rerender(<NotesPage noteId="n1" />)
      return within(conflict)
    }

    test('shows both versions, says nothing was overwritten, and sends nothing more', async () => {
      const conflict = await meetConflict()
      expect(
        conflict.getByText(
          'Sam changed it while you were writing. Nothing was overwritten.',
        ),
      ).toBeInTheDocument()
      expect(screen.getByTestId('note-conflict-theirs')).toHaveTextContent(
        'Their versionWifitheirs',
      )
      expect(screen.getByTestId('note-conflict-mine')).toHaveTextContent(
        'Your versionWifimine',
      )
      expect(screen.getByTestId('note-status')).toHaveTextContent('Not saved')
      expect(body()).toHaveValue('mine')
      fireEvent.change(body(), { target: { value: 'mine too' } })
      fireEvent.blur(body())
      await new Promise((resolve) => setTimeout(resolve, IDLE + 50))
      expect(callsOf('notes:update')).toHaveLength(1)
    })

    // APP-996: the same person, on their phone or in another tab.
    test('their own save from another device says so', async () => {
      const conflict = await meetConflict({
        ...THEIRS,
        updatedByName: 'Eric',
        updatedByMe: true,
      } as typeof THEIRS)
      expect(
        conflict.getByText(
          'You changed it on another device while you were writing here. Nothing was overwritten.',
        ),
      ).toBeInTheDocument()
    })

    test('the list row says the text is not saved, after the note is closed', async () => {
      await meetConflict()
      // On lg+ a closed note's panel goes; its row stays.
      const view = renderInGroup(<NotesPage />)
      expect(
        within(view.container).getByText('Not saved · Wifi body'),
      ).toBeInTheDocument()
    })

    test('Keep mine saves the text over their version', async () => {
      const conflict = await meetConflict()
      fireEvent.click(conflict.getByRole('button', { name: 'Keep mine' }))
      await waitFor(() =>
        expect(screen.queryByTestId('note-conflict')).toBeNull(),
      )
      expect(callsOf('notes:update').at(-1)).toEqual({
        noteId: 'n1',
        groupSlug: 'jansen-household',
        body: 'mine',
        baseUpdatedAt: THEIRS.updatedAt,
        checkOwnEdits: true,
      })
      expect(screen.getByTestId('note-status')).toHaveTextContent('Saved')
    })

    test('Keep theirs drops the text and shows their version', async () => {
      const conflict = await meetConflict()
      fireEvent.click(conflict.getByRole('button', { name: 'Keep theirs' }))
      expect(screen.queryByTestId('note-conflict')).toBeNull()
      expect(body()).toHaveValue('theirs')
      expect(callsOf('notes:update')).toHaveLength(1)
    })

    test('Copy mine to a new note makes it and opens it, leaving theirs', async () => {
      const conflict = await meetConflict()
      fireEvent.click(
        conflict.getByRole('button', { name: 'Copy mine to a new note' }),
      )
      await waitFor(() =>
        expect(state.navigated).toEqual([
          expect.objectContaining({ search: { note: 'new-id' } }),
        ]),
      )
      expect(callsOf('notes:create')).toEqual([
        expect.objectContaining({
          groupSlug: 'jansen-household',
          title: 'Wifi',
          body: 'mine',
        }),
      ])
      expect(body()).toHaveValue('theirs')
      expect(callsOf('notes:update')).toHaveLength(1)
    })

    test('a failed copy is said, and the text stays', async () => {
      const conflict = await meetConflict()
      state.fail.add('notes:create')
      fireEvent.click(
        conflict.getByRole('button', { name: 'Copy mine to a new note' }),
      )
      expect(
        await conflict.findByText(
          'Your version could not be copied. It is still here. nope',
        ),
      ).toBeInTheDocument()
      expect(body()).toHaveValue('mine')
      expect(state.navigated).toEqual([])
    })
  })

  test('delete asks nothing, closes, and says so with an Undo (APP-346)', async () => {
    renderInGroup(<NotesPage noteId="n3" />)
    const editor = within(screen.getByTestId('note-editor'))
    fireEvent.click(editor.getByRole('button', { name: 'Actions for Gifts' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete note' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(state.navigated).toHaveLength(1))
    expect(callsOf('notes:remove')).toEqual([
      { noteId: 'n3', groupSlug: 'jansen-household' },
    ])
    const bar = screen.getByText('“Gifts” deleted').closest('[role="status"]')
    if (!(bar instanceof HTMLElement)) throw new Error('no bar')
    fireEvent.click(within(bar).getByRole('button', { name: 'Undo' }))
    expect(callsOf('notes:restore')).toEqual([
      { noteId: 'n3', groupSlug: 'jansen-household' },
    ])
  })

  test("its own page's delete hands the Undo to the list", async () => {
    const page = renderInGroup(<NotePage noteId="n3" />)
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Gifts' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete note' }))
    await waitFor(() => expect(state.navigated).toHaveLength(1))
    page.unmount()
    renderInGroup(<NotesPage />)
    expect(screen.getByText('“Gifts” deleted')).toBeVisible()
  })

  test('its own page has the way back and one h1', () => {
    renderInGroup(<NotePage noteId="n1" />)
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(body()).toHaveValue('Wifi body\nsecond')
  })
})

describe('Recently deleted (APP-346)', () => {
  const day = 24 * 60 * 60 * 1000
  const deletedNote = (id: string, title: string, more: object = {}) => ({
    _id: id,
    title,
    deletedAt: Date.now() - day,
    deletedByName: 'Nora',
    deletedByMe: false,
    ...more,
  })
  beforeEach(() => {
    state.queries['notes:listDeleted'] = {
      more: false,
      notes: [
        deletedNote('d1', 'Old groceries', { deletedByMe: true }),
        deletedNote('d2', 'Garden ideas', { deletedAt: Date.now() - 28 * day }),
      ],
    }
  })

  test('a row under the list leads there, with how many', () => {
    renderInGroup(<NotesPage />)
    const link = screen.getByRole('link', { name: /Recently deleted/ })
    expect(link).toHaveAttribute('href', '/notes?deleted=true')
    expect(link.closest('li')).toHaveTextContent('2 notes · kept 30 days')
  })

  test('no row while nothing is deleted', () => {
    state.queries['notes:listDeleted'] = { more: false, notes: [] }
    renderInGroup(<NotesPage />)
    expect(screen.queryByRole('link', { name: /Recently deleted/ })).toBeNull()
  })

  test('lists who deleted each and the days left, and restores', async () => {
    renderInGroup(<NotesPage deleted />)
    const list = within(screen.getByRole('list', { name: 'Recently deleted' }))
    expect(list.getByText('Deleted by you · 29 days left')).toBeVisible()
    expect(list.getByText('Deleted by Nora · 2 days left')).toBeVisible()
    fireEvent.click(
      list.getByRole('button', { name: 'Restore: Old groceries' }),
    )
    await waitFor(() =>
      expect(callsOf('notes:restore')).toEqual([
        { noteId: 'd1', groupSlug: 'jansen-household' },
      ]),
    )
    expect(await screen.findByText('“Old groceries” restored')).toBeVisible()
  })

  test('deletes one for good, and empties all, each after asking', async () => {
    renderInGroup(<NotesPage deleted />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete for good: Garden ideas' }),
    )
    const dialog = screen.getByRole('dialog', {
      name: 'Delete “Garden ideas” for good?',
    })
    expect(callsOf('notes:deleteForGood')).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }))
    await waitFor(() =>
      expect(callsOf('notes:deleteForGood')).toEqual([
        { noteId: 'd2', groupSlug: 'jansen-household' },
      ]),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Empty Recently deleted' }))
    const empty = screen.getByRole('dialog', { name: 'Empty Recently deleted?' })
    expect(empty).toHaveTextContent('All 2 notes are deleted for good.')
    fireEvent.click(
      within(empty).getByRole('button', { name: 'Empty Recently deleted' }),
    )
    await waitFor(() =>
      expect(callsOf('notes:emptyDeleted')).toEqual([
        { groupSlug: 'jansen-household' },
      ]),
    )
  })
})

describe('a new note', () => {
  test('is made empty, once, and opened', async () => {
    renderInGroup(<NotesPage />)
    const add = screen.getByRole('button', { name: 'New note' })
    fireEvent.click(add)
    fireEvent.click(add)
    await waitFor(() =>
      expect(state.navigated).toEqual([
        expect.objectContaining({ to: '/notes', search: { note: 'new-id' } }),
      ]),
    )
    expect(callsOf('notes:create')).toEqual([
      expect.objectContaining({ title: '', body: '' }),
    ])
  })

  test('a failed create is said, and a retry sends the same key', async () => {
    state.fail.add('notes:create')
    renderInGroup(<NotesPage />)
    const add = screen.getByRole('button', { name: 'New note' })
    fireEvent.click(add)
    await screen.findByRole('alert')
    state.fail.clear()
    fireEvent.click(add)
    await waitFor(() => expect(state.navigated).toHaveLength(1))
    const [first, second] = callsOf('notes:create')
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey)
  })

  test('opens at its title', async () => {
    state.queries['notes:get'] = note('n4', '', { body: '' })
    const { rerender } = renderInGroup(<NotesPage />)
    rerender(<NotesPage noteId="n4" />)
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus(),
    )
  })

  test('starts from Add', async () => {
    const started = vi.fn()
    renderInGroup(<NotesPage startCreating onCreateStarted={started} />)
    await waitFor(() => expect(callsOf('notes:create')).toHaveLength(1))
    expect(started).toHaveBeenCalled()
  })
})

test('noteWhen reads the day in the Group’s zone', () => {
  const now = Date.now()
  expect(noteWhen(now, 'en', 'Today', 'Europe/Amsterdam')).toMatch(/^Today /)
  expect(noteWhen(Date.UTC(2026, 0, 1, 23, 30), 'nl', 'Vandaag', 'Europe/Amsterdam')).toBe('2 jan')
  expect(noteWhen(now, 'en', 'Today', 'No/Zone')).toMatch(/^Today /)
})
