import { describe, expect, it } from 'vitest'
import {
  isChoresList,
  nextTurn,
  normalizeRotation,
  ROTATION_LIMIT,
  rotationOrder,
} from './chores'

const everyone = () => true

describe('nextTurn', () => {
  const rotation = ['anna', 'ben', 'carla']

  it('passes the turn to the next Member after the one who did it', () => {
    expect(
      nextTurn(rotation, { completedBy: 'anna', assigneeId: 'anna' }, everyone),
    ).toBe('ben')
    expect(
      nextTurn(rotation, { completedBy: 'carla', assigneeId: 'carla' }, everyone),
    ).toBe('anna')
  })

  it('passes on from the stand-in, not from whose turn it was', () => {
    expect(
      nextTurn(rotation, { completedBy: 'ben', assigneeId: 'anna' }, everyone),
    ).toBe('carla')
  })

  it('passes on from the assignee when someone outside the rotation did it', () => {
    expect(
      nextTurn(rotation, { completedBy: 'dirk', assigneeId: 'ben' }, everyone),
    ).toBe('carla')
  })

  it('starts at the first Member when neither is in the rotation', () => {
    expect(nextTurn(rotation, { completedBy: 'dirk' }, everyone)).toBe('anna')
  })

  it('skips Members who left the Group', () => {
    const member = (id: string) => id !== 'ben'
    expect(
      nextTurn(rotation, { completedBy: 'anna', assigneeId: 'anna' }, member),
    ).toBe('carla')
  })

  it('gives it back to the only Member left', () => {
    const member = (id: string) => id === 'anna'
    expect(
      nextTurn(rotation, { completedBy: 'anna', assigneeId: 'anna' }, member),
    ).toBe('anna')
  })

  it('answers nothing for an empty rotation or one with no Members left', () => {
    expect(nextTurn([], { completedBy: 'anna' }, everyone)).toBeUndefined()
    expect(
      nextTurn(rotation, { completedBy: 'anna' }, () => false),
    ).toBeUndefined()
  })
})

describe('normalizeRotation', () => {
  it('keeps each Member once, in order', () => {
    expect(normalizeRotation(['a', 'b', 'a', 'c'])).toEqual(['a', 'b', 'c'])
  })

  it('keeps at most the limit', () => {
    const many = Array.from({ length: ROTATION_LIMIT + 3 }, (_, i) => `m${i}`)
    expect(normalizeRotation(many)).toHaveLength(ROTATION_LIMIT)
  })
})

describe('rotationOrder', () => {
  it('starts with whose turn it is', () => {
    expect(rotationOrder(['a', 'b', 'c'], 'b', everyone)).toEqual([
      'b',
      'c',
      'a',
    ])
  })

  it('keeps the stored order when the assignee is not in it', () => {
    expect(rotationOrder(['a', 'b'], 'z', everyone)).toEqual(['a', 'b'])
    expect(rotationOrder(['a', 'b'], undefined, everyone)).toEqual(['a', 'b'])
  })

  it('leaves out Members who left', () => {
    expect(rotationOrder(['a', 'b', 'c'], 'c', (id) => id !== 'a')).toEqual([
      'c',
      'b',
    ])
  })
})

describe('isChoresList', () => {
  it('is a list of kind chores', () => {
    expect(isChoresList({ kind: 'chores' })).toBe(true)
    expect(isChoresList({ kind: 'groceries' })).toBe(false)
    expect(isChoresList({})).toBe(false)
  })
})
