/**
 * File arguments, from the MCP files extension (`io.modelcontextprotocol/files`,
 * APP-1031). Draft spec:
 * https://github.com/modelcontextprotocol/experimental-ext-file-uploads
 *
 * A tool marks a file argument with `x-mcp-file`; a host that implements the
 * extension (Claude Code) lets the person or the model name a file and sends
 * its bytes itself, so they never pass through the model. Gather takes files
 * inline only: the bytes ride in the `tools/call` as base64, up to
 * `maxInlineBytes`. It does not advertise `upload`, so no client is sent an
 * upload target, and Gather keeps no state between calls.
 *
 * Every check here runs on what the client asserts, before any write: the
 * bytes are checked again in Convex, where they are prepared (ADR-0010).
 */

import { z } from 'zod'
import { ToolInputError } from './define'

export const FILES_EXTENSION = 'io.modelcontextprotocol/files'

type FileRules = { accept: readonly string[]; maxSize: number }

/** A `FileInput` argument, marked for hosts that implement the extension. */
export function fileInput(rules: FileRules) {
  return z
    .object({
      id: z.string().min(1).max(128),
      name: z.string().max(1000).optional(),
      mimeType: z.string().max(200),
      size: z.number().int().min(0),
      digest: z
        .object({ algorithm: z.literal('sha-256'), value: z.string() })
        .optional(),
      data: z.string().optional(),
    })
    .meta({
      'x-mcp-file': { accept: [...rules.accept], maxSize: rules.maxSize },
    })
}

export type FileInput = z.infer<ReturnType<typeof fileInput>>

/** The magic bytes of each accepted type: a quick no before any write. */
const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) =>
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x),
  'image/webp': (b) =>
    ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
}

function ascii(bytes: Uint8Array, from: number, to: number) {
  return String.fromCharCode(...bytes.subarray(from, to))
}

/**
 * The bytes of a file argument, or a refusal the agent can act on. Checks
 * type and size from the metadata, then the decoded bytes against both.
 */
export function fileBytes(file: FileInput, rules: FileRules): Uint8Array {
  const label = file.name ? `"${file.name}"` : 'The file'
  if (file.size === 0) throw new ToolInputError(`${label} is empty.`)
  if (!rules.accept.includes(file.mimeType))
    throw new ToolInputError(
      `${label} is ${file.mimeType}; send ${rules.accept.join(', ')}.`,
    )
  if (file.size > rules.maxSize)
    throw new ToolInputError(
      `${label} is ${file.size} bytes; the limit is ${rules.maxSize}.`,
    )
  if (file.data === undefined)
    throw new ToolInputError(
      `${label} has no data. Gather takes files inline only, up to ${rules.maxSize} bytes.`,
    )
  const bytes = decodeBase64(file.data)
  if (!bytes || bytes.length !== file.size)
    throw new ToolInputError(`${label} does not match its declared size.`)
  if (!SIGNATURES[file.mimeType]?.(bytes))
    throw new ToolInputError(`${label} is not a ${file.mimeType} file.`)
  return bytes
}

/** RFC 4648 base64, or null when it is not. */
function decodeBase64(data: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data) || data.length % 4 !== 0)
    return null
  let text: string
  try {
    text = atob(data)
  } catch {
    return null
  }
  // A plain loop: a mapping callback per byte is seconds for a 4 MiB photo.
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}
