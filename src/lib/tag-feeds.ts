/*
 * Hashtags pinned as feeds: kept in the account's preferences, so they
 * follow the account to every device, and private to it. Preferences only
 * take names under app.bsky, so the entry sits there under a name of
 * Zenith Social's own; Bluesky's own saved feeds aren't touched.
 *
 * Every change is an operation on the list as it stands when written, so a
 * pin made elsewhere, or a list not read yet here, is never written over.
 */

export const TAG_FEEDS_TYPE = 'app.bsky.actor.defs#zenithTagFeedsPref'
export const MAX_TAG_FEEDS = 50
const MAX_TAG = 640

export type TagSort = 'top' | 'latest'
export type TagFeed = {id: string; tag: string; sort: TagSort}
export type TagOp = (list: TagFeed[]) => TagFeed[]

const key = (tag: string) => tag.normalize('NFC').toLowerCase()
export const sameTag = (a: string, b: string) => key(a) === key(b)

/** The pinned hashtags in a raw preferences list; anything malformed is left out. */
export function parseTagFeeds(raw: readonly unknown[]): TagFeed[] {
  const entry = raw.find((p) => (p as {$type?: string} | null)?.$type === TAG_FEEDS_TYPE) as {feeds?: unknown} | undefined
  if (!entry || !Array.isArray(entry.feeds)) return []
  const out: TagFeed[] = []
  const ids = new Set<string>()
  for (const f of entry.feeds as Array<Partial<TagFeed> | null>) {
    if (!f || typeof f.id !== 'string' || !f.id || typeof f.tag !== 'string') continue
    const tag = f.tag.replace(/^#/, '').trim()
    if (!tag || tag.length > MAX_TAG || ids.has(f.id) || out.some((o) => sameTag(o.tag, tag))) continue
    ids.add(f.id)
    out.push({id: f.id, tag, sort: f.sort === 'latest' ? 'latest' : 'top'})
    if (out.length >= MAX_TAG_FEEDS) break
  }
  return out
}

/** A raw preferences list with the operation applied to its pinned hashtags; no hashtags left, no entry. */
export function withTagFeeds(raw: readonly unknown[], op: TagOp): unknown[] {
  const next = op(parseTagFeeds(raw))
  const rest = raw.filter((p) => (p as {$type?: string} | null)?.$type !== TAG_FEEDS_TYPE)
  return next.length ? [...rest, {$type: TAG_FEEDS_TYPE, feeds: next}] : rest
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`)

/** Pin a hashtag (at the end), or change the sort of one already pinned. */
export function pinTag(tag: string, sort: TagSort, id: string = newId()): TagOp {
  const clean = tag.replace(/^#/, '').trim()
  return (list) => {
    if (!clean || clean.length > MAX_TAG) return list
    if (list.some((f) => sameTag(f.tag, clean))) return list.map((f) => (sameTag(f.tag, clean) ? {...f, sort} : f))
    if (list.length >= MAX_TAG_FEEDS) return list
    return [...list, {id, tag: clean, sort}]
  }
}

export function unpinTag(tag: string): TagOp {
  return (list) => list.filter((f) => !sameTag(f.tag, tag))
}

/** Move one before or after another, as the feed list's drag does. */
export function moveTagTo(id: string, targetId: string, after: boolean): TagOp {
  return (list) => {
    const from = list.findIndex((f) => f.id === id)
    if (from < 0 || id === targetId || !list.some((f) => f.id === targetId)) return list
    const next = [...list]
    const [item] = next.splice(from, 1)
    next.splice(next.findIndex((f) => f.id === targetId) + (after ? 1 : 0), 0, item!)
    return next
  }
}

/** One step up or down, for the keyboard. */
export function stepTag(id: string, by: -1 | 1): TagOp {
  return (list) => {
    const i = list.findIndex((f) => f.id === id)
    const target = list[i + by]
    return i < 0 || !target ? list : moveTagTo(id, target.id, by > 0)(list)
  }
}

export function isTagPinned(list: readonly TagFeed[] | undefined, tag: string): boolean {
  return !!list?.some((f) => sameTag(f.tag, tag))
}

/** Where a pinned hashtag opens: Top at the tag's own address, as a tag link opens it. */
export function tagFeedPath(f: Pick<TagFeed, 'tag' | 'sort'>): string {
  return `/hashtag/${encodeURIComponent(f.tag)}${f.sort === 'latest' ? '?sort=latest' : ''}`
}
