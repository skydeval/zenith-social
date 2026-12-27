/*
 * Post alerts in All, boxed the way Bluesky boxes them: every new post from
 * accounts you get alerts for, from two days back from the newest, goes into
 * one box, whoever posted it and whatever came in between. The box sits where
 * its newest post would, holds each post once (newest first), and is unread
 * while any of them is. A post older than that starts the next box down.
 */

export const POST_ALERTS_ID = 'post-alerts'
/* How far back a box reaches, from its newest post. */
export const BOX_SPAN_MS = 48 * 60 * 60_000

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
  /* From the newest down: a post joins the open box while it's within two days of the box's newest. */
  type Box = {newest: number; items: AlertItem[]; read: boolean; base: T}
  const out: (T | Box)[] = []
  let open: Box | undefined
  for (const e of entries) {
    if ('row' in e) {
      out.push(e.row)
      continue
    }
    if (open && open.newest - e.t < BOX_SPAN_MS) {
      open.items.push(e.post)
      if (!e.read) open.read = false
      continue
    }
    open = {newest: e.t, items: [e.post], read: e.read, base: e.base}
    out.push(open)
  }
  return out.map((x) => {
    if (!('newest' in x)) return x
    /* Keyed by its newest post: a new post makes a new box at the top, which takes the old one in. */
    return {...x.base, id: `${POST_ALERTS_ID}:${x.items[0]!.post.uri}`, type: 'postAlerts', isRead: x.read, indexedAt: new Date(x.newest).toISOString(), items: x.items} as T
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
