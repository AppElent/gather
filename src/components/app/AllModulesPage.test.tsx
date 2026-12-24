import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { AllModulesPage } from './AllModulesPage'
import { renderInGroup } from './testing'

/**
 * The All page's pins move one place at a time, and a screen reader hears
 * where each one went (APP-572): the arrow keeps focus, so nothing else
 * would tell it.
 */

const pins = vi.hoisted(() => ({
  value: undefined as string[] | undefined,
  saves: [] as unknown[],
  /** What the next save answers; a resolved promise unless a test says. */
  answer: () => Promise.resolve() as Promise<unknown>,
}))

vi.mock('convex/react', () => ({
  useQuery: () => pins.value,
  useMutation: () => (args: unknown) => {
    pins.saves.push(args)
    return pins.answer()
  },
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: { users: { myPins: 'users:myPins', setPins: 'users:setPins' } },
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => (
    <a {...rest}>{children}</a>
  ),
}))

beforeEach(() => {
  pins.value = ['recipes', 'tasks', 'notes']
  pins.saves = []
  pins.answer = () => Promise.resolve()
})

const status = () => screen.getByRole('status')
/** The arrows only show in Reorder mode. */
const reorder = (name = 'Reorder') =>
  fireEvent.click(screen.getByRole('button', { name }))

describe('AllModulesPage', () => {
  test('saves the new order and says where the pin went', () => {
    renderInGroup(<AllModulesPage />)
    expect(status()).toHaveTextContent('')
    reorder()

    fireEvent.click(screen.getByRole('button', { name: 'Move Tasks down' }))

    expect(pins.saves).toEqual([
      {
        groupSlug: 'jansen-household',
        moduleIds: ['recipes', 'notes', 'tasks'],
      },
    ])
    expect(status()).toHaveTextContent('Tasks moved to position 3 of 3')
  })

  test('says it in Dutch', () => {
    renderInGroup(<AllModulesPage />, { locale: 'nl' })
    reorder('Volgorde wijzigen')
    fireEvent.click(screen.getByRole('button', { name: 'Notities omhoog' }))
    expect(status()).toHaveTextContent('Notities verplaatst naar positie 2 van 3')
  })

  test('keeps focus on the other arrow once a pin reaches the top', () => {
    const { rerender } = renderInGroup(<AllModulesPage />)
    reorder()
    const up = screen.getByRole('button', { name: 'Move Tasks up' })
    up.focus()
    fireEvent.click(up)

    // Convex answers with the saved order a moment later.
    pins.value = ['tasks', 'recipes', 'notes']
    act(() => rerender(<AllModulesPage />))

    expect(screen.getByRole('button', { name: 'Move Tasks up' })).toBeDisabled()
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Move Tasks down' }),
    )
  })

  test('a pin or unpin clears the last move from the status line', async () => {
    renderInGroup(<AllModulesPage />)
    reorder()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move Tasks down' }))
    })
    fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
    expect(status()).toHaveTextContent('')
  })

  test('focus follows an unpin to the pin that took its place', async () => {
    const { rerender } = renderInGroup(<AllModulesPage />)
    const unpin = async (name: string, left: string[]) => {
      const button = screen.getAllByRole('button', {
        name: `Actions for ${name}`,
      })[0]
      fireEvent.click(button)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin' }))
      pins.value = left
      await act(async () => rerender(<AllModulesPage />))
    }
    const menus = (name: string) =>
      screen.getAllByRole('button', { name: `Actions for ${name}` })

    await unpin('Recipes', ['tasks', 'notes'])
    expect(menus('Tasks')[0]).toHaveFocus()
    await unpin('Notes', ['tasks'])
    expect(menus('Tasks')[0]).toHaveFocus()
    // With no pin left, focus goes to the Module's Pin button in its group.
    await unpin('Tasks', [])
    expect(screen.queryByRole('button', { name: 'Actions for Tasks' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pin Tasks' })).toHaveFocus()
  })

  test('the arrows wait for Reorder, and Done puts them away', () => {
    renderInGroup(<AllModulesPage />)
    expect(screen.queryByRole('button', { name: 'Move Tasks down' })).toBeNull()
    reorder()
    expect(
      screen.getByRole('button', { name: 'Move Tasks down' }),
    ).toBeInTheDocument()
    reorder('Done')
    expect(screen.queryByRole('button', { name: 'Move Tasks down' })).toBeNull()
  })

  test('Reorder mode ends when only one pin is left', () => {
    const { rerender } = renderInGroup(<AllModulesPage />)
    reorder()
    pins.value = ['recipes']
    act(() => rerender(<AllModulesPage />))
    expect(screen.queryByRole('button', { name: 'Move Recipes up' })).toBeNull()

    pins.value = ['recipes', 'tasks']
    act(() => rerender(<AllModulesPage />))
    expect(screen.getByRole('button', { name: 'Reorder' })).toBeInTheDocument()
  })

  test('shows each Module once: pinned ones only under Your pins (APP-1262)', () => {
    renderInGroup(<AllModulesPage />)
    // Each pin has its menu once, and no Pin button below.
    expect(screen.getAllByRole('button', { name: 'Actions for Recipes' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Pin Recipes' })).toBeNull()
    expect(screen.getAllByText('Recipes')).toHaveLength(1)
    // Modules the web leaves to the phone are not listed at all.
    expect(screen.queryByText('Recurring costs')).toBeNull()
    expect(screen.queryByText('Savings goals')).toBeNull()
  })

  test("an unpinned Module's Pin button pins it", () => {
    renderInGroup(<AllModulesPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
    expect(pins.saves).toEqual([
      {
        groupSlug: 'jansen-household',
        moduleIds: ['recipes', 'tasks', 'notes', 'groceries'],
      },
    ])
  })

  test('focus follows a pin to its new row under Your pins', async () => {
    const { rerender } = renderInGroup(<AllModulesPage />)
    const pin = screen.getByRole('button', { name: 'Pin Groceries' })
    pin.focus()
    fireEvent.click(pin)

    // Convex answers with the new pins, and the Pin button's row goes.
    pins.value = ['recipes', 'tasks', 'notes', 'groceries']
    await act(async () => rerender(<AllModulesPage />))

    expect(screen.queryByRole('button', { name: 'Pin Groceries' })).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Actions for Groceries' }),
    ).toHaveFocus()
  })

  test('a second Pin waits for the first to be saved, so neither is lost', async () => {
    let land = () => {}
    pins.answer = () =>
      new Promise<void>((resolve) => {
        land = resolve
      })
    const { rerender } = renderInGroup(<AllModulesPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pin Calendar' }))
    expect(pins.saves).toHaveLength(1)

    pins.value = ['recipes', 'tasks', 'notes', 'groceries']
    await act(async () => {
      land()
      rerender(<AllModulesPage />)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Pin Calendar' }))
    expect(pins.saves.at(-1)).toEqual({
      groupSlug: 'jansen-household',
      moduleIds: ['recipes', 'tasks', 'notes', 'groceries', 'calendar'],
    })
  })

  test.each([
    ['a move waits for a pin', ['pin', 'move']],
    ['a pin waits for a move', ['move', 'pin']],
  ])('%s, so neither is lost', async (_, order) => {
    let land = () => {}
    pins.answer = () =>
      new Promise<void>((resolve) => {
        land = resolve
      })
    renderInGroup(<AllModulesPage />)
    const click = (what: string) => {
      if (what === 'pin') {
        fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
        return
      }
      // Pinning leaves Reorder mode, so open it again to reach the arrows.
      if (!screen.queryByRole('button', { name: 'Move Tasks down' })) reorder()
      fireEvent.click(screen.getByRole('button', { name: 'Move Tasks down' }))
    }
    click(order[0])
    click(order[1])
    expect(pins.saves).toHaveLength(1)
    await act(async () => land())
  })

  test('Unpin looks disabled while a pin saves, and does nothing (APP-2119)', async () => {
    let land = () => {}
    pins.answer = () =>
      new Promise<void>((resolve) => {
        land = resolve
      })
    renderInGroup(<AllModulesPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Actions for Tasks' })[0],
    )
    const unpin = screen.getByRole('menuitem', { name: 'Unpin' })
    expect(unpin).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(unpin)
    expect(pins.saves).toHaveLength(1)
    // The menu stays open on the faded action.
    expect(screen.getByRole('menuitem', { name: 'Unpin' })).toBeInTheDocument()
    await act(async () => land())
    expect(screen.getByRole('menuitem', { name: 'Unpin' })).not.toHaveAttribute(
      'aria-disabled',
    )
  })

  test('pinning in Reorder mode leaves it, and focus goes to the new pin', async () => {
    const { rerender } = renderInGroup(<AllModulesPage />)
    reorder()
    const pin = screen.getByRole('button', { name: 'Pin Groceries' })
    pin.focus()
    fireEvent.click(pin)
    pins.value = ['recipes', 'tasks', 'notes', 'groceries']
    await act(async () => rerender(<AllModulesPage />))
    expect(
      screen.getByRole('button', { name: 'Actions for Groceries' }),
    ).toHaveFocus()
  })

  test('a failed change says so until the next one is saved', async () => {
    pins.answer = () => Promise.reject(new Error('offline'))
    renderInGroup(<AllModulesPage />)
    reorder()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move Tasks down' }))
    })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(status()).toHaveTextContent('')

    pins.answer = () => Promise.resolve()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move Tasks down' }))
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('says so when a pin cannot be saved', async () => {
    pins.answer = () => Promise.reject(new Error('offline'))
    renderInGroup(<AllModulesPage />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pin Groceries' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not save your pins. Try again.',
    )
  })

  test('no row menu or Pin button until the pins have loaded', () => {
    pins.value = undefined
    renderInGroup(<AllModulesPage />)
    expect(screen.queryByRole('button', { name: /^Actions for / })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Pin / })).toBeNull()
  })
})
