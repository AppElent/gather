/**
 * Which Group the TV shows (APP-647): the one chosen on this TV while the
 * person is still in it, else the only one they are in; otherwise the picker
 * asks. The choice is kept on the TV only (`designs/tv/tv_final.md`).
 */
export interface PickableGroup {
  slug: string
}

export function chosenGroup<G extends PickableGroup>(
  groups: readonly G[],
  stored: string | null,
): G | null {
  const kept = stored ? groups.find((group) => group.slug === stored) : undefined
  if (kept) return kept
  return groups.length === 1 ? (groups[0] ?? null) : null
}
