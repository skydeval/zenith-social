import {lexParse, lexStringify} from '@atproto/lex'
import {describe, expect, it, vi} from 'vitest'

import {EDIT_WINDOW_MS, editTimeLeft, keepFacets, MIN_ACCOUNT_AGE_MS, savePostEdit} from './post-edit'

const ME = 'did:plc:aaaa'
const URI = `at://${ME}/app.bsky.feed.post/3kabc`
const post = (over: Record<string, unknown> = {}) =>
  ({uri: URI, cid: 'cid-1', indexedAt: new Date(1_000_000).toISOString(), record: {text: 'hello', createdAt: new Date(1_000_000).toISOString()}, author: {did: ME, handle: 'a.test'}, ...over}) as never

describe('editTimeLeft', () => {
  it('counts down five minutes from indexing, for your own public post', () => {
    expect(editTimeLeft(post(), ME, 1_000_000 + 60_000)).toBe(EDIT_WINDOW_MS - 60_000)
  })
  it('is 0 once edited, too late, not yours, or not public', () => {
    expect(editTimeLeft(post({editedAt: 'x'}), ME, 1_000_000)).toBe(0)
    expect(editTimeLeft(post(), ME, 1_000_000 + EDIT_WINDOW_MS + 1)).toBe(0)
    expect(editTimeLeft(post(), 'did:plc:other', 1_000_000)).toBe(0)
    expect(editTimeLeft(post({uri: `at://${ME}/app.nearhorizon.private.post/3k`}), ME, 1_000_000)).toBe(0)
  })
})

describe('savePostEdit', () => {
  it('changes only text, facets and alt text, and writes against the version read', async () => {
    const original = {
      $type: 'app.bsky.feed.post',
      text: 'hello https://example.com',
      facets: [{index: {byteStart: 6, byteEnd: 25}, features: [{$type: 'app.bsky.richtext.facet#link', uri: 'https://example.com'}]}],
      createdAt: '2026-12-05T00:00:00.000Z',
      langs: ['en'],
      reply: {root: {uri: 'at://x/app.bsky.feed.post/r', cid: 'r'}, parent: {uri: 'at://x/app.bsky.feed.post/p', cid: 'p'}},
      embed: {$type: 'app.bsky.embed.images', images: [{alt: 'old', image: {ref: 'blob'}, aspectRatio: {width: 1, height: 1}}]},
    }
    const calls: {method: string; input: Record<string, unknown>}[] = []
    const pdsClient = {
      call: vi.fn(async (method: {$type?: string; nsid?: string} | unknown, input: Record<string, unknown>) => {
        const name = JSON.stringify(method).includes('putRecord') || 'record' in input ? 'put' : 'get'
        calls.push({method: name, input})
        return name === 'get' ? {value: structuredClone(original), cid: 'cid-1'} : {cid: 'cid-2'}
      }),
    }
    const appviewClient = {}
    const out = await savePostEdit({pdsClient, appviewClient} as never, post(), {text: 'well hello https://example.com', alts: ['new alt']})
    const put = calls.find((c) => c.method === 'put')!.input as {record: Record<string, unknown>; swapRecord: string}
    expect(put.swapRecord).toBe('cid-1')
    expect(put.record.text).toBe('well hello https://example.com')
    /* The post's own link, moved to where it now sits. */
    expect(put.record.facets).toEqual([{index: {byteStart: 11, byteEnd: 30}, features: [{$type: 'app.bsky.richtext.facet#link', uri: 'https://example.com'}]}])
    expect(put.record.createdAt).toBe(original.createdAt)
    expect(put.record.reply).toEqual(original.reply)
    expect(put.record.langs).toEqual(['en'])
    const img = (put.record.embed as {images: {alt: string; image: unknown; aspectRatio: unknown}[]}).images[0]!
    expect(img.alt).toBe('new alt')
    expect(img.image).toEqual({ref: 'blob'})
    expect(img.aspectRatio).toEqual({width: 1, height: 1})
    expect(out.cid).toBe('cid-2')
  })

  it('keeps a picture’s blob ref intact (it was saved as "[object Object]")', async () => {
    const link = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku'
    const json = JSON.stringify({
      $type: 'app.bsky.feed.post',
      text: 'a picture',
      createdAt: '2026-12-05T00:00:00.000Z',
      embed: {$type: 'app.bsky.embed.images', images: [{alt: '', image: {$type: 'blob', ref: {$link: link}, mimeType: 'image/jpeg', size: 1234}}]},
    })
    let put: Record<string, unknown> | undefined
    const pdsClient = {
      call: vi.fn(async (_m: unknown, input: Record<string, unknown>) => {
        if ('record' in input) {
          put = input.record as Record<string, unknown>
          return {cid: 'cid-2'}
        }
        /* As the lex client hands it over: the ref is a CID object. */
        return {value: lexParse(json), cid: 'cid-1'}
      }),
    }
    await savePostEdit({pdsClient, appviewClient: {}} as never, post(), {text: 'a picture, edited', alts: ['alt']})
    const sent = JSON.parse(lexStringify(put as never)) as {embed: {images: {alt: string; image: {ref: {$link: string}}}[]}}
    expect(sent.embed.images[0]!.image.ref.$link).toBe(link)
    expect(sent.embed.images[0]!.alt).toBe('alt')
  })

  it('refuses when the post changed since it was opened', async () => {
    const pdsClient = {call: vi.fn(async () => ({value: {text: 'x', createdAt: 'y'}, cid: 'cid-other'}))}
    await expect(savePostEdit({pdsClient, appviewClient: {}} as never, post(), {text: 'new', alts: []})).rejects.toMatchObject({reason: 'changed'})
  })
})

describe('links, mentions and tags in a Bluesky edit', () => {
  const link = (start: number, end: number, uri: string) => ({index: {byteStart: start, byteEnd: end}, features: [{$type: 'app.bsky.richtext.facet#link', uri}]})
  const tag = (start: number, end: number, t: string) => ({index: {byteStart: start, byteEnd: end}, features: [{$type: 'app.bsky.richtext.facet#tag', tag: t}]})

  it('keeps them, moved to where they now sit', () => {
    const old = 'see example.com/long... #zen'
    const facets = [link(4, 22, 'https://example.com/long/path'), tag(23, 27, 'zen')]
    const text = 'oh, do see example.com/long... #zen'
    const kept = keepFacets(old, facets, text, [link(11, 27, 'https://example.com/long'), tag(30, 34, 'zen')])!
    expect(kept.map((f) => f.index)).toEqual([{byteStart: 11, byteEnd: 29}, {byteStart: 30, byteEnd: 34}])
    expect(kept[0]!.features).toEqual(facets[0]!.features)
  })

  it('counts bytes, not characters', () => {
    const kept = keepFacets('#zen', [tag(0, 4, 'zen')], 'é ✨ #zen', [tag(7, 11, 'zen')])!
    expect(kept[0]!.index).toEqual({byteStart: 7, byteEnd: 11})
  })

  it('refuses when one is gone', () => {
    expect(() => keepFacets('hi #zen', [tag(3, 7, 'zen')], 'hi there', [])).toThrow(/Put “#zen” back/)
  })

  it('refuses a new one', () => {
    expect(() => keepFacets('hi', [], 'hi #new', [tag(3, 7, 'new')])).toThrow(/new links, mentions or tags/)
  })

  it('refuses a kept one made longer', () => {
    expect(() => keepFacets('#zen', [tag(0, 4, 'zen')], '#zenith', [tag(0, 7, 'zenith')])).toThrow(/new links/)
  })

  it('a post without any stays without', () => {
    expect(keepFacets('hi', undefined, 'hello', [])).toBeUndefined()
  })
})

describe('account age', () => {
  it('no edits from an account younger than a week', () => {
    const young = post({author: {did: ME, handle: 'a.test', createdAt: new Date(1_000_000 - MIN_ACCOUNT_AGE_MS + 60_000).toISOString()}})
    expect(editTimeLeft(young, ME, 1_000_000)).toBe(0)
  })

  it('a week old can edit', () => {
    const old = post({author: {did: ME, handle: 'a.test', createdAt: new Date(1_000_000 - MIN_ACCOUNT_AGE_MS).toISOString()}})
    expect(editTimeLeft(old, ME, 1_000_000)).toBe(EDIT_WINDOW_MS)
  })
})
