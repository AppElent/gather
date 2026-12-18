/**
 * The router's search parsing, without losing a string that looks like a
 * number. The default reads every value as JSON, so `?code=12345e67` became
 * `1.2345e+71` and the address was rewritten to it; about one invite code in
 * seventy has that shape (APP-84).
 */
import { parseSearchWith, stringifySearchWith } from '@tanstack/react-router'

/** JSON, except a number that would not print back as it was written. */
function parseLossless(value: string): unknown {
  const parsed: unknown = JSON.parse(value)
  // Throwing is how a parser tells the router to keep the string.
  if (typeof parsed === 'number' && String(parsed) !== value)
    throw new SyntaxError('Not a lossless number')
  return parsed
}

export const parseSearch = parseSearchWith(parseLossless)
export const stringifySearch = stringifySearchWith(JSON.stringify, parseLossless)
