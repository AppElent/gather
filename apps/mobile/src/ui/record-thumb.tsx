/**
 * The leading column of a record's row: its photo as a 46 pt thumbnail
 * (`radius-thumb`). With no photo, a recipe shows its first letter
 * (`InitialTile`, APP-1258) and any other record the Module's `tile-s`,
 * centred in the same column so a list of mixed rows does not comb.
 */
import { Image } from 'expo-image'
import { StyleSheet, View } from 'react-native'

import type { Glyph } from '../theme/glyph'
import { type ModuleGroup, RADIUS, SIZE, useTokens } from '../theme/tokens'
import { InitialTile } from './initial-tile'
import { ModuleTile } from './module-tile'

export function RecordThumb({
  uri,
  group,
  glyph,
  initial,
}: {
  uri?: string | null
  group: ModuleGroup
  glyph: Glyph
  /** A recipe's letter (`recipeInitial`), drawn when there is no photo. */
  initial?: string | null
}) {
  const tokens = useTokens()
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={[styles.thumb, { backgroundColor: tokens.surface2 }]}
        contentFit="cover"
        accessibilityIgnoresInvertColors
      />
    )
  }
  if (initial) return <InitialTile initial={initial} group={group} />
  return (
    <View style={styles.column}>
      <ModuleTile group={group} glyph={glyph} size="s" />
    </View>
  )
}

const styles = StyleSheet.create({
  thumb: {
    width: SIZE.thumb,
    height: SIZE.thumb,
    borderRadius: RADIUS.thumb,
    borderCurve: 'continuous',
  },
  column: {
    width: SIZE.thumb,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
