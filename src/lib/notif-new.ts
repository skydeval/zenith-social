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

/* The oldest time among them; Infinity for none. */
export function oldestTime(items: Timed[]): number {
  let min = Infinity
  for (const n of items) {
    const t = Date.parse(n.indexedAt)
    if (Number.isFinite(t) && t < min) min = t
  }
  return min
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

type Grouped = Item & {type?: string; post?: {uri: string}; posts?: {uri: string}[]; actors?: {did: string}[]; actor?: {did: string}}
const subjectOf = (item: Item) => {
  const n = item as Grouped
  return n.post?.uri ?? n.posts?.[0]?.uri ?? ''
}

type Members = Grouped & {actorDids?: string[]; count?: number}
/* A group's people (likes, reposts, follows); none for a one-person row such as a reply. */
const memberDids = (item: Item) => {
  const m = item as Members
  return m.actorDids ?? (m.actors ?? []).map((a) => a.did)
}

/*
 * A row once shown keeps what it showed and stays where it is. A fresh
 * group (likes or reposts of one post, follows) is cut to the people no
 * other shown row of its kind and post already holds, so a new like on a
 * post you saw likes of comes in as a row of its own on top instead of
 * pulling the shown row up and folding it in. A group with no one left
 * isn't added. The same row read again (same key) is the same row, and
 * updates in place.
 */
export function onlyNew<T extends Item>(fresh: T[], shown: T[]): T[] {
  const held = new Map<string, Set<string>>()
  const ids = new Set(shown.map((s) => s.id))
  for (const s of shown) {
    const dids = memberDids(s)
    if (!dids.length) continue
    const k = `${(s as Grouped).type} ${subjectOf(s)}`
    const set = held.get(k) ?? new Set<string>()
    for (const d of dids) set.add(d)
    held.set(k, set)
  }
  const out: T[] = []
  for (const n of fresh) {
    const dids = memberDids(n)
    const k = `${(n as Grouped).type} ${subjectOf(n)}`
    const set = held.get(k)
    if (!dids.length || !set) {
      out.push(n)
      continue
    }
    /* Read again under its own key: the shown row itself, minus people other shown rows hold. */
    const own = ids.has(n.id) ? new Set(memberDids(shown.find((s) => s.id === n.id)!)) : new Set<string>()
    const keep = dids.filter((d) => !set.has(d) || own.has(d))
    if (keep.length === dids.length) {
      out.push(n)
      continue
    }
    if (!keep.length) continue
    const m = n as Members
    const left = new Set(keep)
    out.push({
      ...n,
      ...(m.actorDids ? {actorDids: keep} : {}),
      ...(m.actors ? {actors: m.actors.filter((a) => left.has(a.did))} : {}),
      ...(typeof m.count === 'number' ? {count: Math.max(keep.length, m.count - (dids.length - keep.length))} : {}),
    } as T)
  }
  return out
}

/*
 * A fresh first page put together with the shown list, taking nothing away:
 * the fresh rows (cut to what isn't shown already, by `onlyNew`), and
 * every shown row that isn't among them, all in time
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
  return inOrder([...shown, ...onlyNew(more, shown).filter((n) => !ids.has(n.id))])
}
