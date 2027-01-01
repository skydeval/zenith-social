import {describe, expect, it, vi} from 'vitest'

const calls: {nsid: string; params?: unknown; body?: unknown; proxy?: string}[] = []
const pages: Record<string, {subscriptions: unknown[]; cursor?: string}> = {
  '': {subscriptions: [{did: 'did:plc:a', viewer: {activitySubscription: {post: true, reply: false}}}], cursor: 'c1'},
  c1: {subscriptions: [{did: 'did:plc:withheld', viewer: {activitySubscription: {post: true, reply: true}}}]},
}
vi.mock('#/horizon/routing/prism', () => ({PRISM_SERVICE: 'did:web:prism.test#bsky_appview'}))
vi.mock('#/horizon/umbrae/pds', () => ({
  pdsQuery: async (_c: unknown, nsid: string, params: {cursor?: string}, o: {proxy?: string}) => {
    calls.push({nsid, params, proxy: o.proxy})
    return pages[params.cursor ?? '']
  },
  pdsProcedure: async (_c: unknown, nsid: string, body: unknown, o: {proxy?: string}) => {
    calls.push({nsid, body, proxy: o.proxy})
  },
}))

const {putPrismBell, readPrismBell} = await import('./prism-bell')

describe('the bell for an account prism serves', () => {
  it('is saved at prism in Bluesky’s form, through your own server', async () => {
    await putPrismBell({} as never, 'did:plc:withheld', {post: true, reply: false})
    expect(calls.at(-1)).toEqual({nsid: 'app.bsky.notification.putActivitySubscription', body: {subject: 'did:plc:withheld', activitySubscription: {post: true, reply: false}}, proxy: 'did:web:prism.test#bsky_appview'})
  })

  it('is read from prism’s list, across pages, and is off when it isn’t there', async () => {
    expect(await readPrismBell({} as never, 'did:plc:withheld')).toEqual({post: true, reply: true})
    expect(await readPrismBell({} as never, 'did:plc:nobody')).toEqual({post: false, reply: false})
  })
})
