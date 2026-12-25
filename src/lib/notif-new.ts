/*
 * Which notifications in a fresh first page are new since the list was
 * shown: those indexed after the newest one already there. A grouped row
 * that gained a like moves to the top with a later time, so it counts too.
 */
type Timed = {indexedAt: string}
type Item = Timed & {id: string}

export function newestTime(items: Timed[]): number {
  let max = 0
  for (const n of items) {
    const t = Date.parse(n.indexedAt)
    if (Number.isFinite(t) && t > max) max = t
  }
  return max
}

/*
 * How far a loaded first page marks seen: its request time, or its newest
 * notification if that's later. This computer's clock can run behind the
 * server's, and a notification only a second old would otherwise stay
 * unread and keep the bell lit.
 */
export function seenMark(page: {requestedAt: number; notifications: Timed[]}): number {
  return Math.max(page.requestedAt, newestTime(page.notifications))
}

export function countNew(fresh: Timed[], shown: Timed[]): number {
  const since = newestTime(shown)
  return fresh.filter((n) => Date.parse(n.indexedAt) > since).length
}

/** Near enough the top that new rows can go in without moving what you're reading. */
export const AT_TOP_PX = 80

/*
 * A fresh first page put on top of the shown list: the fresh rows, then
 * the shown ones older than all of them that aren't among them. If the
 * fresh page is wholly newer than everything shown, there may be a gap, so
 * it replaces the list instead (`replaced`: its cursor goes with it).
 */
export function mergeFresh<T extends Item>(fresh: T[], shown: T[]): {list: T[]; replaced: boolean} {
  if (!shown.length || !fresh.length) return {list: fresh.length ? fresh : shown, replaced: !shown.length}
  let oldest = Infinity
  for (const n of fresh) {
    const t = Date.parse(n.indexedAt)
    if (Number.isFinite(t) && t < oldest) oldest = t
  }
  if (oldest > newestTime(shown)) return {list: fresh, replaced: true}
  const ids = new Set(fresh.map((n) => n.id))
  const rest = shown.filter((n) => !ids.has(n.id) && Date.parse(n.indexedAt) < oldest)
  return {list: [...fresh, ...rest], replaced: false}
}

type Grouped = Item & {type: string; post?: {uri: string}; posts?: {uri: string}[]; actors?: {did: string}[]; actor?: {did: string}}
const subjectOf = (n: Grouped) => n.post?.uri ?? n.posts?.[0]?.uri ?? ''
const actorsOf = (n: Grouped) => (n.actors ?? (n.actor ? [n.actor] : [])).map((a) => a.did)

/*
 * A group's key is its newest notification, so a group that gains a like
 * or a follow comes back under a new key. Matched to the shown group it
 * grew from (same kind, same post, someone in common), it keeps the shown
 * key: the row updates in place instead of being torn down and rebuilt.
 */
export function keepGroupKeys<T extends Grouped>(fresh: T[], shown: T[]): T[] {
  const freshIds = new Set(fresh.map((n) => n.id))
  const free = shown.filter((s) => !freshIds.has(s.id) && actorsOf(s).length)
  return fresh.map((n) => {
    if (!n.actors?.length || free.length === 0 || shown.some((s) => s.id === n.id)) return n
    const who = new Set(actorsOf(n))
    const at = free.findIndex((s) => s.type === n.type && subjectOf(s) === subjectOf(n) && actorsOf(s).some((d) => who.has(d)))
    if (at < 0) return n
    const [was] = free.splice(at, 1)
    return {...n, id: was!.id}
  })
}

/*
 * A fresh first page put together with the shown list, taking nothing away:
 * the fresh rows (a grown group already carries its shown key, from
 * `keepGroupKeys`), and every shown row that isn't among them, all in time
 * order. A row once shown stays until the list is left for good, whatever a
 * later read leaves out. `replaced`: the fresh page is wholly newer than
 * everything shown, so there may be a gap below it, and paging goes on from
 * the fresh page's cursor (what it reads again is skipped by key).
 */
export function keepAll<T extends Item>(fresh: T[], shown: T[]): {list: T[]; replaced: boolean} {
  if (!shown.length) return {list: fresh, replaced: true}
  if (!fresh.length) return {list: shown, replaced: false}
  let oldest = Infinity
  for (const n of fresh) {
    const t = Date.parse(n.indexedAt)
    if (Number.isFinite(t) && t < oldest) oldest = t
  }
  const ids = new Set(fresh.map((n) => n.id))
  const list = inOrder([...fresh, ...shown.filter((n) => !ids.has(n.id))])
  return {list, replaced: oldest > newestTime(shown)}
}

/* Newest first; rows with the same time keep their order. */
export function inOrder<T extends Timed>(list: T[]): T[] {
  const at = (n: Timed) => {
    const t = Date.parse(n.indexedAt)
    return Number.isFinite(t) ? t : 0
  }
  return list
    .map((n, i) => ({n, i, t: at(n)}))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.n)
}

/* A later page put in with the shown list: rows already shown (by key) are skipped, the rest go in by time. */
export function addPage<T extends Item>(shown: T[], more: T[]): T[] {
  const ids = new Set(shown.map((n) => n.id))
  return inOrder([...shown, ...more.filter((n) => !ids.has(n.id))])
}
