import {describe, expect, it} from 'vitest'

import {readMerged} from '#/horizon/notifications/grouped-fallback'

type N = {uri: string; reason: string; indexedAt: string; author: {did: string}; record: object}

/* A notifications server: newest first, `limit` per page, reasons filtered, an offset cursor. */
function server(all: N[]) {
  const calls: Array<{reasons?: string[]; cursor?: string}> = []
  const client = {
    call: async (_m: unknown, p: {limit: number; cursor?: string; reasons?: string[]}) => {
      calls.push({reasons: p.reasons, cursor: p.cursor})
      const list = all.filter((n) => (p.reasons ? p.reasons.includes(n.reason) : true))
      const from = p.cursor ? Number(p.cursor) : 0
      const page = list.slice(from, from + p.limit)
      return {notifications: page, seenAt: '2026-12-24T00:00:00.000Z', ...(from + p.limit < list.length ? {cursor: String(from + p.limit)} : {})}
    },
  }
  return {client: client as never, calls}
}

/* `count` notifications a second apart, newest first, cycling through `reasons`. */
function make(count: number, reasons: string[]): N[] {
  const start = Date.parse('2026-12-24T12:00:00.000Z')
  return Array.from({length: count}, (_, i) => ({
    uri: `at://did:plc:a${i}/app.bsky.feed.like/${i}`,
    reason: reasons[i % reasons.length],
    indexedAt: new Date(start - i * 1000).toISOString(),
    author: {did: `did:plc:a${i}`},
    record: {},
  }))
}

async function walk(client: never) {
  const pages: string[][] = []
  let cursor: string | undefined
  do {
    const page = await readMerged(client, cursor)
    pages.push(page.notifications.map((n) => n.uri))
    cursor = page.cursor
  } while (cursor && pages.length < 100)
  return pages
}

describe('All: every tab merged', () => {
  it("holds everything each tab's first page holds", async () => {
    const all = make(400, ['like', 'like', 'subscribed-post', 'subscribed-post', 'subscribed-post', 'reply', 'follow', 'repost', 'like-via-repost', 'mention'])
    const {client} = server(all)
    const page = await readMerged(client, undefined)
    const got = new Set(page.notifications.map((n) => n.uri))
    for (const tab of [['like', 'like-via-repost'], ['reply', 'quote', 'mention'], ['follow', 'follow-back'], ['subscribed-post']]) {
      const first = all.filter((n) => tab.includes(n.reason)).slice(0, 50)
      for (const n of first) expect(got.has(n.uri)).toBe(true)
    }
    expect(page.notifications.map((n) => n.indexedAt)).toEqual([...page.notifications.map((n) => n.indexedAt)].sort().reverse())
  })

  it('shows every notification exactly once across its pages', async () => {
    const all = make(700, ['like', 'like', 'like', 'reply', 'like', 'follow', 'like-via-repost', 'repost', 'like', 'mention', 'subscribed-post'])
    const {client} = server(all)
    const pages = await walk(client)
    const flat = pages.flat()
    expect(flat.length).toBe(all.length)
    expect(new Set(flat)).toEqual(new Set(all.map((n) => n.uri)))
    expect(pages.length).toBeGreaterThan(1)
  })

  it('counts a follow-back as a follow', async () => {
    const all = make(4, ['follow-back', 'like', 'follow', 'reply'])
    const {client} = server(all)
    const page = await readMerged(client, undefined)
    expect(page.notifications.map((n) => n.reason)).toEqual(['follow', 'like', 'follow', 'reply'])
  })

  it('asks each tab for its own kinds', async () => {
    const {client, calls} = server([])
    await readMerged(client, undefined)
    const asked = calls.map((c) => c.reasons?.join(',') ?? '')
    for (const kinds of ['like,like-via-repost', 'reply,quote,mention', 'follow,follow-back', 'subscribed-post']) expect(asked).toContain(kinds)
    expect(asked).not.toContain('')
  })
})
