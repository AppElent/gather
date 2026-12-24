import { act, render } from '@testing-library/react'
import { type ReactNode, useState } from 'react'
import { describe, expect, test, vi } from 'vitest'
import { TEST_GROUP } from '../app/testing'
import { CurrentGroupContext, type ShellGroup } from '../app/useCurrentGroup'
import { useLinkedGroup } from './useLinkedGroup'

vi.mock('convex/react', () => ({ useQuery: () => undefined }))

/**
 * A Member of two Groups who follows the phone's "Manage members on the web"
 * lands on the phone's Group, whichever one the web last had (APP-2119).
 */
const other = { ...TEST_GROUP, _id: 'g-other', name: 'Club', slug: 'club' } as ShellGroup

function Harness({
  requested,
  groups,
  onClear,
  children,
}: {
  requested: string | undefined
  groups: ShellGroup[] | undefined
  onClear: () => void
  children: (switching: boolean) => ReactNode
}) {
  const [current, setCurrent] = useState<ShellGroup | null>(TEST_GROUP)
  return (
    <CurrentGroupContext
      value={{
        current,
        groups,
        setCurrentGroup: (id) =>
          setCurrent(groups?.find((group) => group._id === id) ?? null),
      }}
    >
      <Probe requested={requested} onClear={onClear} children={children} />
      <output data-testid="current">{current?.name}</output>
    </CurrentGroupContext>
  )
}

function Probe({
  requested,
  onClear,
  children,
}: {
  requested: string | undefined
  onClear: () => void
  children: (switching: boolean) => ReactNode
}) {
  return <>{children(useLinkedGroup(requested, onClear))}</>
}

describe('useLinkedGroup', () => {
  test('switches to a linked Group the person is in, then clears the link', () => {
    const onClear = vi.fn()
    const seen: boolean[] = []
    const { getByTestId } = render(
      <Harness requested="g-other" groups={[TEST_GROUP, other]} onClear={onClear}>
        {(switching) => {
          seen.push(switching)
          return null
        }}
      </Harness>,
    )
    expect(getByTestId('current').textContent).toBe('Club')
    expect(seen[0]).toBe(true)
    expect(seen.at(-1)).toBe(false)
    expect(onClear).toHaveBeenCalled()
  })

  test('drops a Group the person is not in and stays on the Current Group', () => {
    const onClear = vi.fn()
    const { getByTestId } = render(
      <Harness requested="g-stranger" groups={[TEST_GROUP, other]} onClear={onClear}>
        {(switching) => (switching ? 'waiting' : null)}
      </Harness>,
    )
    expect(getByTestId('current').textContent).toBe(TEST_GROUP.name)
    expect(onClear).toHaveBeenCalled()
  })

  test('waits for the memberships before deciding', () => {
    const onClear = vi.fn()
    const { rerender, getByTestId } = render(
      <Harness requested="g-other" groups={undefined} onClear={onClear}>
        {() => null}
      </Harness>,
    )
    expect(onClear).not.toHaveBeenCalled()
    act(() =>
      rerender(
        <Harness requested="g-other" groups={[TEST_GROUP, other]} onClear={onClear}>
          {() => null}
        </Harness>,
      ),
    )
    expect(getByTestId('current').textContent).toBe('Club')
  })

  test('does nothing without a link', () => {
    const onClear = vi.fn()
    render(
      <Harness requested={undefined} groups={[TEST_GROUP, other]} onClear={onClear}>
        {() => null}
      </Harness>,
    )
    expect(onClear).not.toHaveBeenCalled()
  })
})
