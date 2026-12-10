/**
 * The ways onto Mijn lijst that need no push (Naar AH, screens 8 and 9): AH's
 * own add-multiple link for the items with a product, and the rest as text on
 * the clipboard. With nothing linked to a product, the text is every item.
 */
import {
  type AhListItem,
  ahCopyText,
  ahProductLinks,
} from '@gather/core/grocery-ah'
// React Native's own clipboard, deprecated but in this build: expo-clipboard
// is a native module, and the design adds none.
import { Clipboard, Linking } from 'react-native'

import { haptics } from '../../feedback/haptics'
import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { ModuleTile } from '../../ui/module-tile'

/** The names under the copy row; a long list must not push the rest away. */
const NAMES_SHOWN = 6

export function AhFallback({
  items,
  onCopied,
}: {
  /** What did not go, with the product each one has. */
  items: readonly AhListItem[]
  /** Says so where it can be seen: the sheet covers the screen's toast. */
  onCopied: (message: string) => void
}) {
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.ah
  const links = ahProductLinks(items)
  const products = new Set(
    items.flatMap((item) => (item.productId === undefined ? [] : item.productId)),
  ).size
  const asText = items.filter((item) => item.productId === undefined)
  const copied = asText.length > 0 ? asText : items

  const open = (url: string) =>
    void Linking.openURL(url).catch(() => haptics.actionFailed())

  const copy = () => {
    Clipboard.setString(ahCopyText(copied, locale, t.tasks.grocery.units))
    haptics.itemSaved()
    onCopied(plural(locale, copied.length, words.copied))
  }

  return (
    <InsetList>
      {links.map((url, index) => (
        <InsetRow
          key={url}
          testID={`ah-open-${index + 1}`}
          accessibilityRole="link"
          leading={
            <ModuleTile group="kitchen" glyph={UI_ICONS.ArrowUpRight} size="s" />
          }
          title={
            links.length === 1
              ? plural(locale, products, words.openProducts)
              : fmt(words.openPart, { part: index + 1, parts: links.length })
          }
          subtitle={words.openProductsSub}
          chevron
          onPress={() => open(url)}
        />
      ))}
      <InsetRow
        testID="ah-copy"
        leading={
          <ModuleTile group="kitchen" glyph={UI_ICONS.Copy} size="s" past />
        }
        title={plural(locale, copied.length, words.copyText)}
        subtitle={
          copied
            .slice(0, NAMES_SHOWN)
            .map((item) => item.title)
            .join(', ') + (copied.length > NAMES_SHOWN ? ', …' : '')
        }
        onPress={copy}
      />
    </InsetList>
  )
}
