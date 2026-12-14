/*
 * HORIZON: a poll on a compose's first post, under the post record's
 * `app.nearhorizon.poll` key (as fronters use `app.nearhorizon.plural.fronters`):
 *
 * - a public post: a strongRef to its public `app.nearhorizon.poll` record
 *   (not an embed: other apps show the post as a plain one);
 * - a kryphocron or Umbrae post: the poll itself, inline (question?,
 *   options, endsAt, createdAt), so nothing about it is public. Its address
 *   is the post's own.
 *
 * The app sets it just before sending and clears it after; each record
 * builder adds each post's own (by its place in the thread).
 */
export const POLL_KEY = 'app.nearhorizon.poll'

// HORIZON: one per post of the thread, by its place (0: the first post).
const pending = new Map<number, unknown>()

/** The value for the next compose's post `index` (default the first); with no index, undefined clears them all. */
export function setComposePoll(value: unknown, index?: number): void {
  if (index === undefined) {
    pending.clear()
    if (value !== undefined) pending.set(0, value)
  } else if (value === undefined) pending.delete(index)
  else pending.set(index, value)
}

/** `record` with its post's poll added, for post `index` of a compose. */
export function withComposePoll<T extends object>(record: T, index: number): T {
  const value = pending.get(index)
  if (value === undefined) return record
  return {...record, [POLL_KEY]: value} as T
}
