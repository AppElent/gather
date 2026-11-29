import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderWithI18n } from '../../lib/i18n/testing'
import { NamePrompt } from './NamePrompt'

const clerk = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
}))
vi.mock('@clerk/react', () => ({ useUser: () => clerk }))
vi.mock('../app/useMediaQuery', () => ({ useIsDesktop: () => true }))

const update = vi.fn()
const updateMetadata = vi.fn()

function signIn(fields: Record<string, unknown> = {}) {
  clerk.user = {
    firstName: null,
    lastName: null,
    fullName: null,
    username: null,
    unsafeMetadata: {},
    update,
    updateMetadata,
    ...fields,
  }
}

beforeEach(() => {
  update.mockReset().mockResolvedValue({})
  updateMetadata.mockReset().mockResolvedValue({})
  signIn()
})

describe('NamePrompt (APP-665)', () => {
  test('asks an account with no name', () => {
    renderWithI18n(<NamePrompt />, { locale: 'nl' })
    expect(
      screen.getByRole('dialog', { name: 'Hoe mogen we je noemen?' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Opslaan' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Later' })).toBeTruthy()
  })

  test('says nothing to an account with a name, or one already asked', () => {
    signIn({ firstName: 'Noor' })
    const { unmount } = renderWithI18n(<NamePrompt />)
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()

    signIn({ unsafeMetadata: { nameAsked: true } })
    renderWithI18n(<NamePrompt />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('Save writes the name to Clerk and marks the account asked', async () => {
    renderWithI18n(<NamePrompt />)
    fireEvent.change(screen.getByLabelText('Your name'), {
      target: { value: '  Anne van der Berg ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(update).toHaveBeenCalledWith({ firstName: 'Anne van der Berg' })
    expect(updateMetadata).toHaveBeenCalledWith({
      unsafeMetadata: { nameAsked: true },
    })
  })

  test('Save with a blank name asks for one and writes nothing', () => {
    renderWithI18n(<NamePrompt />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a name, or choose Later.',
    )
    expect(update).not.toHaveBeenCalled()
    expect(updateMetadata).not.toHaveBeenCalled()
  })

  test('a failed save keeps the sheet open and says so', async () => {
    update.mockRejectedValue(new Error('offline'))
    renderWithI18n(<NamePrompt />)
    fireEvent.change(screen.getByLabelText('Your name'), {
      target: { value: 'Noor' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your name could not be saved. Try again.',
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(updateMetadata).not.toHaveBeenCalled()
  })

  test('Later closes it and marks the account asked, without a name', () => {
    renderWithI18n(<NamePrompt />)
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(updateMetadata).toHaveBeenCalledWith({
      unsafeMetadata: { nameAsked: true },
    })
  })
})
