/**
 * The fifteen Module glyphs, plus the handful the chrome needs (ADR-0017).
 *
 * The web's `Icon.tsx` reaches lucide with `import * as Icons`. Doing that here
 * would hand Metro a 24.8 MB, 9,131-file package it does not tree-shake, so
 * every name is a **deep import** — `lucide-react-native/icons/<kebab-name>` —
 * and the bundle carries exactly the icons listed below.
 *
 * A named import off the barrel would be no better than the star: the barrel is
 * still one module that imports all 9,131. The deep path is the whole point.
 *
 * Each entry is a `glyph(lucide, sfSymbol)` pair rather than the lucide icon
 * on its own: Android draws the SVG, iOS draws the symbol, and the call sites
 * do not know which (see `theme/glyph.tsx`). `null` where the SF catalogue has
 * no honest equivalent.
 *
 * `MODULE_ICONS` is checked with `satisfies Record<ModuleIconName, Glyph>`, so
 * a Module declared with a name that is not in the union fails the build
 * instead of rendering an empty square.
 */

import type { ModuleIconName } from '@gather/core/modules'
import ArrowDownUp from 'lucide-react-native/icons/arrow-down-up'
import ArrowUp from 'lucide-react-native/icons/arrow-up'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import Baby from 'lucide-react-native/icons/baby'
import Beer from 'lucide-react-native/icons/beer'
import BookOpen from 'lucide-react-native/icons/book-open'
import Calendar from 'lucide-react-native/icons/calendar'
import CalendarHeart from 'lucide-react-native/icons/calendar-heart'
import Camera from 'lucide-react-native/icons/camera'
import Check from 'lucide-react-native/icons/check'
import ChefHat from 'lucide-react-native/icons/chef-hat'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronLeft from 'lucide-react-native/icons/chevron-left'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import ChevronsUpDown from 'lucide-react-native/icons/chevrons-up-down'
import CircleAlert from 'lucide-react-native/icons/circle-alert'
import CircleEllipsis from 'lucide-react-native/icons/circle-ellipsis'
import CircleMinus from 'lucide-react-native/icons/circle-minus'
import CirclePlus from 'lucide-react-native/icons/circle-plus'
import Clock from 'lucide-react-native/icons/clock'
import CloudOff from 'lucide-react-native/icons/cloud-off'
import Copy from 'lucide-react-native/icons/copy'
import CreditCard from 'lucide-react-native/icons/credit-card'
import Download from 'lucide-react-native/icons/download'
import Ellipsis from 'lucide-react-native/icons/ellipsis'
import ExternalLink from 'lucide-react-native/icons/external-link'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import FlaskConical from 'lucide-react-native/icons/flask-conical'
import GripVertical from 'lucide-react-native/icons/grip-vertical'
import House from 'lucide-react-native/icons/house'
import ImagePlus from 'lucide-react-native/icons/image-plus'
import Info from 'lucide-react-native/icons/info'
import KeyRound from 'lucide-react-native/icons/key-round'
import Grid from 'lucide-react-native/icons/layout-grid'
import Link from 'lucide-react-native/icons/link'
import List from 'lucide-react-native/icons/list'
import ListChecks from 'lucide-react-native/icons/list-checks'
import ListOrdered from 'lucide-react-native/icons/list-ordered'
import Mail from 'lucide-react-native/icons/mail'
import MapPin from 'lucide-react-native/icons/map-pin'
import Maximize2 from 'lucide-react-native/icons/maximize-2'
import Minimize2 from 'lucide-react-native/icons/minimize-2'
import Minus from 'lucide-react-native/icons/minus'
import NotebookPen from 'lucide-react-native/icons/notebook-pen'
import Package from 'lucide-react-native/icons/package'
import Pencil from 'lucide-react-native/icons/pencil'
import Pin from 'lucide-react-native/icons/pin'
import Plus from 'lucide-react-native/icons/plus'
import Repeat from 'lucide-react-native/icons/repeat'
import RotateCw from 'lucide-react-native/icons/rotate-cw'
import Search from 'lucide-react-native/icons/search'
import Settings from 'lucide-react-native/icons/settings'
import Share from 'lucide-react-native/icons/share'
import ShoppingCart from 'lucide-react-native/icons/shopping-cart'
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal'
import Smartphone from 'lucide-react-native/icons/smartphone'
import Sparkles from 'lucide-react-native/icons/sparkles'
import Store from 'lucide-react-native/icons/store'
import Sun from 'lucide-react-native/icons/sun'
import Target from 'lucide-react-native/icons/target'
import TextLines from 'lucide-react-native/icons/text'
import Trash2 from 'lucide-react-native/icons/trash-2'
import TriangleAlert from 'lucide-react-native/icons/triangle-alert'
import User from 'lucide-react-native/icons/user'
import UserCog from 'lucide-react-native/icons/user-cog'
import Users from 'lucide-react-native/icons/users'
import Wine from 'lucide-react-native/icons/wine'
import X from 'lucide-react-native/icons/x'
import Zap from 'lucide-react-native/icons/zap'
// Chrome. Not Modules, so deliberately kept out of the union below.

import { CheeseWedge } from './CheeseWedge'
import { type Glyph, glyph } from './glyph'

/**
 * ADR-0017's narrowing of `ModuleDef.icon` from `string`. The names are the
 * web's, because the glyphs are identical and a Module should not have to say
 * which client is asking.
 */
export const MODULE_ICONS = {
  Package: glyph(Package, 'shippingbox'),
  Baby: glyph(Baby, 'figure.and.child.holdinghands'),
  // Beers. `mug.fill` is the nearest the SF catalogue has and it means a mug
  // of something hot, so this keeps the lucide glyph for `Grape`'s reason:
  // a symbol that draws the wrong drink is worse than one that draws the SVG.
  Beer: glyph(Beer, null),
  Calendar: glyph(Calendar, 'calendar'),
  CalendarHeart: glyph(CalendarHeart, 'menucard'),
  ChefHat: glyph(ChefHat, 'fork.knife'),
  CreditCard: glyph(CreditCard, 'creditcard'),
  // Cheeses. The key is the web's lucide name (`Grape`, until lucide draws a
  // cheese); the phone draws a wedge, because a bunch of grapes reads as Wine.
  Grape: CheeseWedge as Glyph,
  ListChecks: glyph(ListChecks, 'checklist'),
  NotebookPen: glyph(NotebookPen, 'square.and.pencil'),
  Repeat: glyph(Repeat, 'repeat'),
  ShoppingCart: glyph(ShoppingCart, 'cart'),
  Sparkles: glyph(Sparkles, 'sparkles'),
  Target: glyph(Target, 'target'),
  Users: glyph(Users, 'person.2.fill'),
  Wine: glyph(Wine, 'wineglass'),
  Zap: glyph(Zap, 'bolt'),
} satisfies Record<ModuleIconName, Glyph>

export const UI_ICONS = {
  /** Committing a composer, where the control is a button and not a word. */
  ArrowUp: glyph(ArrowUp, 'arrow.up'),
  /** A grocery list's aisle order (APP-313). */
  ArrowDownUp: glyph(ArrowDownUp, 'arrow.up.arrow.down'),
  /** The store a grocery list is for: the list's pill (APP-313). */
  Store: glyph(Store, 'storefront'),
  /** The shared photo row's two answers: take one, or pick one. */
  Camera: glyph(Camera, 'camera'),
  ImagePlus: glyph(ImagePlus, 'photo.badge.plus'),
  /** A note's formatting bar (APP-345): lists and a link. */
  List: glyph(List, 'list.bullet'),
  ListOrdered: glyph(ListOrdered, 'list.number'),
  Checklist: glyph(ListChecks, 'checklist'),
  Link: glyph(Link, 'link'),
  Check: glyph(Check, 'checkmark'),
  ChevronDown: glyph(ChevronDown, 'chevron.down'),
  ChevronLeft: glyph(ChevronLeft, 'chevron.left'),
  ChevronRight: glyph(ChevronRight, 'chevron.right'),
  /** Rearranging an ordered list, one row at a time. */
  ChevronUp: glyph(ChevronUp, 'chevron.up'),
  /** A row that opens a menu of choices (Add to groceries' To list). */
  ChevronsUpDown: glyph(ChevronsUpDown, 'chevron.up.chevron.down'),
  CircleAlert: glyph(CircleAlert, 'exclamationmark.circle'),
  /** A grocery list read from the phone's copy, without signal (APP-1255). */
  CloudOff: glyph(CloudOff, 'icloud.slash'),
  /**
   * Edit mode's two verbs, drawn the way iOS draws them in an editing list:
   * filled circles, red to take away and green to put back, so the pair reads
   * at a glance without either one being a word.
   */
  CircleMinus: glyph(CircleMinus, 'minus.circle.fill'),
  CirclePlus: glyph(CirclePlus, 'plus.circle.fill'),
  /**
   * A screen's nav-bar menu: All's view and Edit, a task list's, a note's.
   *
   * Bare `ellipsis`, not `ellipsis.circle`. iOS 26 draws a nav-bar button on
   * its own glass circle, so the circled symbol lands a ring inside a ring -
   * Mail and Files both put three plain dots in that button.
   */
  Ellipsis: glyph(Ellipsis, 'ellipsis'),
  /**
   * A navigation-bar overflow. iOS spells "how should this be displayed" as an
   * `ellipsis.circle` and nothing else, which is why this is not the plain
   * three dots.
   */
  CircleEllipsis: glyph(CircleEllipsis, 'ellipsis.circle'),
  /** The keyboard composer's expand and collapse (APP-587). */
  Expand: glyph(Maximize2, 'arrow.up.left.and.arrow.down.right'),
  Collapse: glyph(Minimize2, 'arrow.down.right.and.arrow.up.left'),
  /** A time on a form, never a duration. */
  Clock: glyph(Clock, 'clock'),
  /** A row that leaves the app for a web page, where a chevron would lie. */
  ExternalLink: glyph(ExternalLink, 'arrow.up.right'),
  /** Settings' About group: the privacy statement. */
  Info: glyph(Info, 'info.circle'),
  /** Settings' Labs group: prototypes, in development builds only. */
  FlaskConical: glyph(FlaskConical, 'flask'),
  /** A place on a form. */
  MapPin: glyph(MapPin, 'mappin'),
  /** A screen of preferences that tune a Module, like the meal planner's. */
  SlidersHorizontal: glyph(SlidersHorizontal, 'slider.horizontal.3'),
  /** Adding one of something, where the row is not itself the add. */
  Plus: glyph(Plus, 'plus'),
  /** More than one member — never one, which is `User`. */
  Users: glyph(Users, 'person.2'),
  /** The Settings tab's Modules group. */
  Grid: glyph(Grid, 'square.grid.2x2'),
  GripVertical: glyph(GripVertical, 'line.3.horizontal'),
  /** Writing your data out to a file — Export your data. */
  Download: glyph(Download, 'square.and.arrow.down'),
  Eye: glyph(Eye, 'eye'),
  EyeOff: glyph(EyeOff, 'eye.slash'),
  /** Changing a password. */
  KeyRound: glyph(KeyRound, 'key'),
  /**
   * A Pin, which is what this app calls the thing other apps call a favourite
   * (GLOSSARY.md). Never a heart.
   */
  Pin: glyph(Pin, 'pin'),
  /**
   * The same Pin, stuck in. SF Symbols say "on" with a different symbol rather
   * than a `fill` prop, so the pair is two entries here and lucide's one icon
   * takes `fill` at the call site (see `glyph`).
   */
  PinFill: glyph(Pin, 'pin.fill'),
  /** The email addresses on an account. */
  Mail: glyph(Mail, 'envelope'),
  /** Edit, where a row already does something else when pressed. */
  Pencil: glyph(Pencil, 'pencil'),
  Search: glyph(Search, 'magnifyingglass'),
  Settings: glyph(Settings, 'gearshape'),
  /** The two Settings groups: what follows you, and what stays on this phone. */
  Smartphone: glyph(Smartphone, 'iphone'),
  /** Destroying something for good — deleting an account, and nothing else. */
  Trash2: glyph(Trash2, 'trash'),
  User: glyph(User, 'person.crop.circle'),
  /** The AppElent account portal, beside Name's plain person (APP-668). */
  UserCog: glyph(UserCog, 'person.badge.key'),
  X: glyph(X, 'xmark'),
  /** A planned meal from a recipe, where the meal has no photo. */
  BookOpen: glyph(BookOpen, 'book'),
  /** A quick meal: a dinner without a recipe. */
  Bolt: glyph(Zap, 'bolt.fill'),
  /** An evening a calendar event makes busy. */
  Calendar: glyph(Calendar, 'calendar'),
  /** The way to the grocery list from somewhere else. */
  Cart: glyph(ShoppingCart, 'cart'),
  /** Groceries' In stock: what the house keeps (APP-314). */
  House: glyph(House, 'house'),
  /** Shopping mode's note that the screen stays on (APP-315). */
  Sun: glyph(Sun, 'sun.max'),
  /** A staple running low (APP-314). */
  TriangleAlert: glyph(TriangleAlert, 'exclamationmark.triangle'),
  /** A stepper's take-one-away. */
  Minus: glyph(Minus, 'minus'),
  /** Sending something out of the app through the share sheet. */
  Share: glyph(Share, 'square.and.arrow.up'),
  /** Preferences that filter a list: Meal preferences. */
  Sliders: glyph(SlidersHorizontal, 'slider.horizontal.3'),
  /** A slimme actie: Plan mijn week and its proposals (APP-319). */
  Spark: glyph(Sparkles, 'sparkles'),
  /** Naar AH: a grocery list to the AH app (APP-1185). */
  ArrowUpRight: glyph(ArrowUpRight, 'arrow.up.right'),
  /** A store's product, where there is no picture of it. */
  Package: glyph(Package, 'shippingbox'),
  /** A grocery item that goes to a store as plain text. */
  TextLines: glyph(TextLines, 'text.alignleft'),
  /** Onto the clipboard. */
  Copy: glyph(Copy, 'doc.on.doc'),
  /** Ask again for one thing: a new proposal for one day (APP-319). */
  Regenerate: glyph(RotateCw, 'arrow.clockwise'),
} satisfies Record<string, Glyph>
