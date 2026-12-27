/*
 * Post alerts in All: new posts from accounts you get alerts for go into
 * boxes, instead of each standing as its own notification. A box takes in
 * posts for five minutes from its first; the next post after that starts a
 * new box, and the old box stays as it was. Other notifications coming in
 * between don't split a box (in a busy list that left every alert alone).
 * Each box sits where its newest post would, holds each post once (newest
 * first), and is unread while any of them is.
 */

export const POST_ALERTS_ID = 'post-alerts'
/* How long a box takes in new posts, from its first. */
export const BOX_SPAN_MS = 5 * 60_000

type AlertItem = {post: {uri: string; indexedAt?: string}; actor: {did: string}}
type Row = {id: string; type: string; isRead: boolean; indexedAt: string; items?: AlertItem[]}

const isAlert = (n: Row) => n.type === 'subscribedPost' && !!n.items?.length
const time = (s: string | undefined) => {
  const t = Date.parse(s ?? '')
  return Number.isFinite(t) ? t : 0
}

export function boxPostAlerts<T extends Row>(list: T[]): T[] {
  if (!list.some(isAlert)) return list
  /* Every row and every alerted post (once), by time, newest first; rows of the same time keep their order. */
  type Entry = {row: T; t: number; i: number} | {post: AlertItem; read: boolean; base: T; t: number; i: number}
  const entries: Entry[] = []
  const seen = new Set<string>()
  list.forEach((n, i) => {
    if (!isAlert(n)) return void entries.push({row: n, t: time(n.indexedAt), i})
    for (const it of n.items!) {
      if (seen.has(it.post.uri)) continue
      seen.add(it.post.uri)
      entries.push({post: it, read: n.isRead, base: n, t: time(it.post.indexedAt) || time(n.indexedAt), i})
    }
  })
  entries.sort((a, b) => b.t - a.t || a.i - b.i)
  /* From the oldest up: a post joins the open box while it's under five minutes old. */
  type Box = {start: number; newest: number; items: AlertItem[]; read: boolean; base: T; i: number}
  const out: {x: T | Box; t: number; i: number}[] = []
  let open: Box | undefined
  for (let k = entries.length - 1; k >= 0; k--) {
    const e = entries[k]!
    if ('row' in e) {
      out.push({x: e.row, t: e.t, i: e.i})
      continue
    }
    if (open && e.t - open.start <= BOX_SPAN_MS) {
      open.items.unshift(e.post)
      open.newest = Math.max(open.newest, e.t)
      if (!e.read) open.read = false
      continue
    }
    open = {start: e.t, newest: e.t, items: [e.post], read: e.read, base: e.base, i: e.i}
    out.push({x: open, t: 0, i: e.i})
  }
  /* Newest first, a box where its newest post is; ties keep the list's order. */
  for (const o of out) if ('start' in o.x) o.t = o.x.newest
  out.sort((a, b) => b.t - a.t || a.i - b.i)
  return out.map(({x}) => {
    if (!('start' in x)) return x
    /* Keyed by its first post, so a box keeps its place and its row as posts join it. */
    const first = x.items[x.items.length - 1]!.post.uri
    return {...x.base, id: `${POST_ALERTS_ID}:${first}`, type: 'postAlerts', isRead: x.read, indexedAt: new Date(x.newest).toISOString(), items: x.items} as T
  })
}

/** The posters, each once, newest first. */
export function alertPosters<A extends {did: string}>(items: {actor: A}[]): A[] {
  const seen = new Set<string>()
  return items.flatMap((it) => (seen.has(it.actor.did) ? [] : (seen.add(it.actor.did), [it.actor])))
}

/*
 * Post alerts on their own page: one row per post. The list groups every
 * alert from two days into one notification, and as one row they'd all be
 * built at once (dozens of posts, videos and all), each page read adding
 * another such row while the end of the list stays where it was.
 */
export function splitPostAlerts<T extends Row>(list: T[]): T[] {
  return list.flatMap((n) =>
    n.type === 'subscribedPost' && n.items && n.items.length > 1
      ? n.items.map((it) => ({...n, id: `${n.id}|${it.post.uri}`, indexedAt: it.post.indexedAt ?? n.indexedAt, items: [it]}) as T)
      : [n],
  )
}
