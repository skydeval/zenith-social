import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

const ME = 'did:plc:me', GONE = 'did:plc:gone', OK = 'did:plc:ok'
const state = vi.hoisted(() => ({clients: undefined as unknown, features: ['refract', 'refract.search'] as string[]}))
vi.mock('#/horizon/routing/current-clients', () => ({getCurrentClients: () => state.clients, getCurrentDid: () => (state.clients as {did: string}).did}))
vi.mock('#/horizon/routing/features', () => ({servesFeature: (f: string) => state.features.includes(f)}))
vi.mock('#/horizon/routing/prism', () => ({PRISM_SERVICE: 'did:web:prism.test#bsky_appview'}))
vi.mock('#/horizon/private/adapt/pds', () => ({authorPdsUrl: async (did: string) => (did === OK ? 'https://pds.elsewhere.test' : 'https://one.community.test')}))

import {createLexClient} from '#/lib/lexClient'

import {app} from '../lexicons'
import {clearNotedRestored, isNotedRestored, noteRestored} from '#/horizon/refract/marker'
import {hostMatches, REFRACT_READ, resetRefractReads, withRefractReads} from '#/horizon/refract/reads'

const restored = {community: 'c', tier: 1}
const goneProfile = {did: GONE, handle: 'gone.test', displayName: 'Gone', restored}
const goneUri = `at://${GONE}/app.bsky.feed.post/1`, okUri = `at://${OK}/app.bsky.feed.post/1`
const CID = 'bafyreidfayvfuwqa7qlnopdjiqrxzs6blmoeu4rujcjtnci5beludirz2a', AT = '2026-12-01T00:00:00.000Z'
const gonePost = {$type: 'app.bsky.feed.defs#postView', uri: goneUri, cid: CID, author: goneProfile, record: {$type: 'app.bsky.feed.post', text: 'hi', createdAt: AT}, indexedAt: AT, restored}
const {$type: _, ...untagged} = {...gonePost, uri: okUri, author: {did: OK, handle: 'ok.test'}}
const J = (b: unknown, status = 200) => new Response(JSON.stringify(b), {status, headers: {'content-type': 'application/json'}})

let stockSeen: string[] = []
let prismSeen: string[] = []
let prism: (method: string, q: URLSearchParams) => Response
let stock: (method: string) => Response

function agent() {
  const target = {did: ME, fetchHandler: async (p: string) => (stockSeen.push(p), stock(p.slice(6).split('?')[0]!))}
  return withRefractReads(target)
}
const read = async (path: string) => {
  const r = await agent().fetchHandler(`/xrpc/${path}`)
  return {status: r.status, body: (await r.json()) as Record<string, never[]> & {did?: string; error?: string; cursor?: string}}
}

beforeEach(() => {
  resetRefractReads()
  clearNotedRestored()
  stockSeen = []
  prismSeen = []
  state.features = ['refract', 'refract.search']
  REFRACT_READ.againMs = 5
  state.clients = {
    did: ME,
    pdsClient: {
      agent: {
        fetchHandler: async (p: string, init: {headers: Record<string, string>}) => {
          expect(init.headers['atproto-proxy']).toBe('did:web:prism.test#bsky_appview')
          const [m, q] = p.slice('/xrpc/app.nearhorizon.refract.'.length).split('?')
          prismSeen.push(m!)
          return prism(m!, new URLSearchParams(q))
        },
      },
    },
  }
  stock = () => J({error: 'AccountTakedown', message: 'Account has been suspended'}, 400)
  prism = (m, q) => {
    if (m === 'getCommunities') return J({communities: [{pdsPatterns: ['*.community.test']}]})
    if (m === 'getAuthorFeed') return J({feed: [{post: gonePost}], cursor: 'L:next'})
    if (m === 'searchActorsTypeahead') return J({actors: [goneProfile]})
    return J({profiles: q.getAll('dids').includes(GONE) ? [goneProfile] : [], posts: q.getAll('uris').includes(goneUri) ? [gonePost] : [], pending: []})
  }
})
afterEach(() => vi.unstubAllGlobals())

describe('accounts Bluesky withholds and prism serves', () => {
  it('shows the profile Bluesky refused, then asks prism first', async () => {
    expect((await read(`app.bsky.actor.getProfile?actor=${GONE}`)).body.did).toBe(GONE)
    expect(stockSeen).toHaveLength(1)
    expect(isNotedRestored(GONE)).toBe(true)
    expect((await read('app.bsky.actor.getProfile?actor=gone.test')).body.did).toBe(GONE)
    expect(stockSeen).toHaveLength(1)
  })

  it('waits while prism is checking an account, and falls back to Bluesky’s answer when it has none', async () => {
    let n = 0
    prism = () => J(n++ ? {profiles: [goneProfile], posts: [], pending: []} : {profiles: [], posts: [], pending: [GONE]})
    expect((await read(`app.bsky.actor.getProfile?actor=${GONE}`)).body.did).toBe(GONE)
    resetRefractReads()
    prism = () => J({profiles: [], posts: [], pending: []})
    const r = await read(`app.bsky.actor.getProfile?actor=${GONE}`)
    expect([r.status, r.body.error]).toEqual([400, 'AccountTakedown'])
  })

  it('leaves a deactivated account, a failing Bluesky and an unserved reader alone', async () => {
    stock = () => J({error: 'AccountDeactivated', message: 'Account is deactivated'}, 400)
    expect((await read(`app.bsky.actor.getProfile?actor=${GONE}`)).body.error).toBe('AccountDeactivated')
    stock = () => J({error: 'InternalServerError'}, 502)
    expect((await read(`app.bsky.actor.getProfile?actor=${GONE}`)).status).toBe(502)
    state.features = []
    stock = () => J({error: 'AccountTakedown'}, 400)
    expect((await read(`app.bsky.actor.getProfile?actor=${GONE}`)).status).toBe(400)
    expect(prismSeen).toEqual([])
  })

  it('fills in left-out posts in order, asking only about authors prism could serve', async () => {
    stock = () => J({posts: [{uri: okUri, cid: 'k'}]})
    const other = `at://${OK}/app.bsky.feed.post/deleted`
    const r = await read(`app.bsky.feed.getPosts?uris=${goneUri}&uris=${other}&uris=${okUri}`)
    expect(r.body.posts!.map((p: {uri: string}) => p.uri)).toEqual([goneUri, okUri])
    resetRefractReads()
    prismSeen = []
    await read(`app.bsky.feed.getPosts?uris=${other}`)
    expect(prismSeen).not.toContain('fill')
  })

  it('reads the profile’s posts from prism, later pages too', async () => {
    noteRestored(GONE)
    const r = await read(`app.bsky.feed.getAuthorFeed?actor=${GONE}&filter=posts_and_replies_only`)
    expect(r.body.feed).toHaveLength(1)
    expect(r.body.cursor).toBe('refract:L:next')
    await read(`app.bsky.feed.getAuthorFeed?actor=${GONE}&cursor=${encodeURIComponent(r.body.cursor!)}`)
    expect(stockSeen).toEqual([])
  })

  it('gives the app’s own client a page it takes, whatever one post looks like', async () => {
    noteRestored(GONE)
    const reply = {...gonePost, uri: `at://${GONE}/app.bsky.feed.post/2`}
    prism = () => J({feed: [{post: gonePost}, {post: reply, reply: {root: untagged, parent: untagged}}, {post: {...gonePost, author: {handle: 'x'}}}, {post: reply, reply: {root: {odd: 1}, parent: untagged}}]})
    const client = createLexClient(agent() as never)
    const {feed} = (await client.call(app.bsky.feed.getAuthorFeed, {actor: GONE} as never)) as unknown as {feed: {post: {uri: string}; reply?: {parent: {$type: string; uri: string}}}[]}
    expect(feed.map((i) => i.post.uri)).toEqual([goneUri, reply.uri, reply.uri])
    expect(feed[1]!.reply!.parent).toMatchObject({$type: 'app.bsky.feed.defs#postView', uri: okUri})
    expect(feed[2]!.reply).toBeUndefined()
  })

  it('adds them to search, an exact handle first', async () => {
    stock = () => J({actors: [{did: OK, handle: 'ok.test'}]})
    const dids = async (q: string) => (await read(`app.bsky.actor.searchActorsTypeahead?q=${q}&limit=8`)).body.actors!.map((a: {did: string}) => a.did)
    expect(await dids('go')).toEqual([OK, GONE])
    expect(await dids('gone.test')).toEqual([GONE, OK])
  })

  it('leaves prism alone for a while after it is busy', async () => {
    prism = () => J({error: 'UpstreamFailure'}, 503)
    await read(`app.bsky.actor.getProfile?actor=${GONE}`)
    await read(`app.bsky.actor.getProfile?actor=${GONE}`)
    expect(prismSeen).toHaveLength(1)
  })

  it('matches hosts as prism does', () => {
    expect(hostMatches('a.x.test', ['*.x.test'])).toBe(true)
    expect(hostMatches('x.test', ['*.x.test'])).toBe(false)
    expect(hostMatches('ax.test', ['*.x.test'])).toBe(false)
  })
})
