/**
 * What a recipe photo sent as bytes may be (APP-1031): the Gather MCP server
 * advertises these to clients (`x-mcp-file`), and the Convex action that
 * prepares the photo checks them again, because the Worker's word is not
 * proof.
 *
 * The app has no byte limit of its own: a browser or phone decodes whatever
 * it can and prepares it before upload (ADR-0010). Bytes that reach the
 * server unprepared travel as action arguments, which a Node action caps at
 * 5 MiB, in chunks under Convex's 1 MB value limit; 4 MiB leaves room for the
 * rest of the call.
 */

/** Formats `sharp` reads in Convex and every browser Gather supports shows. */
export const RECIPE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export const RECIPE_PHOTO_MAX_BYTES = 4 * 1024 * 1024

/** Each `v.bytes()` chunk stays under Convex's 1 MB value limit. */
export const RECIPE_PHOTO_CHUNK_BYTES = 768 * 1024

/** Bytes cut into chunks a Convex argument can carry. */
export function photoChunks(bytes: Uint8Array): ArrayBuffer[] {
  const chunks: ArrayBuffer[] = []
  for (let at = 0; at < bytes.length; at += RECIPE_PHOTO_CHUNK_BYTES) {
    chunks.push(bytes.slice(at, at + RECIPE_PHOTO_CHUNK_BYTES).buffer)
  }
  return chunks
}
