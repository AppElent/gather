// @vitest-environment jsdom
/**
 * A note's body reads formatted, ticks while reading, and edits without
 * Markdown showing (APP-345). React Native is replaced by DOM stand-ins.
 */
import {
  act,
  forwardRef,
  type ReactNode,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState
} from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount, settle } from '../../testing/dom'
import type { Tokens } from '../../theme/tokens'
import {
  NoteBody,
  type NoteBodyPhotos,
  type NoteEditor,
  NoteFormatBar,
  useNoteEditor,
} from './NoteBody'

const state = vi.hoisted(() => ({
  opened: [] as string[],
  linked: [] as string[],
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const TextInput = forwardRef<unknown, Props>(function TextInput(props, ref) {
    const field = useRef<HTMLTextAreaElement>(null)
    const shown = useRef<HTMLDivElement>(null)
    useImperativeHandle(ref, () => ({
      focus: () => (props.onFocus as (() => void) | undefined)?.(),
      blur: () => (props.onBlur as (() => void) | undefined)?.(),
    }))
    const latest = useRef(props)
    latest.current = props
    useLayoutEffect(() => {
      const element = field.current
      if (!element) return
      const selected = () =>
        (latest.current.onSelectionChange as (e: unknown) => void)({
          nativeEvent: {
            selection: {
              start: element.selectionStart,
              end: element.selectionEnd,
            },
          },
        })
      element.addEventListener('select', selected)
      return () => element.removeEventListener('select', selected)
    }, [])
    // A caret the field is told to take is reported back, as on the phone.
    const told = props.selection as { start: number; end: number } | undefined
    useLayoutEffect(() => {
      if (told)
        (latest.current.onSelectionChange as (e: unknown) => void)({
          nativeEvent: { selection: told },
        })
    }, [told])
    // The field shows the text of its styled children, as on the phone.
    useLayoutEffect(() => {
      if (field.current && shown.current)
        field.current.value = shown.current.textContent ?? ''
    })
    return h(React.Fragment, null, h('div', { ref: shown, hidden: true }, props.children as ReactNode), h('textarea', {
      ref: field,
      'data-testid': props.testID,
      onChange: (event: { target: HTMLTextAreaElement }) =>
        (props.onChangeText as (next: string) => void)(event.target.value),
    }))
  })
  return {
    View: ({ children, testID }: Props) =>
      h('div', { 'data-testid': testID }, children),
    Text: ({ children, onPress, accessibilityRole }: Props) =>
      h(
        'span',
        {
          // A pressable run takes the tap; the line around it does not.
          onClick: onPress
            ? (event: { stopPropagation: () => void }) => {
                event.stopPropagation()
                ;(onPress as () => void)()
              }
            : undefined,
          'data-role': accessibilityRole,
        },
        children as ReactNode,
      ),
    Pressable: ({
      children,
      testID,
      onPress,
      accessibilityLabel,
      accessibilityState,
    }: Props) =>
      h(
        'button',
        {
          'data-testid': testID,
          'aria-label': accessibilityLabel,
          'aria-pressed': (accessibilityState as { selected?: boolean })
            ?.selected,
          'aria-checked': (accessibilityState as { checked?: boolean })
            ?.checked,
          onClick: onPress,
        },
        children,
      ),
    TextInput,
    ActivityIndicator: () => null,
    Linking: { openURL: async (url: string) => state.linked.push(url) },
    StyleSheet: {
      create: <T,>(styles: T) => styles,
      hairlineWidth: 1,
      absoluteFill: {},
    },
  }
})
vi.mock('expo-image', async () => {
  const React = await import('react')
  return {
    Image: ({ source }: { source: { uri: string } }) =>
      React.createElement('img', { src: source.uri }),
  }
})
vi.mock('@expo/ui/community/menu', async () => {
  const React = await import('react')
  type Action = { id: string; title: string }
  return {
    // Each action is a button, as the menu's items are on the phone.
    MenuView: ({
      actions,
      onPressAction,
      testID,
    }: {
      actions: Action[]
      onPressAction: (event: { nativeEvent: { event: string } }) => void
      testID?: string
    }) =>
      React.createElement(
        'div',
        { 'data-testid': testID },
        actions.map((action) =>
          React.createElement(
            'button',
            {
              key: action.id,
              'data-testid': `${testID}-${action.id}`,
              onClick: () => onPressAction({ nativeEvent: { event: action.id } }),
            },
            action.title,
          ),
        ),
      ),
  }
})
vi.mock('../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {} },
}))
vi.mock('../../i18n', async () => {
  const { en: t } = await import('../../i18n/messages/en')
  return { useI18n: () => ({ t, locale: 'en' }) }
})
vi.mock('../../observability/native-presentation', () => ({
  openBrowserAsync: async (url: string) => state.opened.push(url),
  showAlert: () => {},
  usePrompt: () => () => {},
}))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: {},
  TYPE: new Proxy({}, { get: () => ({}) }),
}))

const tokens = new Proxy(
  { tintOf: () => ({ wash: 'wash' }) },
  { get: (target, key) => (key in target ? target[key as 'tintOf'] : String(key)) },
) as unknown as Tokens

const changes: string[] = []
let done = 0

function Harness({
  initial,
  photos,
  onPhoto,
  onEditor,
}: {
  initial: string
  photos?: NoteBodyPhotos
  onPhoto?: (source: 'camera' | 'library') => void
  onEditor?: (editor: NoteEditor) => void
}) {
  const [body, setBody] = useState(initial)
  const editor = useNoteEditor(
    body,
    (next) => {
      changes.push(next)
      setBody(next)
    },
    () => {
      done += 1
    },
  )
  onEditor?.(editor)
  return (
    <>
      <NoteBody
        editor={editor}
        tokens={tokens}
        placeholder="Start writing…"
        photos={photos}
      />
      {editor.editing ? (
        <NoteFormatBar editor={editor} tokens={tokens} onPhoto={onPhoto} />
      ) : null}
    </>
  )
}

const NOTE = [
  'Everything for the **Texel weekend**, [tickets](https://x.nl)',
  '## Packing',
  '- [x] Rain jackets',
  '- [ ] Sunscreen',
  '1. Bikes',
  '[bad](javascript:alert)',
].join('\n')

beforeEach(() => {
  changes.length = 0
  done = 0
  state.opened.length = 0
  state.linked.length = 0
})

function field(container: HTMLElement) {
  return container.querySelector<HTMLTextAreaElement>(
    '[data-testid="note-body"]',
  )
}

function typeInto(input: HTMLTextAreaElement, value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function select(input: HTMLTextAreaElement, start: number, end: number) {
  act(() => {
    input.setSelectionRange(start, end)
    input.dispatchEvent(new Event('select', { bubbles: true }))
  })
}

test('reads formatted, with no Markdown showing', () => {
  const { container } = mount(<Harness initial={NOTE} />)
  const text = container.textContent ?? ''
  expect(text).toContain('Everything for the Texel weekend, tickets')
  expect(text).toContain('Packing')
  expect(text).not.toMatch(/\*\*|##|\[x\]|\]\(/)
  expect(container.querySelector('[data-role="header"]')?.textContent).toBe(
    'Packing',
  )
  expect(
    container
      .querySelector('[data-testid="note-check-2"]')
      ?.getAttribute('aria-checked'),
  ).toBe('true')
})

test('a checklist line ticks while reading, and the rest stays as written', () => {
  const { container } = mount(<Harness initial={NOTE} />)
  act(() =>
    container
      .querySelector<HTMLButtonElement>('[data-testid="note-check-3"]')
      ?.click(),
  )
  expect(changes).toEqual([NOTE.replace('- [ ] Sunscreen', '- [x] Sunscreen')])
  expect(done).toBe(1)
  expect(field(container)).toBeNull()
})

test('a link opens; one to an unsafe address does not', () => {
  const { container } = mount(<Harness initial={NOTE} />)
  const links = [...container.querySelectorAll<HTMLElement>('[data-role="link"]')]
  act(() => links[0].click())
  expect(state.opened).toEqual(['https://x.nl'])
  expect(field(container)).toBeNull()
  act(() => links[1].click())
  expect(state.opened).toEqual(['https://x.nl'])
  expect(state.linked).toEqual([])
})

test('a tap on a line opens the editor, which shows no Markdown either', async () => {
  const { container } = mount(<Harness initial={NOTE} />)
  const heading = container.querySelector<HTMLElement>('[data-role="header"]')
  act(() => heading?.click())
  await settle()
  const input = field(container)
  expect(input?.value.split('\n')).toEqual([
    'Everything for the Texel weekend, tickets',
    'Packing',
    '☑ Rain jackets',
    '☐ Sunscreen',
    '1. Bikes',
    'bad',
  ])
  expect(container.querySelector('[data-testid="note-format-bar"]')).not.toBeNull()
})

test('typing and the toolbar write Markdown', async () => {
  const { container } = mount(<Harness initial="one two" />)
  act(() =>
    container.querySelector<HTMLElement>('[data-testid="note-body-read"] span')?.click(),
  )
  await settle()
  const input = field(container) as HTMLTextAreaElement
  select(input, 4, 7)
  act(() =>
    container.querySelector<HTMLButtonElement>('[aria-label="Bold"]')?.click(),
  )
  expect(changes.at(-1)).toBe('one **two**')
  expect(
    container.querySelector('[aria-label="Bold"]')?.getAttribute('aria-pressed'),
  ).toBe('true')
  select(input, 7, 7)
  typeInto(input, 'one two!')
  expect(changes.at(-1)).toBe('one **two!**')
  act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Checklist"]')
      ?.click(),
  )
  expect(changes.at(-1)).toBe('- [ ] one **two!**')
  act(() =>
    container.querySelector<HTMLButtonElement>('[aria-label="Heading"]')?.click(),
  )
  expect(changes.at(-1)).toBe('## one **two!**')
})

test('a plain note opens and, untouched, is never written', async () => {
  const plain = 'Wifi: see fridge\n- milk\n* bread\n2 * 3'
  const { container } = mount(<Harness initial={plain} />)
  act(() => container.querySelector<HTMLElement>('[data-testid="note-body-read"] span')?.click())
  await settle()
  const input = field(container) as HTMLTextAreaElement
  expect(input.value).toBe('Wifi: see fridge\n• milk\n• bread\n2 * 3')
  expect(changes).toEqual([])
  typeInto(input, `${input.value}!`)
  expect(changes).toEqual(['Wifi: see fridge\n- milk\n* bread\n2 * 3!'])
})

test('a keystroke the field reports twice is one edit', async () => {
  const { container } = mount(<Harness initial="- [ ] Sunscreen" />)
  act(() =>
    container
      .querySelector<HTMLElement>('[data-testid="note-body-read"] span')
      ?.click(),
  )
  await settle()
  const input = field(container) as HTMLTextAreaElement
  const typed = `${input.value}\n`
  typeInto(input, typed)
  expect(changes.at(-1)).toBe('- [ ] Sunscreen\n- [ ] ')
  // iOS repeats the keystroke with its text from before the new box.
  typeInto(input, typed)
  expect(changes.at(-1)).toBe('- [ ] Sunscreen\n- [ ] ')
  // Then it takes the box, and Return on the empty box ends the list.
  typeInto(input, '☐ Sunscreen\n☐ ')
  typeInto(input, '☐ Sunscreen\n☐ \n')
  expect(changes.at(-1)).toBe('- [ ] Sunscreen\n')
})

test('after the toolbar changed the text, the same text typed again is an edit', async () => {
  const { container } = mount(<Harness initial="y" />)
  act(() =>
    container
      .querySelector<HTMLElement>('[data-testid="note-body-read"] span')
      ?.click(),
  )
  await settle()
  const input = field(container) as HTMLTextAreaElement
  select(input, 0, 1)
  typeInto(input, 'x')
  act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Bulleted list"]')
      ?.click(),
  )
  expect(changes.at(-1)).toBe('- x')
  // Select all and type x: the field reports what it reported before.
  select(input, 0, input.value.length)
  typeInto(input, 'x')
  expect(changes.at(-1)).toBe('x')
})

describe('photos (APP-349)', () => {
  const BODY = 'Packing\n![Beach](note-image:p1)\n![](note-image:gone)'
  const opened: string[] = []
  const photos = (pending: NoteBodyPhotos['pending'] = null): NoteBodyPhotos => ({
    sourceOf: (id) =>
      id === 'p1' ? { uri: 'https://x/p1.jpg', width: 4, height: 3 } : null,
    loading: false,
    pending,
    onOpen: (id) => opened.push(id),
  })

  test('a photo line reads as the photo with its caption, and opens', () => {
    opened.length = 0
    const { container } = mount(<Harness initial={BODY} photos={photos()} />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'https://x/p1.jpg',
    )
    expect(container.textContent).toContain('Beach')
    expect(container.textContent).not.toContain('note-image')
    // A line whose photo is gone says so.
    expect(container.textContent).toContain(en.notes.photos.unavailable)
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="note-photo-1"]')
        ?.click(),
    )
    expect(opened).toEqual(['p1'])
  })

  test('a photo on its way shows after the line it goes to', () => {
    const { container } = mount(
      <Harness
        initial={"one\ntwo"}
        photos={photos({ line: 0, uri: 'file:///p.jpg', width: 1, height: 1 })}
      />,
    )
    const pending = container.querySelector('[data-testid="note-photo-pending"]')
    expect(pending?.textContent).toContain(en.notes.photos.uploading)
    expect(container.textContent?.indexOf('Uploading')).toBeLessThan(
      container.textContent?.indexOf('two') ?? 0,
    )
  })

  test('an added photo goes after the cursor’s line, and a deleted one goes', async () => {
    let editor: NoteEditor | undefined
    const { container } = mount(
      <Harness initial={"one\ntwo"} onEditor={(next) => (editor = next)} />,
    )
    act(() => editor?.start(0))
    await settle()
    const line = editor?.caretLine() ?? -1
    expect(line).toBe(0)
    act(() => editor?.insertImage(line, 'p9'))
    expect(changes.at(-1)).toBe('one\n![](note-image:p9)\ntwo')
    act(() => editor?.removeImage('p9'))
    expect(changes.at(-1)).toBe('one\ntwo')
    expect(done).toBe(2)
    expect(container).toBeTruthy()
  })

  test('the format bar takes a photo from the camera or the library', async () => {
    const asked: string[] = []
    const { container } = mount(
      <Harness initial="one" onPhoto={(source) => asked.push(source)} />,
    )
    act(() => container.querySelector<HTMLElement>('span')?.click())
    await settle()
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="note-photo-tool-library"]')
        ?.click(),
    )
    expect(asked).toEqual(['library'])
  })
})
