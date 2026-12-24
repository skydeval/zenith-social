/*
 * The rest of what an account prism serves takes part in, put back into the
 * ordinary reads (`reads.ts` does accounts and posts themselves):
 *
 * - **Lists about them**: who follows them, whom they follow, their lists and
 *   starter packs, and who liked, reposted or quoted their posts. prism
 *   answers these same methods; it doesn't know the reader, so everyone in an
 *   answer is read again from Bluesky for the reader's own side of it, and
 *   who Bluesky doesn't have and prism doesn't serve is left out.
 * - **Them in lists about anyone**: who liked, reposted or quoted a post, who
 *   follows someone, and their posts in a search (while prism serves these).
 * - **What they did**: their likes, replies, follows and the rest go into
 *   the reader's notifications by time, and into the unread count.
 * - **Others' reposts of their posts**, on the reposter's profile.
 * - **Saved posts** by them, and the posts replies in a feed are replying to.
 * - **Mutes** of them, which prism keeps too.
 * - **A reader who is one**: Bluesky answers them nothing, so prism does.
 *
 * As there, every failure leaves Bluesky's own answer standing.
 */

import {type Agent} from '@atproto/lex'

import {isNotedRestored, readRestored} from '#/horizon/refract/marker'
import {
  account,
  authorOf,
  bodyOf,
  couldBeServed,
  didOf,
  isDid,
  isObj,
  json,
  knownAs,
  list,
  type Obj,
  refractPost,
  refractRead,
  refractServed,
  refusedAccount,
} from '#/horizon/refract/reads'
import {tagReplies, validActor, validItems, validNotification, validPost} from '#/horizon/refract/valid'
import {getCurrentClients} from '#/horizon/routing/current-clients'
import {getMembership} from '#/horizon/routing/membership'
import {PRISM_SERVICE} from '#/horizon/routing/prism'
import {readLocal, writeLocal} from '#/horizon/session/local-store'
import {BLUESKY_PROXY_DID} from '#/env'

/** Mutable for tests. */
export const REFRACT_MORE = {
  /** The most an answer from Bluesky waits for what prism adds to it. */
  waitMs: 700,
  /** As above for a post search, which takes prism longer, and when Bluesky found nothing. */
  searchMs: 1_500,
  emptyMs: 6_000,
  /** As `waitMs` for notifications when nothing from prism is known yet (a fresh start): leaving theirs out drops a row someone saw. */
  coldMs: 3_000,
  /** How long what prism sent is used again from the top. */
  headMs: 10_000,
  pages: 3,
}
const CURSOR = 'refract:'

type Stock = () => Promise<Response>
/** One call through the account's server; `service` in place of the AppView the client names. */
type Send = (path: string, init?: RequestInit, service?: string) => Promise<Response>

const soon = <T>(p: Promise<T>, ms = REFRACT_MORE.waitMs): Promise<T | undefined> =>
  Promise.race([p.catch(() => undefined), new Promise<undefined>(r => setTimeout(() => r(undefined), ms))])
const isMember = (did: string) => getMembership(did) === 'member'

/* ---- Lists about an account or a post ---- */

const LISTS: Record<string, {subject: 'actor' | 'uri'; key: string; of: 'people' | 'likes' | 'posts' | 'other'}> = {
  'app.bsky.graph.getFollowers': {subject: 'actor', key: 'followers', of: 'people'},
  'app.bsky.graph.getFollows': {subject: 'actor', key: 'follows', of: 'people'},
  'app.bsky.graph.getKnownFollowers': {subject: 'actor', key: 'followers', of: 'people'},
  'app.bsky.graph.getLists': {subject: 'actor', key: 'lists', of: 'other'},
  'app.bsky.graph.getActorStarterPacks': {subject: 'actor', key: 'starterPacks', of: 'other'},
  'app.bsky.feed.getLikes': {subject: 'uri', key: 'likes', of: 'likes'},
  'app.bsky.feed.getRepostedBy': {subject: 'uri', key: 'repostedBy', of: 'people'},
  'app.bsky.feed.getQuotes': {subject: 'uri', key: 'posts', of: 'posts'},
}

async function views(send: Send, method: 'app.bsky.actor.getProfiles' | 'app.bsky.feed.getPosts', ids: string[]): Promise<Map<string, Obj>> {
  const [param, key, id] = method === 'app.bsky.feed.getPosts' ? ['uris', 'posts', 'uri'] : ['actors', 'profiles', 'did']
  const unique = [...new Set(ids)]
  const asks: Promise<Obj[]>[] = []
  for (let i = 0; i < unique.length; i += 25) {
    const q = new URLSearchParams(unique.slice(i, i + 25).map(v => [param, v]))
    asks.push(
      send(`/xrpc/${method}?${q}`).then(async res => {
        if (!res.ok) throw new Error(`Failed: ${res.status}`)
        return list((await bodyOf(res))?.[key])
      }),
    )
  }
  return new Map((await Promise.all(asks)).flat().map(v => [String(v[id]), v]))
}

const acrossBlock = (p: Obj | undefined) => isObj(p?.viewer) && !!(p.viewer.blocking || p.viewer.blockedBy || p.viewer.blockingByList)

async function listPage(method: string, q: URLSearchParams, cursor: string | undefined, send: Send): Promise<Response> {
  const {key, of} = LISTS[method]!
  const ask = new URLSearchParams(q)
  ask.delete('cursor')
  if (cursor) ask.set('cursor', cursor)
  const res = await send(`/xrpc/${method}?${ask}`, undefined, PRISM_SERVICE)
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body) throw new Error(`prism: ${res.status}`)
  let items = list(body[key])
  if (of === 'people' || of === 'likes') {
    const person = (v: Obj) => (of === 'likes' ? (v.actor as Obj) : v)
    items = items.filter(v => isObj(person(v)) && typeof person(v).did === 'string')
    const own = await views(send, 'app.bsky.actor.getProfiles', items.map(v => String(person(v).did)))
    items = items.flatMap(v => {
      const p = person(v)
      const mine = own.get(String(p.did))
      if ((!mine && !readRestored(p)) || acrossBlock(mine)) return []
      const merged = {...p, ...mine}
      return validActor(merged) ? [of === 'likes' ? {...v, actor: merged} : merged] : []
    })
  } else if (of === 'posts') {
    const own = await views(send, 'app.bsky.feed.getPosts', items.map(v => String(v.uri)))
    items = items.flatMap(v => {
      const post = own.get(String(v.uri)) ?? (readRestored(v) ? v : undefined)
      return post && !acrossBlock(post.author as Obj) && validPost(post) ? [post] : []
    })
  }
  return json({...body, [key]: items, cursor: typeof body.cursor === 'string' ? CURSOR + body.cursor : undefined})
}

async function lists(method: string, q: URLSearchParams, stock: Stock, send: Send): Promise<Response> {
  const {subject, key} = LISTS[method]!
  const id = q.get(subject) ?? ''
  const cursor = q.get('cursor') ?? undefined
  /* Later pages stay with whichever side the first came from. */
  if (cursor?.startsWith(CURSOR)) return listPage(method, q, cursor.slice(CURSOR.length), send)
  if (cursor) return withThem(method, q, stock)
  const did = subject === 'uri' ? authorOf(id) : undefined
  if (subject === 'uri' && !did) return stock()
  const first = () => listPage(method, q, undefined, send)
  if (subject === 'uri' ? isNotedRestored(did) : knownAs(id)) {
    const page = await first().catch(() => undefined)
    if (page) return page
  }
  const res = await withThem(method, q, stock)
  if (subject === 'uri') {
    /* A post Bluesky doesn't have has no one in its lists. */
    const body = res.ok ? await bodyOf(res) : undefined
    if (res.ok ? !body || list(body[key]).length : res.status >= 500 || res.status === 401 || res.status === 429) return res
    return (await couldBeServed(did!)) && (await account(did!)) ? first().catch(() => res) : res
  }
  if (res.ok || !(await refusedAccount(res))) return res
  const who = isDid(id) ? id : await didOf(id)
  return who && (await account(who)) ? first().catch(() => res) : res
}

/* ---- Putting a second list into a paged one, by time ---- */

type Row = {t: number; key: string; item: Obj}
type Source = {
  rows: Row[]
  cursor?: string
  done: boolean
  failed: boolean
  at: number
  busy?: Promise<void>
  read: (cursor?: string) => Promise<{rows: Row[]; cursor?: string}>
  /** The read this one replaced, standing in until this one answers. */
  prev?: {rows: Row[]; done: boolean}
}
const sources = new Map<string, Source>()
/* Where each page left off, by list and cursor: the next page's place in time. */
const highs = new Map<string, number>()

export function resetRefractMore() {
  sources.clear()
  highs.clear()
}

function trim(map: Map<string, unknown>, max: number) {
  for (const k of map.keys()) {
    if (map.size <= max) break
    map.delete(k)
  }
}

function sourceFor(key: string, top: boolean, read: Source['read']): Source {
  const had = sources.get(key)
  if (had && !had.failed && (!top || Date.now() - had.at < REFRACT_MORE.headMs)) return had
  /* Read again from the top, but what the last read found stands in until prism answers: a slow answer must not take out a row already shown. */
  const prev = had?.rows.length ? {rows: had.rows, done: had.done} : had?.prev
  const s: Source = {rows: [], done: false, failed: false, at: Date.now(), read, ...(prev ? {prev} : {})}
  sources.delete(key)
  sources.set(key, s)
  trim(sources, 30)
  return s
}

function more(s: Source): Promise<void> {
  return (s.busy ??= s
    .read(s.cursor)
    .then(
      p => {
        s.rows.push(...p.rows)
        s.done = !p.cursor || p.cursor === s.cursor
        s.cursor = p.cursor
      },
      () => void (s.failed = true),
    )
    .finally(() => (s.busy = undefined)))
}

const floorOf = (s: {rows: Row[]; done: boolean}) => (s.done ? -Infinity : (s.rows.at(-1)?.t ?? Infinity))

async function reach(s: Source, low: number) {
  for (let i = 0; i < REFRACT_MORE.pages && !s.done && !s.failed && floorOf(s) > low; i++) await more(s)
}

/** The rows that belong in this page of the other list. Never waits longer than `waitMs`; what's late comes with the next page. */
async function rowsFor(s: Source, at: string, page: {from?: string; to?: string; times: number[]}, waitMs = REFRACT_MORE.waitMs): Promise<Row[]> {
  const high = page.from ? (highs.get(at + page.from) ?? Math.max(...page.times, -Infinity)) : Infinity
  const low = !page.to ? -Infinity : page.times.length ? Math.min(...page.times) : high
  await soon(reach(s, low), waitMs)
  const got = !s.rows.length && !s.done && s.prev ? s.prev : s
  const cut = Math.min(high, Math.max(low, floorOf(got)))
  if (page.to) {
    highs.set(at + page.to, cut)
    trim(highs, 500)
  }
  return got.rows.filter(r => r.t > cut && r.t <= high)
}

const timeOf = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN)

function insert(items: Obj[], rows: Row[], time: (v: Obj) => number): Obj[] {
  const out = [...items]
  for (const r of rows) {
    const i = out.findIndex(v => time(v) < r.t)
    if (i < 0) out.push(r.item)
    else out.splice(i, 0, r.item)
  }
  return out
}

/* ---- Them among others ---- */

const KINDS: Record<string, 'like' | 'repost' | 'quote' | 'follow'> = {
  'app.bsky.feed.getLikes': 'like',
  'app.bsky.feed.getRepostedBy': 'repost',
  'app.bsky.feed.getQuotes': 'quote',
  'app.bsky.graph.getFollowers': 'follow',
}

/** A page about an ordinary account or post, with the accounts prism serves put in: by time where the list has times, else page for page. */
async function withThem(method: string, q: URLSearchParams, stock: Stock): Promise<Response> {
  const kind = KINDS[method]
  const subject = q.get(kind === 'follow' ? 'actor' : 'uri')
  if (!kind || !subject || !refractServed('refract.engagement')) return stock()
  const {key} = LISTS[method]!
  const from = q.get('cursor') ?? undefined
  const s = sourceFor(`${kind} ${subject}`, !from, async cursor => {
    const body = await refractRead<Obj>('getEngagement', {subject, kind, limit: '50', ...(cursor ? {cursor} : {})})
    const rows =
      kind === 'quote'
        ? list(body.posts).flatMap(p => (validPost(p) ? [{t: timeOf(p.indexedAt), key: String(p.uri), item: p}] : []))
        : list(body.items).flatMap(i => {
            if (!isObj(i.actor) || !validActor(i.actor)) return []
            const at = i.indexedAt
            return [{t: timeOf(at), key: String(i.actor.did), item: kind === 'like' ? {actor: i.actor, createdAt: at, indexedAt: at} : i.actor}]
          })
    return {rows: rows.filter(r => !Number.isNaN(r.t)), ...(typeof body.cursor === 'string' ? {cursor: body.cursor} : {})}
  })
  if (!from && !s.rows.length && !s.done) void more(s)
  const res = await stock()
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body || !Array.isArray(body[key])) return res
  const own = list(body[key])
  const to = body.cursor as string | undefined
  const idOf = (v: Obj) => String(kind === 'quote' ? v.uri : kind === 'like' ? (v.actor as Obj | undefined)?.did : v.did)
  const had = new Set(own.map(idOf))
  if (kind === 'like' || kind === 'quote') {
    const rows = await rowsFor(s, `${kind} ${subject} `, {from, to, times: own.map(v => timeOf(v.indexedAt)).filter(t => !Number.isNaN(t))})
    const fresh = rows.filter(r => !had.has(r.key))
    return fresh.length ? json({...body, [key]: insert(own, fresh, v => timeOf(v.indexedAt))}) : res
  }
  /* These lists say nothing of when: the first page takes the first of them, the last all that's left. */
  const at = `${kind} ${subject} `
  const start = from ? (highs.get(at + from) ?? 0) : 0
  const end = to ? start + 50 : Infinity
  await soon(
    (async () => {
      for (let i = 0; i < REFRACT_MORE.pages && !s.done && !s.failed && s.rows.length < end; i++) await more(s)
    })(),
  )
  const rows = s.rows.slice(start, end)
  if (to) {
    highs.set(at + to, start + rows.length)
    trim(highs, 500)
  }
  const fresh = rows.filter(r => !had.has(r.key))
  return fresh.length ? json({...body, [key]: [...fresh.map(r => r.item), ...own]}) : res
}

const SEARCH = ['q', 'sort', 'since', 'until', 'author', 'mentions', 'lang', 'domain', 'url', 'tag']

/** A post search with theirs in it: the latest by time, the top ones spread through the first page. */
async function searchPosts(q: URLSearchParams, stock: Stock): Promise<Response> {
  if (!refractServed('refract.searchPosts')) return stock()
  const ask: Record<string, string | string[]> = {}
  for (const name of SEARCH) {
    const all = q.getAll(name)
    if (all.length) ask[name] = name === 'tag' ? all : all[0]!
  }
  const read = (cursor?: string, limit = '25') => refractRead<Obj>('searchPosts', {...ask, limit, ...(cursor ? {cursor} : {})})
  const from = q.get('cursor') ?? undefined
  const author = q.get('author') ?? /(?:^|\s)from:@?(\S+)/.exec(q.get('q') ?? '')?.[1]
  /* All of them by one account prism serves: only prism has any. */
  if (from?.startsWith(CURSOR) || (author && knownAs(author))) {
    if (from && !from.startsWith(CURSOR)) return stock()
    const body = await read(from?.slice(CURSOR.length)).catch(() => undefined)
    if (body) return json({posts: list(body.posts).filter(validPost), ...(typeof body.cursor === 'string' ? {cursor: CURSOR + body.cursor} : {})})
    return from ? json({posts: []}) : stock()
  }
  const latest = q.get('sort') === 'latest'
  if (from && !latest) return stock()
  const name = `search ${JSON.stringify(ask)}`
  const s = sourceFor(name, !from, async cursor => {
    const body = await read(cursor, latest ? '25' : '8')
    return {
      rows: list(body.posts).flatMap(p => (validPost(p) && !Number.isNaN(timeOf(p.indexedAt)) ? [{t: timeOf(p.indexedAt), key: String(p.uri), item: p}] : [])),
      ...(latest && typeof body.cursor === 'string' ? {cursor: body.cursor} : {}),
    }
  })
  if (!from && !s.rows.length && !s.done) void more(s)
  const res = await stock()
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body || !Array.isArray(body.posts)) return res
  const own = list(body.posts)
  const had = new Set(own.map(p => String(p.uri)))
  const wait = own.length ? REFRACT_MORE.searchMs : REFRACT_MORE.emptyMs
  if (latest) {
    const rows = await rowsFor(s, `${name} `, {from, to: body.cursor as string | undefined, times: own.map(p => timeOf(p.indexedAt)).filter(t => !Number.isNaN(t))}, wait)
    const fresh = rows.filter(r => !had.has(r.key))
    return fresh.length ? json({...body, posts: insert(own, fresh, p => timeOf(p.indexedAt))}) : res
  }
  if (!s.done) await soon(more(s), wait)
  const fresh = s.rows.filter(r => !had.has(r.key))
  if (!fresh.length) return res
  const posts = [...own]
  fresh.forEach((r, i) => posts.splice(Math.min(posts.length, i * 4 + 2), 0, r.item))
  return json({...body, posts})
}

/* ---- Notifications ---- */

const seenKey = (did: string) => `horizon:refract-seen:${did}`
function noteSeen(did: string, at: unknown): string | undefined {
  const had = readLocal(seenKey(did))
  if (typeof at === 'string' && !Number.isNaN(Date.parse(at)) && !(had && Date.parse(had) >= Date.parse(at))) {
    writeLocal(seenKey(did), at)
    return at
  }
  return had
}

const readNotifications: Source['read'] = async cursor => {
  const body = await refractRead<Obj>('listNotifications', {limit: '50', ...(cursor ? {cursor} : {})})
  return {
    rows: list(body.notifications).flatMap(n => {
      const item = {...n, isRead: false}
      const t = timeOf(n.indexedAt)
      return Number.isNaN(t) || !validNotification(item) ? [] : [{t, key: `${String(n.uri)} ${String(n.reason)}`, item}]
    }),
    ...(typeof body.cursor === 'string' ? {cursor: body.cursor} : {}),
  }
}

async function notifications(did: string, q: URLSearchParams, stock: Stock): Promise<Response> {
  const from = q.get('cursor') ?? undefined
  const reasons = q.getAll('reasons')
  const s = sourceFor(`notifications ${did}`, !from, readNotifications)
  if (!from && !s.rows.length && !s.done) void more(s)
  const res = await stock()
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body || !Array.isArray(body.notifications)) return res
  const own = list(body.notifications)
  const seenAt = noteSeen(did, body.seenAt)
  const cold = !s.rows.length && !s.done && !s.prev
  const rows = await rowsFor(s, `notifications ${did} ${reasons.join()} `, {from, to: body.cursor as string | undefined, times: own.map(n => timeOf(n.indexedAt)).filter(t => !Number.isNaN(t))}, cold ? REFRACT_MORE.coldMs : REFRACT_MORE.waitMs)
  const had = new Set(own.map(n => `${String(n.uri)} ${String(n.reason)}`))
  const seen = seenAt ? Date.parse(seenAt) : 0
  const fresh = rows
    .filter(r => !had.has(r.key) && (!reasons.length || reasons.includes(String(r.item.reason))))
    .map(r => ({...r, item: {...r.item, isRead: r.t <= seen}}))
  return fresh.length ? json({...body, notifications: insert(own, fresh, n => timeOf(n.indexedAt))}) : res
}

async function unread(did: string, stock: Stock, send: Send): Promise<Response> {
  const count = async (seenAt: string) => Number((await refractRead<Obj>('getUnreadCount', {seenAt})).count) || 0
  const latestSeen = async () => {
    const res = await send('/xrpc/app.bsky.notification.listNotifications?limit=1')
    return noteSeen(did, res.ok ? (await bodyOf(res))?.seenAt : undefined)
  }
  const extra = (async () => {
    const known = readLocal(seenKey(did)) ?? (await latestSeen())
    if (!known) return 0
    const n = await count(known)
    if (!n) return 0
    /* They may have been seen on another device since. */
    const now = await latestSeen()
    return now && now !== known ? count(now) : n
  })()
  const [res, n] = await Promise.all([stock(), soon(extra, 3_000)])
  const body = n && res.ok ? await bodyOf(res) : undefined
  return body ? json({...body, count: (Number(body.count) || 0) + n!}) : res
}

/* ---- Reposts on a profile ---- */

const REPOST = 'app.bsky.feed.defs#reasonRepost'
const PIN = 'app.bsky.feed.defs#reasonPin'
const reasonOf = (v: Obj) => (isObj(v.reason) ? v.reason : undefined)
const itemTime = (v: Obj) => (reasonOf(v)?.$type === PIN ? Infinity : timeOf(reasonOf(v)?.indexedAt ?? (v.post as Obj | undefined)?.indexedAt))
/* The tabs that show reposts. */
const WITH_REPOSTS = new Set(['', 'posts_and_author_threads', 'posts_with_replies', 'posts_no_replies'])

async function withReposts(q: URLSearchParams, stock: Stock): Promise<Response> {
  const actor = q.get('actor') ?? ''
  const from = q.get('cursor') ?? undefined
  if (!WITH_REPOSTS.has(q.get('filter') ?? '') || Number(q.get('limit') ?? 50) < 10 || from?.startsWith(CURSOR) || knownAs(actor)) return stock()
  const s = sourceFor(`reposts ${actor}`, !from, async cursor => {
    const body = await refractRead<Obj>('getAuthorReposts', {actor, limit: '50', ...(cursor ? {cursor} : {})})
    return {
      rows: validItems(list(body.feed)).flatMap(item => {
        const t = itemTime(item)
        return Number.isNaN(t) || reasonOf(item)?.$type !== REPOST ? [] : [{t, key: String((item.post as Obj).uri), item}]
      }),
      ...(typeof body.cursor === 'string' ? {cursor: body.cursor} : {}),
    }
  })
  if (!from && !s.rows.length && !s.done) void more(s)
  const res = await stock()
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body || !Array.isArray(body.feed) || (typeof body.cursor === 'string' && body.cursor.startsWith(CURSOR))) return res
  const own = list(body.feed)
  const rows = await rowsFor(s, `reposts ${actor} ${q.get('filter') ?? ''} `, {from, to: body.cursor as string | undefined, times: own.map(itemTime).filter(t => Number.isFinite(t))})
  const had = new Set(own.filter(v => reasonOf(v)?.$type === REPOST).map(v => String((v.post as Obj).uri)))
  const fresh = rows.filter(r => !had.has(r.key))
  return fresh.length ? json({...body, feed: insert(own, fresh, itemTime)}) : res
}

/* ---- Posts left out inside other answers ---- */

const NOT_FOUND = 'app.bsky.feed.defs#notFoundPost'
const POST_VIEW = 'app.bsky.feed.defs#postView'

/** The posts a feed's replies are replying to. An author not met yet is only looked up, for the next time. */
async function withParents(res: Response): Promise<Response> {
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body) return res
  const gaps: {at: Obj; key: string; uri: string}[] = []
  for (const item of list(body.feed)) {
    if (!isObj(item.reply)) continue
    for (const key of ['root', 'parent']) {
      const ref = item.reply[key]
      if (isObj(ref) && ref.$type === NOT_FOUND && typeof ref.uri === 'string') gaps.push({at: item.reply, key, uri: ref.uri})
    }
  }
  if (!gaps.length) return res
  const known = gaps.filter(g => isNotedRestored(authorOf(g.uri)))
  const others = [...new Set(gaps.filter(g => !known.includes(g)).map(g => g.uri))].slice(0, 5)
  for (const uri of others) void refractPost(uri).catch(() => {})
  let changed = false
  await Promise.all(
    known.map(async g => {
      const post = await soon(refractPost(g.uri))
      if (!post) return
      g.at[g.key] = {...post, $type: POST_VIEW}
      changed = true
    }),
  )
  return changed ? json({...body, feed: validItems(list(body.feed))}) : res
}

async function bookmarks(stock: Stock): Promise<Response> {
  const res = await stock()
  const body = res.ok ? await bodyOf(res) : undefined
  if (!body || !Array.isArray(body.bookmarks)) return res
  let changed = false
  const all = await Promise.all(
    list(body.bookmarks).map(async b => {
      if (!isObj(b.item) || b.item.$type !== NOT_FOUND || typeof b.item.uri !== 'string') return b
      const post = await refractPost(b.item.uri).catch(() => undefined)
      if (!post) return b
      changed = true
      return {...b, item: {...post, $type: POST_VIEW, viewer: {...(isObj(post.viewer) ? post.viewer : {}), bookmarked: true}}}
    }),
  )
  return changed ? json({...body, bookmarks: all}) : res
}

/* ---- Writes the AppView keeps, and a reader who is one ---- */

const MUTES = /^\/xrpc\/app\.bsky\.graph\.(?:un)?muteActor$/

async function write(did: string, path: string, init: RequestInit, stock: Stock, send: Send): Promise<Response> {
  let sent: Obj | undefined
  try {
    const v: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : init.body instanceof Uint8Array ? JSON.parse(new TextDecoder().decode(init.body)) : undefined
    sent = isObj(v) ? v : undefined
  } catch {
    /* Not one of these. */
  }
  if (path === '/xrpc/app.bsky.notification.updateSeen') noteSeen(did, sent?.seenAt)
  if (!MUTES.test(path) || !isMember(did) || !knownAs(String(sent?.actor ?? ''))) return stock()
  const [res, prism] = await Promise.all([stock(), send(path, init, PRISM_SERVICE).catch(() => undefined)])
  return res.ok || !prism?.ok ? res : prism
}

/* Bluesky refuses everything an account it took down asks, so prism answers it where it can. */
async function ownRefused(did: string, res: Response): Promise<boolean> {
  if (res.status < 400 || res.status >= 500 || (await bodyOf(res))?.error !== 'AccountTakedown') return false
  return !!(await account(did))
}

const READ = /^\/xrpc\/(app\.bsky\.[A-Za-z.]+)(?:\?([^#]*))?$/
const FEEDS = new Set(['app.bsky.feed.getTimeline', 'app.bsky.feed.getFeed', 'app.bsky.feed.getListFeed', 'app.bsky.feed.getAuthorFeed'])
const wrapped = new WeakMap<object, Agent>()

/** The same agent (`withRefractReads` inside it), with the above put into its AppView reads. */
export function withRefractMore(agent: Agent): Agent {
  const known = wrapped.get(agent)
  if (known) return known
  const proxy = new Proxy(agent, {
    get(target, prop) {
      if (prop !== 'fetchHandler') {
        const value: unknown = Reflect.get(target, prop, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      return async (path: `/${string}`, init: RequestInit) => {
        const stock: Stock = () => target.fetchHandler(path, init)
        const did = target.did
        const named = new Headers(init?.headers).get('atproto-proxy')
        if (!did || getCurrentClients()?.did !== did || named === PRISM_SERVICE || !refractServed()) return stock()
        const send: Send = (p, i, service) => {
          const headers = new Headers(i?.headers ?? init?.headers)
          if (service) headers.set('atproto-proxy', service)
          return target.fetchHandler(p as `/${string}`, {...(i ?? {method: 'GET'}), headers})
        }
        if ((init?.method ?? 'GET').toUpperCase() !== 'GET') return write(did, path, init, stock, send)
        const m = READ.exec(path)
        if (!m) return stock()
        const method = m[1]!
        const q = new URLSearchParams(m[2] ?? '')
        const prismsOwn = async () => {
          const r = await send(path, undefined, PRISM_SERVICE).catch(() => undefined)
          if (!r?.ok) return undefined
          const body = await bodyOf(r)
          if (!body) return undefined
          tagReplies(body)
          return json(body)
        }
        if (isNotedRestored(did) && isMember(did)) {
          const r = await prismsOwn()
          if (r) return r
        }
        if (LISTS[method]) return lists(method, q, stock, send)
        if (method === 'app.bsky.feed.searchPosts') return searchPosts(q, stock)
        if (method === 'app.bsky.bookmark.getBookmarks') return bookmarks(stock)
        if (isMember(did)) {
          if (method === 'app.bsky.notification.listNotifications') return notifications(did, q, stock)
          /* Another AppView may count them itself. */
          if (method === 'app.bsky.notification.getUnreadCount' && (!named || named === `${BLUESKY_PROXY_DID}#bsky_appview`)) return unread(did, stock, send)
        }
        if (FEEDS.has(method)) {
          const res = await (method === 'app.bsky.feed.getAuthorFeed' ? withReposts(q, stock) : stock())
          if (res.ok) return withParents(res)
          return isMember(did) && method === 'app.bsky.feed.getTimeline' && (await ownRefused(did, res)) ? ((await prismsOwn()) ?? res) : res
        }
        return stock()
      }
    },
  })
  wrapped.set(agent, proxy)
  wrapped.set(proxy, proxy)
  return proxy
}
