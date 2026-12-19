/*
 * Pulling a page down to refresh it: the numbers. The pull follows the
 * finger at half its speed and stops getting longer after a while; let go
 * past PULL_AT and the page refreshes.
 */
export const PULL_AT = 64
const PULL_MAX = 96
/* The finger has to move this far before it's clear what it's doing. */
const SLOP = 8

/** What a finger's first move is: a pull (down, and more down than across), something else, or not clear yet. */
export function pullKind(dx: number, dy: number): 'pull' | 'other' | undefined {
  if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return undefined
  return dy > 0 && dy > Math.abs(dx) * 1.2 ? 'pull' : 'other'
}

/** How far the page's refresh sign has come down for a finger `dy` below where it started. */
export const pullLength = (dy: number) => Math.min(PULL_MAX, Math.max(0, dy / 2))
