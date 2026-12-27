import {afterEach, describe, expect, it, vi} from 'vitest'

import {filledIn, recovered} from './missing-profiles'

const answer = (body: unknown, ok = true) => ({ok, json: async () => body}) as Response

describe('names found again for missing.invalid', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('takes a gone account’s last handle from the identity directory', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.startsWith('https://public.api.bsky.app') ? answer({error: 'AccountDeactivated'}, false) : answer([{operation: {alsoKnownAs: ['at://old.example.com']}}, {operation: {alsoKnownAs: ['at://last.example.com']}}]),
    )
    const p = {did: 'did:plc:gone', handle: 'missing.invalid'}
    expect(recovered(p).handle).toBe('missing.invalid')
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    expect(recovered(p).handle).toBe('last.example.com')
  })

  it('takes a blocked account’s name and picture from its signed-out profile', async () => {
    vi.stubGlobal('fetch', async () => answer({handle: 'blocked.example.com', displayName: 'Blocked', avatar: 'https://example.com/a.jpg'}))
    const p = {did: 'did:plc:blocked', handle: 'missing.invalid'}
    recovered(p)
    await new Promise((r) => setTimeout(r, 0))
    expect(recovered(p)).toMatchObject({handle: 'blocked.example.com', displayName: 'Blocked', avatar: 'https://example.com/a.jpg'})
  })

  it('leaves a known handle alone', () => {
    const p = {did: 'did:plc:fine', handle: 'fine.example.com'}
    expect(recovered(p)).toBe(p)
  })
})

describe('lens authors filled in', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('gives an author with no picture or name the signed-out profile’s', async () => {
    vi.stubGlobal('fetch', async () => answer({handle: 'lens.example.com', displayName: 'Lens', avatar: 'https://example.com/l.jpg'}))
    const p = {did: 'did:plc:lensauthor', handle: 'lens.example.com'}
    expect(filledIn(p)).toBe(p)
    await new Promise((r) => setTimeout(r, 0))
    expect(filledIn(p)).toMatchObject({handle: 'lens.example.com', displayName: 'Lens', avatar: 'https://example.com/l.jpg'})
  })

  it('asks nothing for an author that has a picture or name', () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const p = {did: 'did:plc:hasname', handle: 'a.example.com', displayName: 'A'}
    expect(filledIn(p)).toBe(p)
    expect(f).not.toHaveBeenCalled()
  })
})
