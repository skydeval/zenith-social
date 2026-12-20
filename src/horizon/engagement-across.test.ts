import {afterEach, describe, expect, it, vi} from 'vitest'

import type {Bridge} from './bridge'
import {canReadAcross, likedByAcross, quotesAcross} from './engagement-across'

const URI = 'at://did:plc:a/app.bsky.feed.post/p'
const person = (id: string) => ({did: `did:plc:${id}`, handle: `${id}.test`})
const quote = (id: string) => ({uri: `at://did:plc:${id}/app.bsky.feed.post/q`, cid: id, author: person(id), record: {text: id}})

function setup(answer: unknown, viewers: Record<string, object>, posts: unknown[] = []) {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => ({ok: true, json: async () => answer}))
  vi.stubGlobal('fetch', fetched)
  const sizes: number[] = []
  const call = async (_m: unknown, p: {actors?: string[]; uris?: string[]}) => {
    if (p.uris) return {posts}
    sizes.push(p.actors!.length)
    return {profiles: p.actors!.map((did) => ({did, viewer: viewers[did]}))}
  }
  return {bridge: {clients: {did: 'did:plc:me', appviewClient: {call}}} as unknown as Bridge, fetched, sizes}
}
afterEach(() => vi.unstubAllGlobals())

describe('likes, reposts and quotes past a block', () => {
  it('keeps a blocked account, with the block on it, and asks signed out', async () => {
    const f = setup({likes: [{actor: person('b')}, {actor: person('c')}], cursor: 'n'}, {'did:plc:b': {blockedBy: true}, 'did:plc:c': {following: 'at://f'}})
    const page = await likedByAcross(f.bridge, URI)
    expect(page.items.map((p) => p.viewer)).toEqual([{blockedBy: true}, {following: 'at://f'}])
    expect(page.cursor).toBe('n')
    expect(f.fetched.mock.calls[0]![0]).toContain('https://public.api.bsky.app/xrpc/app.bsky.feed.getLikes?')
    expect(f.fetched.mock.calls[0]![1]).toBeUndefined()
  })

  it('asks for at most 25 accounts at once', async () => {
    const f = setup({likes: Array.from({length: 50}, (_, i) => ({actor: person(`x${i}`)}))}, {})
    expect((await likedByAcross(f.bridge, URI)).items).toHaveLength(50)
    expect(f.sizes).toEqual([25, 25])
  })

  it('marks only a quote across a block, and prefers the reader’s own copy of the rest', async () => {
    const mine = {...quote('c'), viewer: {like: 'at://l'}}
    const f = setup({posts: [quote('b'), quote('c')]}, {'did:plc:b': {blocking: 'at://b'}}, [mine])
    const {feed} = await quotesAcross(f.bridge, URI)
    expect(feed.map((i) => (i as {acrossBlock?: boolean}).acrossBlock)).toEqual([true, undefined])
    expect(feed[1]!.post).toBe(mine)
  })

  it('never asks Bluesky about a kryphocron post', async () => {
    const k = 'at://did:plc:a/tools.kryphocron.feed.postPrivate/k'
    const f = setup({likes: []}, {})
    expect(canReadAcross(k)).toBe(false)
    await expect(likedByAcross(f.bridge, k)).rejects.toThrow()
    expect(f.fetched).not.toHaveBeenCalled()
  })
})
