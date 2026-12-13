/** The block state a blocked thread item carries for its author (app.bsky.feed.defs#blockedAuthor). */
type BlockedItem = {author?: {viewer?: {blocking?: string; blockedBy?: boolean}}}

/**
 * A blocked thread item's placeholder. Bluesky also sends one when the block is between its author
 * and someone else in the thread (who they replied to, or who replied to them), not you: then neither
 * side's flag is set, and it mustn't say the author blocked you.
 */
export function blockedItemText(value: unknown): string {
  const v = (value as BlockedItem | undefined)?.author?.viewer
  if (v?.blocking && v.blockedBy) return 'Post from an account you blocked, that also blocked you.'
  if (v?.blocking) return 'Post from an account you blocked.'
  if (v?.blockedBy) return 'Post from an account that blocked you.'
  return 'Post hidden by a block between its author and someone in this thread.'
}

/** The author's account, when only they block you (you don't block them): then their block may come from a list they subscribe to. */
export function theyBlockOnly(value: unknown): string | undefined {
  const a = (value as {author?: {did?: string; viewer?: {blocking?: string; blockedBy?: boolean}}} | undefined)?.author
  return a?.viewer?.blockedBy && !a.viewer.blocking && a.did ? a.did : undefined
}
