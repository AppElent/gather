import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { EnergyAddressSection } from './EnergyAddress'

/**
 * The address on Sources (APP-579): any Member renames it or changes its
 * House; an admin removes it after a confirmation that lists what goes.
 */

const state = vi.hoisted(() => ({
  address: null as unknown,
  removal: undefined as unknown,
  removalArgs: undefined as unknown,
  calls: [] as { name: string; args: unknown }[],
}))

vi.mock('convex/react', () => ({
  useQuery: (name: string, args: unknown) => {
    if (name === 'energy:address') return state.address
    if (name === 'energy:removal') {
      state.removalArgs = args
      return args === 'skip' ? undefined : state.removal
    }
    return [{ _id: 'house1', name: 'Kerkstraat 12' }]
  },
  useMutation: (name: string) => async (args: unknown) => {
    state.calls.push({ name, args })
  },
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    energy: {
      address: 'energy:address',
      removal: 'energy:removal',
      updateSite: 'energy:updateSite',
      removeSite: 'energy:removeSite',
    },
    houses: { list: 'houses:list' },
  },
}))

const ADDRESS = { _id: 'site1', name: 'Thuis', canRemove: true }
const REMOVAL = {
  name: 'Thuis',
  sources: ['Home Assistant', 'Meterstanden'],
  channels: 7,
  hours: { count: 41_280, more: false },
  readings: { count: 96, more: false },
  contracts: 3,
  priceFeed: true,
  solar: 1,
  batteries: 1,
}

function open() {
  renderInGroup(
    <EnergyAddressSection groupSlug="home" groupName="Familie Jansen" />,
    { locale: 'nl' },
  )
  fireEvent.click(screen.getByRole('button', { name: /Thuis/ }))
  return screen.getByRole('dialog', { name: 'Adres' })
}

beforeEach(() => {
  state.address = ADDRESS
  state.removal = REMOVAL
  state.calls = []
})

describe('EnergyAddressSection', () => {
  test('is not there while the Group has no address', () => {
    state.address = null
    renderInGroup(<EnergyAddressSection groupSlug="home" groupName="Home" />)
    expect(screen.queryByText('Address')).not.toBeInTheDocument()
  })

  test('renames the address and links a House', async () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Naam'), {
      target: { value: '  Vakantiehuis ' },
    })
    fireEvent.change(within(dialog).getByLabelText('Huis'), {
      target: { value: 'house1' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bewaar' }))
    await waitFor(() =>
      expect(state.calls).toEqual([
        {
          name: 'energy:updateSite',
          args: {
            groupSlug: 'home',
            siteId: 'site1',
            name: 'Vakantiehuis',
            houseId: 'house1',
          },
        },
      ]),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('says why an empty name is not saved, saving nothing', () => {
    const dialog = open()
    fireEvent.change(within(dialog).getByLabelText('Naam'), {
      target: { value: ' ' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bewaar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Geef het adres een naam.',
    )
    expect(state.calls).toEqual([])
  })

  test('a Member who is not an admin cannot remove it, and is told why', () => {
    state.address = { ...ADDRESS, canRemove: false }
    const dialog = open()
    expect(
      within(dialog).queryByRole('button', { name: 'Adres verwijderen' }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByText(/Alleen beheerders/)).toBeInTheDocument()
    // Nor does it ask the server what would go.
    expect(state.removalArgs).toBe('skip')
  })

  test('an admin removes it after a confirmation that lists what goes', async () => {
    const dialog = open()
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Adres verwijderen' }),
    )
    const confirm = screen.getByRole('dialog', { name: 'Thuis verwijderen?' })
    expect(confirm).toHaveTextContent(
      'Dit wist voor iedereen in Familie Jansen alle energiedata van dit adres.',
    )
    const items = within(confirm)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
    expect(items).toEqual([
      '2 bronnen (Home Assistant, Meterstanden)',
      '7 kanalen met 41.280 uurwaarden en 96 meterstanden',
      '3 contracten en de prijsbron',
      'Zonnepanelen en batterij',
    ])
    expect(state.calls).toEqual([])
    fireEvent.click(
      within(confirm).getByRole('button', { name: 'Verwijder Thuis en de data' }),
    )
    await waitFor(() =>
      expect(state.calls).toEqual([
        {
          name: 'energy:removeSite',
          args: { groupSlug: 'home', siteId: 'site1' },
        },
      ]),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
  })
})
