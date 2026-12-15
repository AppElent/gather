import { energyAmountValues } from '@gather/core/energy-present'
import { en } from '@gather/core/messages'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { renderInGroup } from '../app/testing'
import { ChartHead, ChartSlider } from './energyChartSlider'

/**
 * The web side of the chart callout (APP-1314): hover, tap and keyboard focus
 * show the same words, and everything that must close it does.
 */

const DAYS = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']
const words = en.energy
const values = energyAmountValues(
  { slot: 'day', days: DAYS, today: '2026-11-03' },
  [100, 250, 136, null],
  'euro',
  words,
  'en',
)

function Chart({ id }: { id: string }) {
  return (
    <section data-testid={`${id}-card`}>
      <ChartHead title={`Head ${id}`}>
        <ChartSlider
          testId={id}
          values={values}
          label={`Costs ${id}`}
          gap={2}
          lineEnd={() => 20}
        >
          {() => <span>bars</span>}
        </ChartSlider>
      </ChartHead>
    </section>
  )
}

const column = (id: string, index: number) =>
  screen.getByTestId(id).querySelector(`[data-column="${index}"]`) as HTMLElement
const callout = (id = 'a') => screen.queryByTestId(`${id}-callout`)

/** A finger down and up, as the browser reports it. */
function tap(element: HTMLElement) {
  fireEvent.pointerEnter(element, { pointerType: 'touch' })
  fireEvent.pointerDown(element, { pointerType: 'touch' })
  fireEvent.pointerUp(element, { pointerType: 'touch' })
  fireEvent.click(element)
}

describe('ChartSlider', () => {
  test('hover shows the value and the day, and leaving hides it', () => {
    renderInGroup(<Chart id="a" />)
    expect(callout()).not.toBeInTheDocument()
    fireEvent.pointerEnter(column('a', 1), { pointerType: 'mouse' })
    expect(callout()).toHaveTextContent('€2.50')
    expect(callout()).toHaveTextContent('November 2')
    // The label covers the header, which makes room.
    expect(
      screen.getByRole('heading', { name: 'Head a' }).parentElement,
    ).toHaveClass('opacity-0')
    fireEvent.pointerLeave(screen.getByTestId('a'))
    expect(callout()).not.toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Head a' }).parentElement,
    ).not.toHaveClass('opacity-0')
  })

  test('a tap pins the bar; a second tap and a tap beside the chart let go', () => {
    renderInGroup(
      <>
        <Chart id="a" />
        <p>Beside</p>
      </>,
    )
    tap(column('a', 0))
    expect(callout()).toHaveTextContent('€1.00')
    fireEvent.pointerLeave(screen.getByTestId('a'))
    expect(callout()).toBeInTheDocument()
    tap(column('a', 0))
    expect(callout()).not.toBeInTheDocument()
    tap(column('a', 1))
    // A scroll ends in a cancel, not in an up: the label stays.
    fireEvent.pointerDown(screen.getByText('Beside'))
    fireEvent.pointerCancel(screen.getByText('Beside'))
    expect(callout()).toBeInTheDocument()
    tap(screen.getByText('Beside'))
    expect(callout()).not.toBeInTheDocument()
  })

  test('one bar per page: another chart takes it over', () => {
    renderInGroup(
      <>
        <Chart id="a" />
        <Chart id="b" />
      </>,
    )
    tap(column('a', 0))
    tap(column('b', 1))
    expect(callout('a')).not.toBeInTheDocument()
    expect(callout('b')).toHaveTextContent('€2.50')
  })

  test('the keyboard says the same words, and focus moving on closes it', () => {
    renderInGroup(
      <>
        <Chart id="a" />
        <button type="button">Next</button>
      </>,
    )
    const chart = within(screen.getByTestId('a-card')).getByRole('slider', {
      name: 'Costs a',
    })
    act(() => chart.focus())
    // Focus lands on today.
    expect(chart).toHaveAttribute('aria-valuenow', '2')
    expect(chart).toHaveAttribute('aria-valuetext', values.at(2)?.spoken)
    expect(callout()).toHaveTextContent('€1.36')
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(callout()).toHaveTextContent('€2.50')
    fireEvent.keyDown(chart, { key: 'End' })
    expect(callout()).toHaveTextContent('Not known yet')
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(callout()).not.toBeInTheDocument()
    fireEvent.keyDown(chart, { key: 'ArrowRight' })
    expect(callout()).toBeInTheDocument()
    act(() => screen.getByRole('button', { name: 'Next' }).focus())
    expect(callout()).not.toBeInTheDocument()
  })
})
