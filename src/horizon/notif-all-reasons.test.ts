import {describe, expect, it} from 'vitest'

import {fetchFallbackPage} from '#/horizon/notifications/grouped-fallback'

/* What each feed asks listNotifications for. */
async function asked(feed: 'all' | 'people-i-follow' | 'followers', reasons?: string[]) {
  const calls: {reasons?: string[]}[] = []
  const client = {
    call: async (_m: unknown, params: {reasons?: string[]}) => {
      calls.push(params)
      return {notifications: []}
    },
  }
  await fetchFallbackPage({client: client as never, feed, viewerDid: 'did:plc:me', requestedAt: 0, cursor: undefined, listCursor: undefined, ...(reasons ? {reasons} : {})})
  return calls[0]?.reasons ?? []
}

describe('which notifications each list asks for', () => {
  it('All names every kind, likes included, so it gets what Likes gets', async () => {
    const all = await asked('all')
    for (const r of ['like', 'like-via-repost', 'repost', 'follow', 'follow-back', 'reply', 'quote', 'mention']) expect(all).toContain(r)
  })
  it('Likes asks for likes alone, and Follows for follows', async () => {
    expect(await asked('all', ['like', 'like-via-repost'])).toEqual(['like', 'like-via-repost'])
    expect(await asked('followers')).toEqual(['follow', 'follow-back'])
  })
})
