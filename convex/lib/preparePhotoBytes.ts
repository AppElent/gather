'use node'

/**
 * Preparing a photo that reached the server as bytes (APP-1031, ADR-0010).
 *
 * The web prepares on a canvas and the phone with the image manipulator; a
 * photo sent through the Gather MCP server arrives unprepared, and Convex has
 * no canvas, so `sharp` does the same job here: upright from EXIF, no longer
 * than the preset's longest edge, never upscaled, re-encoded as JPEG at the
 * preset's quality. Re-encoding drops every bit of metadata, the GPS
 * position included, because `sharp` keeps none unless asked to.
 *
 * There is no crop: a photo sent by an agent has no person framing it, so it
 * is treated like a free-framed preset confirmed unchanged.
 */

import type { PhotoPreset } from '@gather/core/photo-presets'
import { ConvexError } from 'convex/values'
import sharp from 'sharp'

/** `sharp`'s names for the formats a caller may send. */
const READABLE_FORMATS = new Set(['jpeg', 'png', 'webp'])

/** A photo that is not one, or not one this can read. */
export const PHOTO_UNREADABLE = 'recipes:photo-unreadable'

export async function preparePhotoBytes(
  bytes: Uint8Array,
  preset: PhotoPreset,
): Promise<Uint8Array<ArrayBuffer>> {
  let format: string | undefined
  try {
    format = (await sharp(bytes).metadata()).format
  } catch {
    throw new ConvexError({ kind: PHOTO_UNREADABLE })
  }
  // The bytes decide the type, not the name or type the caller sent.
  if (!format || !READABLE_FORMATS.has(format))
    throw new ConvexError({ kind: PHOTO_UNREADABLE })
  try {
    const output = await sharp(bytes, { failOn: 'error', animated: false })
      .rotate()
      .resize({
        width: preset.maxEdge,
        height: preset.maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      // JPEG has no transparency: a PNG's clear parts become white, not black.
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: Math.round(preset.quality * 100) })
      .toBuffer()
    return Uint8Array.from(output)
  } catch {
    throw new ConvexError({ kind: PHOTO_UNREADABLE })
  }
}
