/*
 * Post alerts in All: every new post from accounts you get alerts for goes
 * into one box, instead of each standing as its own notification. The box
 * sits where its newest post would, holds each post once (newest first),
 * and is unread while any of them is.
 */

export const POST_ALERTS_ID = 'post-alerts'

type AlertItem = {post: {uri: string; indexedAt?: string}; actor: {did: string}}
type Row = {id: string; type: string; isRead: boolean; indexedAt: string; items?: AlertItem[]}

export function boxPostAlerts<T extends Row>(list: T[]): T[] {
  const first = list.findIndex((n) => n.type === 'subscribedPost' && n.items?.length)
  if (first < 0) return list
  const seen = new Set<string>()
  const items: AlertItem[] = []
  let read = true
  let newest = list[first]!.indexedAt
  for (const n of list) {
    if (n.type !== 'subscribedPost' || !n.items?.length) continue
    if (!n.isRead) read = false
    if (Date.parse(n.indexedAt) > Date.parse(newest)) newest = n.indexedAt
    for (const it of n.items) {
      if (seen.has(it.post.uri)) continue
      seen.add(it.post.uri)
      items.push(it)
    }
  }
  const at = (it: AlertItem) => Date.parse(it.post.indexedAt ?? '') || 0
  items.sort((a, b) => at(b) - at(a))
  const box = {...list[first]!, id: POST_ALERTS_ID, type: 'postAlerts', isRead: read, indexedAt: newest, items} as T
  const out: T[] = []
  list.forEach((n, i) => {
    if (i === first) out.push(box)
    else if (!(n.type === 'subscribedPost' && n.items?.length)) out.push(n)
  })
  return out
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
