/**
 * The Module's own glyphs, deep-imported for the reason `theme/icons.ts` gives.
 *
 * Each is a `glyph(lucide, sfSymbol)` pair: iOS draws the symbol, Android draws
 * the SVG, and no call site knows which.
 */


import type { PotCategory } from '@gather/core/finance'
import Calculator from 'lucide-react-native/icons/calculator'
import Car from 'lucide-react-native/icons/car'
import ChartLine from 'lucide-react-native/icons/chart-line'
import Clock from 'lucide-react-native/icons/clock'
import History from 'lucide-react-native/icons/history'
import House from 'lucide-react-native/icons/house'
import Key from 'lucide-react-native/icons/key-round'
import Lock from 'lucide-react-native/icons/lock'
import PiggyBank from 'lucide-react-native/icons/piggy-bank'
import Plus from 'lucide-react-native/icons/plus'
import Repeat from 'lucide-react-native/icons/repeat'
import Scale from 'lucide-react-native/icons/scale'
import ShoppingCart from 'lucide-react-native/icons/shopping-cart'
import Star from 'lucide-react-native/icons/star'
import Target from 'lucide-react-native/icons/target'
import TriangleAlert from 'lucide-react-native/icons/triangle-alert'
import Users from 'lucide-react-native/icons/users'
import Utensils from 'lucide-react-native/icons/utensils'

import { type Glyph, glyph } from '../../theme/glyph'

export const FINANCE_ICONS = {
  House: glyph(House, 'house.fill'),
  Key: glyph(Key, 'key.fill'),
  Repeat: glyph(Repeat, 'repeat'),
  Target: glyph(Target, 'target'),
  Users: glyph(Users, 'person.2.fill'),
  Chart: glyph(ChartLine, 'chart.line.uptrend.xyaxis'),
  Scale: glyph(Scale, 'scalemass.fill'),
  Clock: glyph(Clock, 'clock'),
  Plus: glyph(Plus, 'plus'),
  Alert: glyph(TriangleAlert, 'exclamationmark.triangle.fill'),
  Pot: glyph(PiggyBank, 'banknote'),
  Calculator: glyph(Calculator, 'plus.forwardslash.minus'),
  Lock: glyph(Lock, 'lock.fill'),
  History: glyph(History, 'clock.arrow.circlepath'),
} satisfies Record<string, Glyph>

/** What an expense in a pot was for, as a glyph (APP-324). */
export const POT_CATEGORY_ICONS = {
  food: glyph(Utensils, 'fork.knife'),
  groceries: glyph(ShoppingCart, 'cart'),
  transport: glyph(Car, 'car'),
  stay: glyph(House, 'house'),
  outings: glyph(Star, 'star'),
  other: glyph(Scale, 'square.grid.2x2'),
} satisfies Record<PotCategory, Glyph>
