import {beforeEach, describe, expect, it, vi} from 'vitest'

const ME = 'did:plc:me', GONE = 'did:plc:gone', OK = 'did:plc:ok', BAD = 'did:plc:blocker'
const state = vi.hoisted(() => ({clients: undefined as unknown, member: true, features: '', local: new Map<string, string>()}))
vi.mock('#/horizon/routing/current-clients', () => ({getCurrentClients: () => state.clients, getCurrentDid: () => 'did:plc:me'}))
vi.mock('#/horizon/routing/features', () => ({servesFeature: (f: string) => state.features === 'all' || !/engagement|searchPosts/.test(f)}))
vi.mock('#/horizon/routing/membership', () => ({getMembership: () => (state.member ? 'member' : 'nonmember')}))
vi.mock('#/horizon/routing/prism', () => ({PRISM_SERVICE: 'did:web:prism.test#bsky_appview'}))
vi.mock('#/horizon/private/adapt/pds', () => ({authorPdsUrl: async () => 'https://one.community.test'}))
vi.mock('#/horizon/mutes/cache', () => ({getMuteCache: () => undefined}))
vi.mock('#/horizon/session/local-store', () => ({readLocal: (k: string) => state.local.get(k), writeLocal: (k: string, v?: string) => void (v === undefined ? state.local.delete(k) : state.local.set(k, v))}))

import {createLexClient} from '#/lib/lexClient'
import {clearNotedRestored, isNotedRestored, noteRestored} from '#/horizon/refract/marker'
import {REFRACT_MORE, resetRefractMore, withRefractMore} from '#/horizon/refract/more'
import {resetRefractReads, withRefractReads} from '#/horizon/refract/reads'

import {app} from '../lexicons'

const PRISM = 'did:web:prism.test#bsky_appview', BSKY = 'did:web:api.bsky.app#bsky_appview'
const CID = 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a'
const restored = {community: 'c', tier: 1}
const at = (n: number) => new Date(Date.UTC(2026, 11, 1, n)).toISOString()
const who = (did: string, extra = {}) => ({did, handle: `${did.slice(8)}.test`, ...extra})
const gone = who(GONE, {restored})
const post = (author: {did: string}, rkey: string, n = 0, extra = {}) => ({
  $type: 'app.bsky.feed.defs#postView', uri: `at://${author.did}/app.bsky.feed.post/${rkey}`, cid: CID, author,
  record: {$type: 'app.bsky.feed.post', text: rkey, createdAt: at(n)}, indexedAt: at(n), ...extra,
})
const gonePost = post(gone, '1', 1, {restored})
const note = (author: {did: string}, reason: string, rkey: string, n: number) => ({
  uri: `at://${author.did}/app.bsky.feed.${reason}/${rkey}`, cid: CID, author, reason, reasonSubject: `at://${ME}/app.bsky.feed.post/m`,
  record: {$type: `app.bsky.feed.${reason}`, createdAt: at(n), subject: {uri: `at://${ME}/app.bsky.feed.post/m`, cid: CID}}, indexedAt: at(n),
})
const J = (b: unknown, status = 200) => new Response(JSON.stringify(b), {status, headers: {'content-type': 'application/json'}})

type Answer = (q: URLSearchParams, body?: string) => unknown
/* By service and method; anything unnamed is a 501. */
let bsky: Record<string, Answer>, prism: Record<string, Answer>, pds: Record<string, Answer>
let seen: string[] = []
const serve = (where: string, from: Record<string, Answer>, path: string, init?: RequestInit) => {
  const [m, q] = path.slice('/xrpc/'.length).split('?')
  seen.push(`${where} ${m}`)
  const out = from[m!]?.(new URLSearchParams(q), init?.body as string) ?? J({error: 'NotImplemented'}, 501)
  return out instanceof Response ? out : J(out)
}
const handler = async (path: string, init?: RequestInit) => {
  const to = new Headers(init?.headers).get('atproto-proxy')
  return to === PRISM ? serve('prism', prism, path, init) : to ? serve('bsky', bsky, path, init) : serve('pds', pds, path, init)
}
const client = () => createLexClient(withRefractMore(withRefractReads({did: ME, fetchHandler: handler} as never)) as never, {service: BSKY as never})
const call = async <T,>(method: unknown, params: unknown) => (await client().call(method as never, params as never)) as T
const R = 'app.nearhorizon.refract.'

beforeEach(() => {
  resetRefractReads()
  resetRefractMore()
  clearNotedRestored()
  state.local.clear()
  state.member = true
  state.features = ''
  seen = []
  state.clients = {did: ME, pdsClient: {agent: {fetchHandler: handler}}}
  const known: Record<string, unknown> = {[OK]: who(OK, {viewer: {following: `at://${ME}/app.bsky.graph.follow/1`}}), [BAD]: who(BAD, {viewer: {blockedBy: true}})}
  bsky = {
    'app.bsky.actor.getProfiles': (q) => ({profiles: q.getAll('actors').flatMap((d) => known[d] ?? [])}),
    'app.bsky.feed.getPosts': (q) => ({posts: q.getAll('uris').filter((u) => u.includes(OK)).map(() => post(who(OK), 'q'))}),
  }
  prism = {
    [`${R}fill`]: (q) => ({profiles: q.getAll('dids').includes(GONE) ? [gone] : [], posts: q.getAll('uris').includes(gonePost.uri) ? [gonePost] : [], pending: []}),
    [`${R}getCommunities`]: () => ({communities: [{pdsPatterns: ['*.community.test']}]}),
    [`${R}listNotifications`]: () => ({notifications: []}),
    [`${R}getAuthorReposts`]: () => ({feed: []}),
  }
  pds = {}
})

describe('taking part as though there were no ban', () => {
  it('lists who follows them from prism, as the reader sees each, blocks and gone accounts left out', async () => {
    noteRestored(GONE)
    prism['app.bsky.graph.getFollowers'] = (q) => ({subject: gone, followers: q.get('cursor') ? [gone] : [who(OK), who(BAD), who('did:plc:deleted')], cursor: q.get('cursor') ? undefined : 'C:2'})
    const a = await call<{followers: {did: string; viewer?: {following?: string}}[]; cursor: string}>(app.bsky.graph.getFollowers, {actor: GONE})
    expect(a.followers.map((f) => f.did)).toEqual([OK])
    expect(a.followers[0]!.viewer?.following).toContain('follow/1')
    const b = await call<{followers: {did: string}[]}>(app.bsky.graph.getFollowers, {actor: GONE, cursor: a.cursor})
    expect(b.followers.map((f) => f.did)).toEqual([GONE])
    expect(seen).not.toContain('bsky app.bsky.graph.getFollowers')
  })

  it('lists who liked and quoted their post, also when it opens before they were ever met', async () => {
    bsky['app.bsky.feed.getLikes'] = (q) => ({uri: q.get('uri'), likes: []})
    prism['app.bsky.feed.getLikes'] = (q) => ({uri: q.get('uri'), likes: [{createdAt: at(1), indexedAt: at(1), actor: who(OK)}]})
    prism['app.bsky.feed.getQuotes'] = (q) => ({uri: q.get('uri'), posts: [post(who(OK), 'q'), post(who('did:plc:deleted'), 'x')]})
    const likes = await call<{likes: {actor: {did: string}}[]}>(app.bsky.feed.getLikes, {uri: gonePost.uri})
    expect(likes.likes.map((l) => l.actor.did)).toEqual([OK])
    const quotes = await call<{posts: {uri: string}[]}>(app.bsky.feed.getQuotes, {uri: gonePost.uri})
    expect(quotes.posts).toHaveLength(1)
  })

  it('leaves an ordinary account’s lists to Bluesky', async () => {
    bsky['app.bsky.graph.getFollowers'] = () => ({subject: who(OK), followers: []})
    await call(app.bsky.graph.getFollowers, {actor: OK})
    expect(seen).toEqual(['bsky app.bsky.graph.getFollowers'])
  })

  it('puts what they did into the notifications by time, page by page, once each, read when seen', async () => {
    const pages: Record<string, unknown> = {
      '': {notifications: [{...note(who(OK), 'like', 'a', 20), isRead: false}, {...note(who(OK), 'like', 'b', 10), isRead: true}], cursor: 'p2', seenAt: at(12)},
      p2: {notifications: [{...note(who(OK), 'like', 'c', 5), isRead: true}], seenAt: at(12)},
    }
    bsky['app.bsky.notification.listNotifications'] = (q) => pages[q.get('cursor') ?? '']
    prism[`${R}listNotifications`] = () => ({notifications: [note(gone, 'like', '1', 22), note(gone, 'repost', '2', 11), note(gone, 'like', '3', 7), note(gone, 'like', '4', 1)]})
    type Page = {notifications: {uri: string; isRead: boolean}[]; cursor?: string}
    const ids = (p: Page) => p.notifications.map((n) => `${n.uri.split('/').at(-1)}${n.isRead ? '' : '*'}`)
    const first = await call<Page>(app.bsky.notification.listNotifications, {limit: 50})
    expect(ids(first)).toEqual(['1*', 'a*', '2', 'b'])
    expect(ids(await call<Page>(app.bsky.notification.listNotifications, {limit: 50, cursor: first.cursor}))).toEqual(['3', 'c', '4'])
    expect(ids(await call<Page>(app.bsky.notification.listNotifications, {limit: 50, reasons: ['repost']}))).toContain('2')
  })

  it('keeps their notification in the list when prism answers slowly, from a cold start and on every read after', async () => {
    Object.assign(REFRACT_MORE, {waitMs: 5, coldMs: 300, headMs: 10_000})
    let slow = 60
    const agent = (state.clients as {pdsClient: {agent: {fetchHandler: typeof handler}}}).pdsClient.agent
    agent.fetchHandler = async (path, init) => {
      if (path.includes(`${R}listNotifications`)) await new Promise((r) => setTimeout(r, slow))
      return handler(path, init)
    }
    bsky['app.bsky.notification.listNotifications'] = () => ({notifications: [{...note(who(OK), 'follow', 'a', 20), isRead: true}], cursor: 'p2', seenAt: at(30)})
    prism[`${R}listNotifications`] = () => ({notifications: [note(gone, 'like', '1', 22)]})
    const uris = async (p: object = {}) => (await call<{notifications: {uri: string}[]}>(app.bsky.notification.listNotifications, {limit: 50, ...p})).notifications.map((n) => n.uri.split('/').at(-1))
    /* Opened fresh: prism slower than the usual wait, the like still comes. */
    expect(await uris()).toEqual(['1', 'a'])
    /* Read again once what prism sent is old: still there while prism answers, in All as in Likes. */
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 20_000)
    slow = 200
    expect(await uris()).toEqual(['1', 'a'])
    clock.mockReturnValue(now + 40_000)
    expect(await uris({reasons: ['like']})).toContain('1')
    clock.mockReturnValue(now + 60_000)
    expect(await uris()).toEqual(['1', 'a'])
    clock.mockRestore()
    Object.assign(REFRACT_MORE, {waitMs: 700, coldMs: 3_000})
  })

  it('still shows notifications when prism’s can’t be read, or hold something odd', async () => {
    bsky['app.bsky.notification.listNotifications'] = () => ({notifications: [{...note(who(OK), 'like', 'a', 20), isRead: false}]})
    prism[`${R}listNotifications`] = () => ({notifications: [{uri: 'x', indexedAt: at(21)}]})
    const got = await call<{notifications: unknown[]}>(app.bsky.notification.listNotifications, {})
    expect(got.notifications).toHaveLength(1)
    resetRefractMore()
    prism[`${R}listNotifications`] = () => J({error: 'UpstreamFailure'}, 503)
    expect((await call<{notifications: unknown[]}>(app.bsky.notification.listNotifications, {})).notifications).toHaveLength(1)
  })

  it('counts theirs as unread, from when the reader last looked on any device', async () => {
    let seenAt = at(3)
    const asked: string[] = []
    bsky['app.bsky.notification.getUnreadCount'] = () => ({count: 2})
    bsky['app.bsky.notification.listNotifications'] = () => ({notifications: [], seenAt})
    prism[`${R}getUnreadCount`] = (q) => (asked.push(q.get('seenAt')!), {count: q.get('seenAt')! >= at(9) ? 0 : 4})
    const count = async () => (await call<{count: number}>(app.bsky.notification.getUnreadCount, {})).count
    expect(await count()).toBe(6)
    seenAt = at(9)
    expect(await count()).toBe(2)
    expect(asked).toEqual([at(3), at(3), at(9)])
    state.member = false
    expect(await count()).toBe(2)
  })

  it('shows reposts of their posts on the reposter’s profile, in their place', async () => {
    const reason = (n: number) => ({$type: 'app.bsky.feed.defs#reasonRepost', by: who(OK), indexedAt: at(n)})
    bsky['app.bsky.feed.getAuthorFeed'] = () => ({feed: [{post: post(who(OK), 'new', 9)}, {post: post(who(OK), 'old', 3)}], cursor: 'n'})
    prism[`${R}getAuthorReposts`] = () => ({feed: [{post: gonePost, reason: reason(6)}, {post: post(gone, '0', 0, {restored}), reason: reason(1)}]})
    const {feed} = await call<{feed: {post: {record: {text: string}}}[]}>(app.bsky.feed.getAuthorFeed, {actor: OK, limit: 30, filter: 'posts_and_author_threads'})
    expect(feed.map((i) => i.post.record.text)).toEqual(['new', '1', 'old'])
  })

  it('shows a saved post of theirs, and the post a reply in a feed answers', async () => {
    const missing = {$type: 'app.bsky.feed.defs#notFoundPost', uri: gonePost.uri, notFound: true}
    bsky['app.bsky.bookmark.getBookmarks'] = () => ({bookmarks: [{subject: {uri: gonePost.uri, cid: CID}, createdAt: at(1), item: missing}]})
    const saved = await call<{bookmarks: {item: {uri: string; viewer: {bookmarked: boolean}}}[]}>(app.bsky.bookmark.getBookmarks, {})
    expect(saved.bookmarks[0]!.item).toMatchObject({cid: CID, viewer: {bookmarked: true}})
    bsky['app.bsky.feed.getTimeline'] = () => ({feed: [{post: post(who(OK), 'r', 2), reply: {root: missing, parent: missing}}]})
    const home = await call<{feed: {reply: {parent: {$type: string}}}[]}>(app.bsky.feed.getTimeline, {})
    expect(home.feed[0]!.reply.parent.$type).toBe('app.bsky.feed.defs#postView')
  })

  it('knows an outsider’s own like and follow of them from their own records', async () => {
    state.member = false
    prism[`${R}fill`] = () => ({servedAs: 'visitor', profiles: [structuredClone(gone)], posts: [structuredClone(gonePost)], pending: []})
    pds['com.atproto.repo.listRecords'] = (q) => {
      const c = q.get('collection')!
      const subject = c.endsWith('.like') ? {uri: gonePost.uri, cid: CID} : c.endsWith('.follow') ? GONE : undefined
      return {records: subject ? [{uri: `at://${ME}/${c}/3k`, cid: CID, value: {subject}}] : []}
    }
    bsky['app.bsky.feed.getPosts'] = () => ({posts: []})
    const {posts} = await call<{posts: {viewer: {like: string; repost?: string}; author: {viewer: {following: string}}}[]}>(app.bsky.feed.getPosts, {uris: [gonePost.uri]})
    expect(posts[0]!.viewer.like).toContain('/app.bsky.feed.like/3k')
    expect(posts[0]!.viewer.repost).toBeUndefined()
    expect(posts[0]!.author.viewer.following).toContain('/app.bsky.graph.follow/3k')
  })

  it('tells prism of a mute of them as well, and only of them', async () => {
    noteRestored(GONE)
    const muted: string[] = []
    bsky['app.bsky.graph.muteActor'] = () => ({})
    prism['app.bsky.graph.muteActor'] = (_q, b) => (muted.push(b!), {})
    const agent = withRefractMore(withRefractReads({did: ME, fetchHandler: handler} as never)) as unknown as {fetchHandler: typeof handler}
    const mute = (actor: string) => agent.fetchHandler('/xrpc/app.bsky.graph.muteActor', {method: 'POST', headers: {'atproto-proxy': BSKY, 'content-type': 'application/json'}, body: JSON.stringify({actor})})
    await mute(OK)
    await mute(GONE)
    expect(muted).toEqual([JSON.stringify({actor: GONE})])
  })

  it('answers a reader who is one from prism', async () => {
    const refused = () => J({error: 'AccountTakedown', message: 'Account is suspended'}, 400)
    bsky['app.bsky.feed.getTimeline'] = refused
    bsky['app.bsky.notification.getUnreadCount'] = refused
    prism[`${R}fill`] = () => ({profiles: [who(ME, {restored})], posts: [], pending: []})
    prism['app.bsky.feed.getTimeline'] = () => ({feed: [{post: post(who(OK), 't', 2)}]})
    prism['app.bsky.notification.getUnreadCount'] = () => ({count: 3})
    expect((await call<{feed: unknown[]}>(app.bsky.feed.getTimeline, {})).feed).toHaveLength(1)
    expect((await call<{count: number}>(app.bsky.notification.getUnreadCount, {})).count).toBe(3)
  })

  it('asks prism first from the start once an account was met, the next time too', async () => {
    bsky['app.bsky.actor.getProfile'] = () => J({error: 'AccountTakedown', message: 'x'}, 400)
    await call(app.bsky.actor.getProfile, {actor: GONE})
    resetRefractReads()
    clearNotedRestored()
    seen = []
    await call(app.bsky.actor.getProfile, {actor: 'gone.test'})
    expect(isNotedRestored(GONE)).toBe(true)
    expect(seen).toEqual([`prism ${R}fill`])
  })

  it('puts them among who liked, followed and quoted anyone, once each, only while prism offers it', async () => {
    const uri = `at://${OK}/app.bsky.feed.post/1`
    const like = (did: string, n: number) => ({actor: who(did), createdAt: at(n), indexedAt: at(n)})
    bsky['app.bsky.feed.getLikes'] = (q) => ({uri, likes: q.get('cursor') ? [like(OK, 2)] : [like(BAD, 9), like(OK, 5)], cursor: q.get('cursor') ? undefined : 'p2'})
    bsky['app.bsky.graph.getFollowers'] = (q) => ({subject: who(OK), followers: q.get('cursor') ? [who(OK)] : [who(BAD)], cursor: q.get('cursor') ? undefined : 'p2'})
    const item = (n: number) => ({uri: `at://${GONE}/app.bsky.feed.like/${n}`, indexedAt: at(n), actor: gone})
    prism[`${R}getEngagement`] = (q) => ({items: [item(q.get('kind') === 'like' ? 7 : 1)], withheld: []})
    type Likes = {likes: {actor: {did: string}}[]; cursor?: string}
    const likes = async (cursor?: string) => (await call<Likes>(app.bsky.feed.getLikes, {uri, ...(cursor ? {cursor} : {})})).likes.map((l) => l.actor.did)
    expect(await likes()).toEqual([BAD, OK])
    expect(seen).not.toContain(`prism ${R}getEngagement`)
    state.features = 'all'
    expect(await likes()).toEqual([BAD, GONE, OK])
    expect(await likes('p2')).toEqual([OK])
    const followers = async (cursor?: string) => (await call<{followers: {did: string}[]}>(app.bsky.graph.getFollowers, {actor: OK, ...(cursor ? {cursor} : {})})).followers.map((f) => f.did)
    expect(await followers()).toEqual([GONE, BAD])
    expect(await followers('p2')).toEqual([OK])
  })

  it('finds their posts by text, the latest by time, and all of one account’s', async () => {
    state.features = 'all'
    bsky['app.bsky.feed.searchPosts'] = () => ({posts: [post(who(OK), 'new', 9), post(who(OK), 'old', 3)], cursor: 'p2'})
    prism[`${R}searchPosts`] = () => ({posts: [post(gone, 'mid', 6, {restored}), post(gone, 'ancient', 1, {restored})]})
    const texts = async (p: object) => (await call<{posts: {record: {text: string}}[]}>(app.bsky.feed.searchPosts, {q: 'x', ...p})).posts.map((x) => x.record.text)
    expect(await texts({sort: 'latest'})).toEqual(['new', 'mid', 'old'])
    expect(await texts({sort: 'top'})).toEqual(expect.arrayContaining(['new', 'old', 'mid', 'ancient']))
    noteRestored(GONE)
    expect(await texts({author: GONE})).toEqual(['mid', 'ancient'])
    prism[`${R}searchPosts`] = () => J({error: 'InvalidRequest'}, 400)
    resetRefractMore()
    expect(await texts({sort: 'latest'})).toEqual(['new', 'old'])
  })

  it('waits for a slow search of theirs, longer when there is nothing else to show, and asks only prism about one of them', async () => {
    state.features = 'all'
    Object.assign(REFRACT_MORE, {waitMs: 5, searchMs: 80, emptyMs: 300})
    let slow = 40
    const agent = (state.clients as {pdsClient: {agent: {fetchHandler: typeof handler}}}).pdsClient.agent
    agent.fetchHandler = async (path, init) => {
      if (path.includes('searchPosts')) await new Promise((r) => setTimeout(r, slow))
      return handler(path, init)
    }
    prism[`${R}searchPosts`] = () => ({posts: [post(gone, 'mid', 6, {restored})]})
    const texts = async (p: object) => (await call<{posts: {record: {text: string}}[]}>(app.bsky.feed.searchPosts, {q: 'x', ...p})).posts.map((x) => x.record.text)
    bsky['app.bsky.feed.searchPosts'] = () => ({posts: [post(who(OK), 'new', 9)]})
    for (const sort of ['latest', 'top']) expect(await texts({sort})).toEqual(['new', 'mid'])
    slow = 150
    bsky['app.bsky.feed.searchPosts'] = () => ({posts: []})
    resetRefractMore()
    for (const sort of ['latest', 'top']) expect(await texts({sort})).toEqual(['mid'])
    noteRestored(GONE)
    bsky['app.bsky.actor.getProfile'] = () => J({error: 'AccountTakedown'}, 400)
    await call(app.bsky.actor.getProfile, {actor: GONE})
    seen = []
    expect(await texts({q: 'from:gone.test x'})).toEqual(['mid'])
    expect(seen).toEqual([`prism ${R}searchPosts`])
  })
})
