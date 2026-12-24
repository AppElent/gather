import { describe, expect, it } from 'vitest'
import { editableRotation, turnsValue } from './turns'

const people = new Map([
  ['anna', { name: 'Anna' }],
  ['ben', { name: 'Ben' }],
  ['carla', { name: 'Carla' }],
])
const words = { off: 'Off', next: 'Next: {name}' }

describe('turnsValue', () => {
  it('names who comes after whoever has the turn', () => {
    expect(
      turnsValue({ rotation: ['anna', 'ben', 'carla'], assigneeId: 'ben' }, people, words),
    ).toBe('Next: Carla')
    expect(
      turnsValue({ rotation: ['anna', 'ben', 'carla'], assigneeId: 'carla' }, people, words),
    ).toBe('Next: Anna')
  })

  it('names the first of the rotation when the chore sits with someone else', () => {
    expect(
      turnsValue({ rotation: ['anna', 'ben'], assigneeId: 'carla' }, people, words),
    ).toBe('Next: Anna')
  })

  it('says Off without turns, or with nobody left in them', () => {
    expect(turnsValue({}, people, words)).toBe('Off')
    expect(turnsValue({ rotation: ['zed'] }, people, words)).toBe('Off')
  })

  it('names the one Member of a rotation of one', () => {
    expect(
      turnsValue({ rotation: ['anna'], assigneeId: 'anna' }, people, words),
    ).toBe('Next: Anna')
  })
})

describe('editableRotation', () => {
  it('leaves out a Member who left, keeping the order of the rest', () => {
    expect(
      editableRotation(['anna', 'ben', 'carla'], [{ id: 'carla' }, { id: 'anna' }]),
    ).toEqual(['anna', 'carla'])
  })

  it('keeps the saved order while the Members are still loading', () => {
    expect(editableRotation(['anna', 'ben'], [])).toEqual(['anna', 'ben'])
  })
})
