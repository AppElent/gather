import { MODULE_TINTS } from '@gather/core/module-tints'
import { useColorScheme } from 'react-native'

/**
 * The phone's neutrals (`apps/mobile/src/theme/palette.ts`), verbatim. The TV
 * follows the Apple TV's appearance setting.
 */
export const COLORS = {
  light: {
    ground: '#F2F3F1',
    surface: '#FFFFFF',
    surface2: '#E9EBE8',
    ink: '#1A1F1D',
    muted: '#5E6764',
    hair: '#DFE2DE',
    danger: '#A4372C',
    onInk: '#FFFFFF',
  },
  dark: {
    ground: '#0F1110',
    surface: '#1B1E1D',
    surface2: '#262A28',
    ink: '#F1F3F1',
    muted: '#A0A8A4',
    hair: '#2E3331',
    danger: '#F0917F',
    onInk: '#0F1110',
  },
}

export type Colors = (typeof COLORS)['light']

export function useColors(): Colors {
  return COLORS[useColorScheme() === 'light' ? 'light' : 'dark']
}

/**
 * The Module tints the dashboard's panels wear (`@gather/core/module-tints`):
 * Agenda and Tasks are home, Meals and Groceries kitchen.
 */
export function useTints() {
  return MODULE_TINTS[useColorScheme() === 'light' ? 'light' : 'dark']
}

/** The soft shadow under a focused element: deeper on the dark ground. */
export function useFocusShadow(unit: number) {
  const dark = useColorScheme() !== 'light'
  return {
    shadowColor: '#000000',
    shadowOpacity: dark ? 0.6 : 0.25,
    shadowRadius: 24 * unit,
    shadowOffset: { width: 0, height: 24 * unit },
  }
}
