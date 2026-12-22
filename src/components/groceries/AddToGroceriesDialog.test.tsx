import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { AddToGroceriesDialog } from './AddToGroceriesDialog'

/**
 * A week whose every row is already on the list (APP-2020): the button has
 * nothing to add, yet closing still tells the list which meals want those
 * items, so taking an earlier week's meal off leaves what this week needs.
 */

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  add: vi.fn(),
}))

vi.mock('convex/react', () => ({
  useQuery: (name: string) => {
    if (name === 'taskLists:list')
      return [
        { _id: 'l1', name: 'AH', grocery: true, provider: 'local', writable: true, order: 0 },
      ]
    if (name === 'tasks:listByList') return state.tasks
    if (name === 'groceryStaples:list') return { staples: [] }
    return undefined
  },
  useMutation: () => state.add,
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    taskLists: { list: 'taskLists:list' },
    tasks: { listByList: 'tasks:listByList' },
    groceryStaples: { list: 'groceryStaples:list' },
    groceryLines: { add: 'groceryLines:add' },
  },
}))

vi.mock('./useRecipeLines', () => ({
  useAisleOf: () => () => null,
  useRecipeLines: () => ({ lines: [], aiCount: null, readingAsText: false }),
}))

const SHARE = { mealId: 'thu', label: 'Curry · Thu', dish: 'recipe:curry' }

const oil = {
  key: 'oil',
  text: 'olijfolie',
  read: { kind: 'read' as const, via: 'local' as const, name: 'Olijfolie' },
  detail: 'Curry · Thu',
  topUp: true,
  meals: [SHARE],
}

function open() {
  const onClose = vi.fn()
  renderInGroup(
    <AddToGroceriesDialog
      source={{ title: 'Week menu', subtitle: '' }}
      lines={[oil]}
      aiCount={null}
      onClose={onClose}
    />,
  )
  return onClose
}

beforeEach(() => {
  state.add.mockReset()
  state.add.mockResolvedValue({ added: 0, merged: 0, covered: 1 })
  // An earlier week's olive oil.
  state.tasks = [
    {
      _id: 't1',
      title: 'Olijfolie',
      done: false,
      mealShares: [{ mealId: 'wed', label: 'Pasta · Wed' }],
    },
  ]
})

describe('closing a sheet with nothing to add (APP-2020)', () => {
  test('records the covered rows’ meals, once', async () => {
    const onClose = open()
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    await waitFor(() => expect(state.add).toHaveBeenCalledOnce())
    expect(state.add).toHaveBeenCalledWith({
      groupSlug: expect.any(String),
      listId: 'l1',
      source: 'Week menu',
      sharesOnly: true,
      lines: [
        {
          title: 'Olijfolie',
          topUp: true,
          source: 'Curry · Thu',
          meals: [SHARE],
        },
      ],
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  test('sends nothing when the row is not on the list yet', () => {
    state.tasks = []
    const onClose = open()
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))
    expect(state.add).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })
})
